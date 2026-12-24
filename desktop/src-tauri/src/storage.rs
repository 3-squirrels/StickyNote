use base64::{engine::general_purpose::STANDARD, Engine};
use percent_encoding::percent_decode_str;
use regex::Regex;
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, HashSet},
    env, fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tempfile::{NamedTempFile, TempDir};

const MB: usize = 1024 * 1024;
const IMAGES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp"];

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn text_item(item: &Value) -> bool {
    item["id"].as_str().is_some_and(|id| !id.is_empty())
        && item["title"].is_string()
        && item["text"].is_string()
}

// Keep the same on-disk contract as Electron, including fields we don't need
// to interpret in Rust (e.g. reminder times and sticker transformations).
pub(crate) fn valid_studio(data: &Value) -> bool {
    let Some(notes) = data["notes"].as_array() else {
        return false;
    };
    let mut ids = HashSet::new();
    data["settings"].is_object()
        && notes.iter().all(|n| {
            text_item(n)
                && ids.insert(n["id"].as_str())
                && n["stickers"]
                    .as_array()
                    .is_some_and(|list| list.iter().all(Value::is_object))
                && (n["checks"].is_null() || n["checks"].is_array())
        })
        && data["books"]
            .as_array()
            .is_some_and(|books| books.iter().all(text_item))
        && ["events", "tasks"].iter().all(|&key| {
            data["planner"][key].as_array().is_some_and(|items| {
                items.iter().all(|item| {
                    ["id", "title", "date", "time"]
                        .iter()
                        .all(|&field| item[field].is_string())
                })
            })
        })
}

fn valid_geometry(data: &Value) -> bool {
    data.as_object().is_some_and(|windows| {
        windows.values().all(|rect| {
            ["x", "y", "width", "height"].iter().all(|&key| {
                rect[key].as_f64().is_some_and(|n| {
                    n.fract() == 0.0
                        && n.abs() < (1u32 << 30) as f64
                        && (matches!(key, "x" | "y") || n > 0.0)
                })
            })
        })
    })
}

struct JsonFile {
    path: PathBuf,
    backup: PathBuf,
    validate: fn(&Value) -> bool,
}

impl JsonFile {
    fn new(root: &Path, name: &str, validate: fn(&Value) -> bool) -> Self {
        Self {
            path: root.join(name),
            backup: root.join(format!("{name}.bak")),
            validate,
        }
    }

    fn read(&self, path: &Path) -> Result<Option<Value>, String> {
        let bytes = match fs::read(path) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(error(e)),
        };
        serde_json::from_slice::<Value>(&bytes)
            .ok()
            .filter(self.validate)
            .map(Some)
            .ok_or_else(|| "数据格式不正确，已保留原文件".into())
    }

    fn load(&self) -> Result<Option<Value>, String> {
        match self.read(&self.path) {
            Ok(Some(data)) => Ok(Some(data)),
            Ok(None) => self.read(&self.backup),
            Err(e) => self.read(&self.backup)?.map(Some).ok_or(e),
        }
    }

    fn migrate(&self, old: &Self) -> Result<(), String> {
        // Even a broken Tauri snapshot must not silently revert to older notes.
        if !self.path.try_exists().map_err(error)? && !self.backup.try_exists().map_err(error)? {
            if let Some(data) = old.load()? {
                self.save(&data, false)?;
            }
        }
        Ok(())
    }

    fn save(&self, data: &Value, skip_acks: bool) -> Result<(), String> {
        if !(self.validate)(data) {
            return Err("数据格式错误，未覆盖已有文件".into());
        }
        // Strip session-only acknowledgements without cloning embedded photos.
        let fields: BTreeMap<_, _> = data
            .as_object()
            .unwrap()
            .iter()
            .filter(|(key, _)| !skip_acks || key.as_str() != "acks")
            .collect();
        let bytes = serde_json::to_vec(&fields).map_err(error)?;
        match fs::read(&self.path) {
            Ok(old) if old == bytes => return Ok(()),
            Ok(old) => {
                if serde_json::from_slice::<Value>(&old).is_ok_and(|value| (self.validate)(&value))
                {
                    atomic_write(&self.backup, &old)?;
                } else if self.read(&self.backup)?.is_none() {
                    return Err("原数据无法读取，未覆盖已有文件".into());
                }
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                self.read(&self.backup)?;
            }
            Err(e) => return Err(error(e)),
        }
        atomic_write(&self.path, &bytes)
    }
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut tmp = NamedTempFile::new_in(path.parent().unwrap()).map_err(error)?;
    tmp.write_all(bytes).map_err(error)?;
    tmp.as_file().sync_all().map_err(error)?;
    tmp.persist(path).map_err(error)?;
    Ok(())
}

pub struct Store {
    studio: JsonFile,
    windows: JsonFile,
    _test_dir: Option<TempDir>,
}

pub(crate) fn testing() -> bool {
    env::var("STICKY_TEST").as_deref() == Ok("1")
}

fn override_dir() -> Result<Option<PathBuf>, String> {
    let path = env::var_os("STICKY_USER_DATA").map(PathBuf::from);
    if path.as_ref().is_some_and(|p| !p.is_absolute()) {
        return Err("STICKY_USER_DATA 必须是绝对路径".into());
    }
    Ok(path)
}

impl Store {
    pub fn open(app: &AppHandle) -> Result<Self, String> {
        if let Some(root) = override_dir()? {
            return Self::in_dir(&root, None);
        }
        if testing() {
            let tmp = tempfile::tempdir().map_err(error)?;
            let mut store = Self::in_dir(tmp.path(), None)?;
            store._test_dir = Some(tmp);
            return Ok(store);
        }
        let root = app.path().app_data_dir().map_err(error)?;
        if cfg!(debug_assertions) {
            return Self::in_dir(&root.join("dev"), None);
        }
        let old = app
            .path()
            .data_dir()
            .map_err(error)?
            .join("StickyNote Studio");
        Self::in_dir(&root, Some(&old))
    }

    fn in_dir(root: &Path, old: Option<&Path>) -> Result<Self, String> {
        fs::create_dir_all(root).map_err(error)?;
        let studio = JsonFile::new(root, "studio.json", valid_studio);
        let windows = JsonFile::new(root, "windows.json", valid_geometry);
        if let Some(old) = old {
            studio.migrate(&JsonFile::new(old, "studio.json", valid_studio))?;
            // Missing or broken window positions must not prevent opening notes.
            let _ = windows.migrate(&JsonFile::new(old, "windows.json", valid_geometry));
        }
        Ok(Self {
            studio,
            windows,
            _test_dir: None,
        })
    }

    pub fn load(&self) -> Result<Value, String> {
        Ok(self.studio.load()?.unwrap_or(Value::Null))
    }

    pub fn geometry(&self) -> Value {
        self.windows
            .load()
            .ok()
            .flatten()
            .unwrap_or_else(|| json!({}))
    }

    pub fn save(&self, data: &Value) -> Result<(), String> {
        self.studio.save(data, true)
    }

    pub fn save_geometry(&self, data: &Value) -> Result<(), String> {
        self.windows.save(data, false)
    }
}

// Native dialogs run from asynchronous commands, never on the event loop.
fn choose(app: &AppHandle, label: &str, filters: &[&str]) -> Result<Option<PathBuf>, String> {
    if testing() {
        return Ok(None);
    }
    app.dialog()
        .file()
        .add_filter(label, filters)
        .blocking_pick_file()
        .map(|file| file.into_path().map_err(error))
        .transpose()
}

fn read_bounded(path: &Path, limit: usize) -> Result<Vec<u8>, String> {
    // Reject non-files before opening a link embedded in a Markdown document.
    let meta = fs::metadata(path).map_err(error)?;
    if !meta.is_file() || meta.len() > limit as u64 {
        return Err("文件太大或格式不受支持".into());
    }
    let file = fs::File::open(path).map_err(error)?;
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    if bytes.len() > limit {
        return Err("文件太大".into());
    }
    Ok(bytes)
}

fn image_uri(path: &Path) -> Result<String, String> {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "jpeg",
        mime if IMAGES.contains(&mime) => mime,
        _ => return Err("不支持的图片格式".into()),
    };
    let bytes = read_bounded(path, 8 * MB)?;
    let mut uri = format!("data:image/{mime};base64,");
    STANDARD.encode_string(bytes, &mut uri);
    Ok(uri)
}

pub fn pick_image(app: &AppHandle) -> Result<Value, String> {
    match choose(app, "图片", IMAGES)? {
        Some(path) => image_uri(&path).map(Value::String),
        None => Ok(Value::Null),
    }
}

fn relative_image(base: &Path, key: &str) -> Option<String> {
    let path = percent_decode_str(key.split(['?', '#']).next()?)
        .decode_utf8()
        .ok()?;
    if path.starts_with(['/', '\\'])
        || path.contains(':')
        || path.split(['/', '\\']).any(|s| s == "..")
    {
        return None;
    }
    let file = base.join(path.as_ref()).canonicalize().ok()?;
    if !file.starts_with(base) {
        return None;
    }
    image_uri(&file).ok()
}

fn markdown(path: &Path) -> Result<Value, String> {
    let bytes = read_bounded(path, 4 * MB)?;
    let text = String::from_utf8_lossy(&bytes);
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let base = path
        .parent()
        .ok_or("无法读取文档目录")?
        .canonicalize()
        .map_err(error)?;
    let links = Regex::new(
        r"(?m)(?:!\[[^\]\r\n]*\]\(|^[ \t]*\[[^\]\r\n]+\]:)[ \t]*(?:<([^>\r\n]+)>|([^\s)]+))",
    )
    .map_err(error)?;
    let mut images = Map::new();
    let mut budget = 24 * MB;
    for matched in links.captures_iter(text).take(256) {
        let key = matched.get(1).or_else(|| matched.get(2)).unwrap().as_str();
        if images.contains_key(key) {
            continue;
        }
        if let Some(uri) = relative_image(&base, key) {
            if uri.len() > budget {
                break;
            }
            budget -= uri.len();
            images.insert(key.to_owned(), Value::String(uri));
        }
    }
    let name = path
        .file_name()
        .ok_or("无法读取文档名称")?
        .to_string_lossy();
    let mut document = json!({ "name": name, "text": text });
    document["images"] = Value::Object(images);
    Ok(document)
}

pub fn open_markdown(app: &AppHandle) -> Result<Value, String> {
    match choose(app, "Markdown", &["md", "markdown"])? {
        Some(path) => markdown(&path),
        None => Ok(Value::Null),
    }
}

pub fn import_legacy(app: &AppHandle) -> Result<Value, String> {
    let root = match override_dir()? {
        Some(path) => Some(path),
        None if testing() || cfg!(debug_assertions) => None,
        None => Some(app.path().data_dir().map_err(error)?),
    };
    let legacy = root.map(|path| path.join("StickyNotes").join("data.json"));
    let file = match legacy {
        Some(path) if path.is_file() => path,
        _ => match choose(app, "旧版便签数据", &["json"])? {
            Some(path) => path,
            None => return Ok(Value::Null),
        },
    };
    let bytes = read_bounded(&file, 32 * MB)?;
    serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes)).map_err(error)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn studio(title: &str) -> Value {
        json!({
            "version": 1, "front": "n",
            "notes": [{"id":"n", "title":title, "text":"天气", "style":"grid",
                "stickers":[{"type":"jelly","angle":9}], "checks":[true]}],
            "settings":{"phrases":["晚安"], "character":"guo"},
            "books":[{"id":"b","title":"笔记","text":"# 今天"}],
            "planner":{"events":[{"id":"e","title":"开会","date":"2026-12-24","time":"14:00","minutes":5}],"tasks":[]}
        })
    }

    #[test]
    fn migration_is_one_way_and_preserves_window_positions() {
        let tmp = tempfile::tempdir().unwrap();
        let old = tmp.path().join("StickyNote Studio");
        let new = tmp.path().join("studio");
        let original = Store::in_dir(&old, None).unwrap();
        let bounds = json!({"@top:n":{"x":-400,"y":20,"width":400,"height":300}});
        original.save(&studio("旧版")).unwrap();
        original.save_geometry(&bounds).unwrap();
        let migrated = Store::in_dir(&new, Some(&old)).unwrap();
        assert_eq!(migrated.load().unwrap(), studio("旧版"));
        assert_eq!(migrated.geometry(), bounds);
        let mut latest = studio("新版");
        latest["acks"] = json!({"n":{"edit":10}});
        migrated.save(&latest).unwrap();
        assert_eq!(original.load().unwrap(), studio("旧版"));
        let restarted = Store::in_dir(&new, Some(&old)).unwrap();
        assert_eq!(restarted.load().unwrap(), studio("新版"));
    }

    #[test]
    fn invalid_data_cannot_replace_a_good_backup() {
        let tmp = tempfile::tempdir().unwrap();
        let store = Store::in_dir(tmp.path(), None).unwrap();
        assert_eq!(store.load().unwrap(), Value::Null);
        store.save(&studio("一")).unwrap();
        store.save(&studio("二")).unwrap();
        let mut invalid = studio("三");
        invalid["notes"] = json!([invalid["notes"][0], invalid["notes"][0]]);
        assert!(store.save(&invalid).is_err());
        assert_eq!(store.load().unwrap(), studio("二"));
        fs::write(&store.studio.path, b"{}").unwrap();
        assert_eq!(store.load().unwrap(), studio("一"));
        store.save(&studio("三")).unwrap();
        fs::write(&store.studio.path, b"{").unwrap();
        assert_eq!(store.load().unwrap(), studio("一"));
        fs::write(&store.studio.backup, b"{}").unwrap();
        assert!(store.load().is_err());
        assert!(store.save(&studio("四")).is_err());
        assert_eq!(fs::read(&store.studio.path).unwrap(), b"{");
        assert_eq!(fs::read(&store.studio.backup).unwrap(), b"{}");
    }

    #[test]
    fn migration_recovers_old_backup_without_modifying_originals() {
        let tmp = tempfile::tempdir().unwrap();
        let old = tmp.path().join("old");
        let new = tmp.path().join("new");
        fs::create_dir(&old).unwrap();
        fs::write(old.join("studio.json"), b"{").unwrap();
        fs::write(old.join("studio.json.bak"), studio("备份").to_string()).unwrap();
        fs::write(old.join("windows.json"), br#"{"n":{"height":-1}}"#).unwrap();
        let migrated = Store::in_dir(&new, Some(&old)).unwrap();
        assert_eq!(migrated.load().unwrap(), studio("备份"));
        assert_eq!(migrated.geometry(), json!({}));
        assert_eq!(fs::read(old.join("studio.json")).unwrap(), b"{");
        assert!(migrated
            .save_geometry(&json!({"bad": {"x":0, "y":0, "width":-1, "height":5}}))
            .is_err());
    }

    #[test]
    fn migration_does_not_replace_a_damaged_new_snapshot_with_old_notes() {
        let tmp = tempfile::tempdir().unwrap();
        let old = tmp.path().join("old");
        let new = tmp.path().join("new");
        Store::in_dir(&old, None)
            .unwrap()
            .save(&studio("旧版"))
            .unwrap();
        fs::create_dir(&new).unwrap();
        fs::write(new.join("studio.json"), b"{").unwrap();
        let reopened = Store::in_dir(&new, Some(&old)).unwrap();
        assert!(reopened.load().is_err());
        assert_eq!(fs::read(new.join("studio.json")).unwrap(), b"{");
    }

    #[test]
    fn markdown_only_embeds_local_raster_files_inside_the_source_tree() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("笔记");
        fs::create_dir(&root).unwrap();
        let source = root.join("便签.md");
        fs::write(root.join("小 猫.png"), b"cat").unwrap();
        fs::write(root.join("head.JPG"), b"dog").unwrap();
        fs::write(root.join("bad.svg"), b"<svg/>").unwrap();
        fs::write(tmp.path().join("private.png"), b"private").unwrap();
        let text = "![猫](小%20猫.png \"猫\")\n[狗]: <head.JPG>\n![缺失](missing.png)\n\
            ![越界](../private.png)\n![编码](%2e%2e%2fprivate.png)\n![网址](https://example.org/image.jpg)\n![外部](bad.svg)";
        fs::write(&source, format!("\u{feff}{text}")).unwrap();
        assert_eq!(
            markdown(&source).unwrap(),
            json!({
                "name":"便签.md", "text":text, "images":{
                    "小%20猫.png":"data:image/png;base64,Y2F0",
                    "head.JPG":"data:image/jpeg;base64,ZG9n"
                }
            })
        );
        assert!(read_bounded(&source, 4).is_err());
        assert!(read_bounded(&root, MB).is_err());
    }
}
