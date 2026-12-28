//! Manage launch-at-login for Windows (HKCU Run) and macOS (LaunchAgents).
//! Debug builds and isolated test runs stay in memory so they never alter the
//! host machine's startup configuration.
use serde_json::Value;
#[cfg(any(target_os = "macos", test))]
use std::fs;
#[cfg(any(target_os = "macos", test))]
use std::io::{self, Write};
#[cfg(any(windows, target_os = "macos", test))]
use std::path::Path;
#[cfg(any(target_os = "macos", test))]
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
#[cfg(any(target_os = "macos", test))]
use tempfile::NamedTempFile;

#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const APPROVED_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
#[cfg(windows)]
const PREF_KEY: &str = r"Software\com.threesquirrels.stickynote.studio";
#[cfg(windows)]
const VALUE_NAME: &str = "StickyNote Studio";
#[cfg(windows)]
const PREF_VALUE: &str = "AutoStart";

#[cfg(any(target_os = "macos", test))]
const LAUNCH_AGENT_LABEL: &str = "com.threesquirrels.stickynote.studio";

#[cfg(any(windows, test))]
fn windows_command(exe: &Path) -> Result<String, String> {
    let raw = exe.to_str().ok_or("程序路径包含无法识别的字符")?;
    let normalized = if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{unc}")
    } else {
        raw.strip_prefix(r"\\?\").unwrap_or(raw).to_owned()
    };
    let trimmed = normalized.trim();
    if trimmed.is_empty() || trimmed.contains('"') {
        return Err("无法确定程序路径".into());
    }
    Ok(format!("\"{trimmed}\""))
}

// Windows Task Manager disables startup entries by writing a REG_BINARY value
// under Explorer\StartupApproved\Run whose first byte has bit 0 set (e.g. 0x03).
#[cfg(any(windows, test))]
fn startup_approved_disabled(data: &[u8]) -> bool {
    data.first().is_some_and(|byte| byte & 1 == 1)
}

#[cfg(windows)]
mod win {
    use super::{
        startup_approved_disabled, windows_command, APPROVED_KEY, PREF_KEY, PREF_VALUE, RUN_KEY,
        VALUE_NAME,
    };
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::ptr;
    use windows_sys::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
        RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_BINARY,
        REG_EXPAND_SZ, REG_OPTION_NON_VOLATILE, REG_SAM_FLAGS, REG_SZ, REG_VALUE_TYPE,
    };

    struct RegKey(HKEY);

    impl Drop for RegKey {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: handle was opened or created by Win32 Registry APIs.
                unsafe {
                    RegCloseKey(self.0);
                }
            }
        }
    }

    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn open_key(subkey: &str, access: REG_SAM_FLAGS) -> Result<Option<RegKey>, String> {
        let subkey = wide(subkey);
        let mut handle: HKEY = ptr::null_mut();
        // SAFETY: subkey is null-terminated UTF-16 and handle is a valid out-pointer.
        let status = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                access,
                &mut handle,
            )
        };
        if status == ERROR_FILE_NOT_FOUND {
            return Ok(None);
        }
        if status != ERROR_SUCCESS {
            return Err(format!("无法打开注册表项 ({status})"));
        }
        Ok(Some(RegKey(handle)))
    }

    fn create_key(subkey: &str, access: REG_SAM_FLAGS) -> Result<RegKey, String> {
        let subkey = wide(subkey);
        let mut handle: HKEY = ptr::null_mut();
        // SAFETY: subkey is null-terminated UTF-16 and handle is a valid out-pointer.
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                ptr::null(),
                REG_OPTION_NON_VOLATILE,
                access,
                ptr::null(),
                &mut handle,
                ptr::null_mut(),
            )
        };
        if status != ERROR_SUCCESS {
            return Err(format!("无法创建注册表项 ({status})"));
        }
        Ok(RegKey(handle))
    }

    fn read_value(subkey: &str, name: &str) -> Result<Option<(REG_VALUE_TYPE, Vec<u8>)>, String> {
        let Some(key) = open_key(subkey, KEY_QUERY_VALUE)? else {
            return Ok(None);
        };
        let name = wide(name);
        let mut kind: REG_VALUE_TYPE = 0;
        let mut size: u32 = 0;
        // SAFETY: key.0 is an open HKEY, name is null-terminated UTF-16, and a
        // null data buffer queries only the required byte length.
        let status = unsafe {
            RegQueryValueExW(
                key.0,
                name.as_ptr(),
                ptr::null(),
                &mut kind,
                ptr::null_mut(),
                &mut size,
            )
        };
        if status == ERROR_FILE_NOT_FOUND {
            return Ok(None);
        }
        if status != ERROR_SUCCESS {
            return Err(format!("无法读取注册表项 ({status})"));
        }
        if size == 0 {
            return Ok(Some((kind, Vec::new())));
        }
        let mut buf = vec![0u8; size as usize];
        // SAFETY: buf has exact capacity `size` bytes.
        let status = unsafe {
            RegQueryValueExW(
                key.0,
                name.as_ptr(),
                ptr::null(),
                &mut kind,
                buf.as_mut_ptr(),
                &mut size,
            )
        };
        if status == ERROR_FILE_NOT_FOUND {
            return Ok(None);
        }
        if status != ERROR_SUCCESS {
            return Err(format!("无法读取注册表值 ({status})"));
        }
        buf.truncate(size as usize);
        Ok(Some((kind, buf)))
    }

    fn read_string(subkey: &str, name: &str) -> Result<Option<String>, String> {
        let Some((kind, buf)) = read_value(subkey, name)? else {
            return Ok(None);
        };
        if kind != REG_SZ && kind != REG_EXPAND_SZ {
            return Ok(None);
        }
        let units: Vec<u16> = buf
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        let end = units.iter().position(|&c| c == 0).unwrap_or(units.len());
        Ok(Some(String::from_utf16_lossy(&units[..end])))
    }

    fn write_string(subkey: &str, name: &str, value: &str) -> Result<(), String> {
        let key = create_key(subkey, KEY_SET_VALUE)?;
        let name = wide(name);
        let data = wide(value);
        let bytes = u32::try_from(data.len() * std::mem::size_of::<u16>())
            .map_err(|_| "注册表值过长".to_owned())?;
        // SAFETY: key.0 is open for KEY_SET_VALUE; name and data are valid UTF-16 buffers.
        let status = unsafe {
            RegSetValueExW(
                key.0,
                name.as_ptr(),
                0,
                REG_SZ,
                data.as_ptr().cast::<u8>(),
                bytes,
            )
        };
        if status != ERROR_SUCCESS {
            return Err(format!("无法写入注册表项 ({status})"));
        }
        Ok(())
    }

    fn delete_value(subkey: &str, name: &str) -> Result<(), String> {
        let Some(key) = open_key(subkey, KEY_SET_VALUE)? else {
            return Ok(());
        };
        let name = wide(name);
        // SAFETY: key.0 is open for KEY_SET_VALUE and name is null-terminated UTF-16.
        let status = unsafe { RegDeleteValueW(key.0, name.as_ptr()) };
        if status == ERROR_SUCCESS || status == ERROR_FILE_NOT_FOUND {
            return Ok(());
        }
        Err(format!("无法删除注册表项 ({status})"))
    }

    fn preference() -> Option<bool> {
        match read_string(PREF_KEY, PREF_VALUE).ok().flatten()?.trim() {
            "0" => Some(false),
            "1" => Some(true),
            _ => None,
        }
    }

    pub fn is_enabled() -> Result<bool, String> {
        let Some(command) = read_string(RUN_KEY, VALUE_NAME)? else {
            return Ok(false);
        };
        if command.trim().is_empty() {
            return Ok(false);
        }
        if let Some((kind, bytes)) = read_value(APPROVED_KEY, VALUE_NAME)? {
            if kind == REG_BINARY && startup_approved_disabled(&bytes) {
                return Ok(false);
            }
        }
        Ok(true)
    }

    pub fn set_enabled(enabled: bool, exe: &Path) -> Result<(), String> {
        if enabled {
            let command = windows_command(exe)?;
            write_string(RUN_KEY, VALUE_NAME, &command)?;
            let _ = delete_value(APPROVED_KEY, VALUE_NAME);
            write_string(PREF_KEY, PREF_VALUE, "1")?;
        } else {
            delete_value(RUN_KEY, VALUE_NAME)?;
            let _ = delete_value(APPROVED_KEY, VALUE_NAME);
            write_string(PREF_KEY, PREF_VALUE, "0")?;
        }
        Ok(())
    }

    pub fn ensure_default(exe: &Path) -> Result<(), String> {
        match preference() {
            None => set_enabled(true, exe),
            Some(true) if is_enabled().unwrap_or(false) => {
                let command = windows_command(exe)?;
                if read_string(RUN_KEY, VALUE_NAME).ok().flatten().as_deref()
                    != Some(command.as_str())
                {
                    write_string(RUN_KEY, VALUE_NAME, &command)?;
                }
                Ok(())
            }
            Some(true) | Some(false) => Ok(()),
        }
    }
}

#[cfg(any(target_os = "macos", test))]
struct MacPaths {
    plist: PathBuf,
    marker: PathBuf,
}

#[cfg(any(target_os = "macos", test))]
fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg(any(target_os = "macos", test))]
fn is_translocated_or_mounted(exe: &Path) -> bool {
    let path = exe.to_string_lossy();
    path.starts_with("/Volumes/") || path.contains("/AppTranslocation/")
}

#[cfg(any(target_os = "macos", test))]
fn launch_agent_plist(exe: &Path) -> Result<String, String> {
    let raw = exe.to_str().ok_or("程序路径包含无法识别的字符")?;
    if raw.trim().is_empty() {
        return Err("无法确定程序路径".into());
    }
    let escaped = xml_escape(raw);
    Ok(format!(
        concat!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n",
            "<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n",
            "<plist version=\"1.0\">\n",
            "<dict>\n",
            "  <key>Label</key>\n",
            "  <string>{label}</string>\n",
            "  <key>ProgramArguments</key>\n",
            "  <array>\n",
            "    <string>{exe}</string>\n",
            "  </array>\n",
            "  <key>RunAtLoad</key>\n",
            "  <true/>\n",
            "</dict>\n",
            "</plist>\n",
        ),
        label = LAUNCH_AGENT_LABEL,
        exe = escaped
    ))
}

#[cfg(any(target_os = "macos", test))]
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("无法确定目录路径")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut tmp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    tmp.write_all(bytes).map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(any(target_os = "macos", test))]
impl MacPaths {
    fn preference(&self) -> Option<bool> {
        let text = fs::read_to_string(&self.marker).ok()?;
        match text.trim() {
            "0" => Some(false),
            "1" => Some(true),
            _ => None,
        }
    }

    fn is_enabled(&self) -> bool {
        self.plist.is_file()
    }

    fn set_enabled(&self, enabled: bool, exe: &Path) -> Result<(), String> {
        if enabled {
            let content = launch_agent_plist(exe)?;
            atomic_write(&self.plist, content.as_bytes())?;
            atomic_write(&self.marker, b"1")?;
        } else {
            match fs::remove_file(&self.plist) {
                Ok(()) => {}
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.to_string()),
            }
            atomic_write(&self.marker, b"0")?;
        }
        Ok(())
    }

    fn ensure_default(&self, exe: &Path) -> Result<(), String> {
        if is_translocated_or_mounted(exe) {
            return Ok(());
        }
        match self.preference() {
            None => self.set_enabled(true, exe),
            Some(true) if self.is_enabled() => {
                let expected = launch_agent_plist(exe)?;
                if fs::read_to_string(&self.plist).ok().as_deref() != Some(expected.as_str()) {
                    atomic_write(&self.plist, expected.as_bytes())?;
                }
                Ok(())
            }
            Some(true) | Some(false) => Ok(()),
        }
    }
}

#[cfg(target_os = "macos")]
fn resolve_mac_paths(app: &AppHandle) -> Option<MacPaths> {
    let home = app
        .path()
        .home_dir()
        .ok()
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from))?;
    let data = app.path().app_data_dir().ok()?;
    Some(MacPaths {
        plist: home
            .join("Library")
            .join("LaunchAgents")
            .join(format!("{LAUNCH_AGENT_LABEL}.plist")),
        marker: data.join("autostart"),
    })
}

struct AutoStart {
    live: bool,
    mock_enabled: bool,
    #[cfg(target_os = "macos")]
    paths: Option<MacPaths>,
}

impl AutoStart {
    fn new(app: &AppHandle, live: bool) -> Self {
        #[cfg(not(target_os = "macos"))]
        let _ = app;
        Self {
            live,
            mock_enabled: true,
            #[cfg(target_os = "macos")]
            paths: resolve_mac_paths(app),
        }
    }

    fn is_enabled(&self) -> Result<bool, String> {
        if !self.live {
            return Ok(self.mock_enabled);
        }
        #[cfg(windows)]
        {
            win::is_enabled()
        }
        #[cfg(target_os = "macos")]
        {
            let paths = self.paths.as_ref().ok_or("无法确定启动项目录")?;
            Ok(paths.is_enabled())
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            Ok(false)
        }
    }

    fn set_enabled(&mut self, enabled: bool) -> Result<bool, String> {
        if !self.live {
            self.mock_enabled = enabled;
            return Ok(enabled);
        }
        #[cfg(windows)]
        {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            win::set_enabled(enabled, &exe)?;
            Ok(enabled)
        }
        #[cfg(target_os = "macos")]
        {
            let paths = self.paths.as_ref().ok_or("无法确定启动项目录")?;
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            paths.set_enabled(enabled, &exe)?;
            Ok(enabled)
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        {
            let _ = enabled;
            Err("当前系统暂不支持开机自动启动".into())
        }
    }

    fn ensure_default(&self) {
        if !self.live {
            return;
        }
        #[cfg(windows)]
        if let Ok(exe) = std::env::current_exe() {
            if let Err(err) = win::ensure_default(&exe) {
                eprintln!("无法初始化开机自动启动：{err}");
            }
        }
        #[cfg(target_os = "macos")]
        if let (Some(paths), Ok(exe)) = (self.paths.as_ref(), std::env::current_exe()) {
            if let Err(err) = paths.ensure_default(&exe) {
                eprintln!("无法初始化开机自动启动：{err}");
            }
        }
    }
}

pub fn init(app: &AppHandle, live: bool) {
    let state = AutoStart::new(app, live);
    state.ensure_default();
    app.manage(Mutex::new(state));
}

pub fn command(app: &AppHandle, input: Value) -> Result<Value, String> {
    let state = app.state::<Mutex<AutoStart>>();
    let mut autostart = state.lock().map_err(|_| "开机自启状态不可用")?;
    let enabled = match input.as_str().unwrap_or_default() {
        "status" => autostart.is_enabled()?,
        "enable" => autostart.set_enabled(true)?,
        "disable" => autostart.set_enabled(false)?,
        _ => return Err("未知的开机自启操作".into()),
    };
    Ok(Value::Bool(enabled))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_command_quotes_paths_and_strips_verbatim_prefixes() {
        assert_eq!(
            windows_command(Path::new(
                r"C:\Users\alice\AppData\Local\StickyNote Studio\sticky-note-studio.exe"
            ))
            .unwrap(),
            r#""C:\Users\alice\AppData\Local\StickyNote Studio\sticky-note-studio.exe""#
        );
        assert_eq!(
            windows_command(Path::new(r"\\?\C:\StickyNote Studio\sticky-note-studio.exe"))
                .unwrap(),
            r#""C:\StickyNote Studio\sticky-note-studio.exe""#
        );
        assert_eq!(
            windows_command(Path::new(r"\\?\UNC\server\share\sticky-note-studio.exe")).unwrap(),
            r#""\\server\share\sticky-note-studio.exe""#
        );
        assert!(windows_command(Path::new("")).is_err());
        assert!(windows_command(Path::new(r#"C:\bad"path\app.exe"#)).is_err());
    }

    #[test]
    fn task_manager_startup_approved_flag_distinguishes_enabled_and_disabled() {
        assert!(!startup_approved_disabled(&[]));
        assert!(!startup_approved_disabled(&[
            0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        ]));
        assert!(startup_approved_disabled(&[
            0x03, 0, 0, 0, 0xd4, 0x0d, 0x43, 0x8d, 0xc8, 0x3b, 0xd9, 0x01
        ]));
        assert!(startup_approved_disabled(&[0x05]));
    }

    #[test]
    fn mac_launch_agent_defaults_on_and_preserves_user_opt_out() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = MacPaths {
            plist: tmp
                .path()
                .join("LaunchAgents")
                .join(format!("{LAUNCH_AGENT_LABEL}.plist")),
            marker: tmp.path().join("data").join("autostart"),
        };
        let mounted = Path::new("/Volumes/StickyNote Studio/StickyNote Studio.app/Contents/MacOS/sticky-note-studio");
        paths.ensure_default(mounted).unwrap();
        assert!(!paths.is_enabled());
        assert_eq!(paths.preference(), None);

        let installed = Path::new("/Applications/StickyNote & Friends.app/Contents/MacOS/sticky-note-studio");
        paths.ensure_default(installed).unwrap();
        assert!(paths.is_enabled());
        assert_eq!(paths.preference(), Some(true));
        let plist = fs::read_to_string(&paths.plist).unwrap();
        assert!(plist.contains("<string>com.threesquirrels.stickynote.studio</string>"));
        assert!(plist.contains("StickyNote &amp; Friends.app/Contents/MacOS/sticky-note-studio"));
        assert!(plist.contains("<key>RunAtLoad</key>\n  <true/>"));
        assert!(!plist.contains("KeepAlive"));

        let moved = Path::new("/Applications/StickyNote Studio.app/Contents/MacOS/sticky-note-studio");
        paths.ensure_default(moved).unwrap();
        assert!(fs::read_to_string(&paths.plist)
            .unwrap()
            .contains("/Applications/StickyNote Studio.app/Contents/MacOS/sticky-note-studio"));

        paths.set_enabled(false, moved).unwrap();
        assert!(!paths.is_enabled());
        assert_eq!(paths.preference(), Some(false));
        paths.ensure_default(moved).unwrap();
        assert!(!paths.is_enabled());

        paths.set_enabled(true, moved).unwrap();
        assert!(paths.is_enabled());
        fs::remove_file(&paths.plist).unwrap();
        paths.ensure_default(moved).unwrap();
        assert!(!paths.is_enabled());
    }
}
