//! Keep release selection and installation outside the webview. The renderer
//! can only request an action on a release that this process has checked.
use semver::Version;
use serde::Serialize;
use serde_json::{json, Value};
use std::{sync::Mutex, time::Duration};
use tauri::{AppHandle, Manager};
#[cfg(any(target_os = "macos", test))]
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::Update;
#[cfg(not(target_os = "macos"))]
use tauri_plugin_updater::UpdaterExt;

const DOWNLOAD: &str = "https://github.com/3-squirrels/StickyNote/releases/download";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum Phase {
    Unsupported,
    Idle,
    Checking,
    Latest,
    Available,
    Downloading,
    Ready,
    Installing,
    SaveError,
    Error,
}

enum Package {
    Signed(Box<Update>),
    #[cfg(any(target_os = "macos", test))]
    Manual(String),
}

struct Release {
    version: Version,
    package: Package,
    notes: String,
}

type CheckResult = Result<Option<Release>, ()>;

// Keep the IPC snapshot small even when a GitHub release includes a full changelog.
const MAX_NOTES_CHARS: usize = 2048;

fn release_notes(body: Option<&str>) -> String {
    body.unwrap_or_default()
        .trim()
        .chars()
        .take(MAX_NOTES_CHARS)
        .collect()
}

struct Updates {
    current: String,
    phase: Phase,
    visible: bool,
    version: Option<String>,
    notes: String,
    progress: u8,
    prompt_on_result: bool,
    install_after_download: bool,
    package: Option<Package>,
    verified: Option<Vec<u8>>,
}

impl Updates {
    fn new(current: String, enabled: bool) -> Self {
        Self {
            current,
            phase: if enabled {
                Phase::Idle
            } else {
                Phase::Unsupported
            },
            visible: false,
            version: None,
            notes: String::new(),
            progress: 0,
            prompt_on_result: false,
            install_after_download: false,
            package: None,
            verified: None,
        }
    }

    fn snapshot(&self) -> Value {
        json!({
            "current": self.current,
            "phase": self.phase,
            "visible": self.visible,
            "version": self.version,
            "notes": self.notes,
            "manualDownload": cfg!(target_os = "macos"),
            "progress": self.progress,
        })
    }

    fn begin_check(&mut self, manual: bool) -> bool {
        if self.visible && !manual {
            return false;
        }
        self.prompt_on_result = true;
        self.visible = manual;
        match self.phase {
            Phase::Idle | Phase::Latest | Phase::Error => (),
            Phase::Available if !manual || cfg!(target_os = "macos") => (),
            _ => return false,
        }
        self.phase = Phase::Checking;
        self.version = None;
        self.notes.clear();
        self.package = None;
        true
    }

    fn finish_check(&mut self, result: CheckResult) {
        self.phase = match result {
            Ok(Some(release)) => {
                self.version = Some(release.version.to_string());
                self.notes = release.notes;
                self.package = Some(release.package);
                self.visible = self.prompt_on_result;
                Phase::Available
            }
            Ok(None) => Phase::Latest,
            Err(()) => Phase::Error,
        };
    }

    fn dismiss(&mut self) {
        if self.phase != Phase::Installing {
            self.visible = false;
            self.prompt_on_result = false;
            self.install_after_download = false;
        }
    }

    fn begin_install(&mut self) -> Option<(Package, Option<Vec<u8>>)> {
        if !self.visible
            || !matches!(
                self.phase,
                Phase::Available | Phase::Ready | Phase::SaveError
            )
        {
            return None;
        }
        let package = self.package.take()?;
        match package {
            #[cfg(any(target_os = "macos", test))]
            Package::Manual(_) => self.visible = false,
            Package::Signed(_) if self.verified.is_some() => self.phase = Phase::Installing,
            Package::Signed(_) => {
                self.phase = Phase::Downloading;
                self.install_after_download = true;
                self.progress = 0;
            }
        }
        Some((package, self.verified.take()))
    }

    fn finish_download(&mut self) -> bool {
        self.progress = 100;
        self.phase = if self.install_after_download {
            Phase::Installing
        } else {
            Phase::Ready
        };
        self.install_after_download
    }
}

// Do not hold the state lock while showing a window, saving or running network I/O.
fn change<T>(app: &AppHandle, edit: impl FnOnce(&mut Updates) -> T) -> Result<T, String> {
    let state = app.state::<Mutex<Updates>>();
    let mut updates = state.lock().map_err(|_| "更新状态不可用")?;
    let before = updates.snapshot();
    let was_visible = updates.visible;
    let result = edit(&mut updates);
    let show = !was_visible && updates.visible;
    let after = updates.snapshot();
    drop(updates);
    if before != after {
        if show {
            crate::show_main(app);
        }
        crate::emit_main(app, json!({"type":"update-status","data":after}));
    }
    Ok(result)
}

fn stable(input: &str) -> Result<Version, ()> {
    let version = Version::parse(input).map_err(|_| ())?;
    if version.pre.is_empty() && version.build.is_empty() {
        Ok(version)
    } else {
        Err(())
    }
}

#[cfg(any(not(target_os = "macos"), test))]
fn windows_release(
    current: &Version,
    version: &str,
    url: &str,
    signature: &str,
) -> Result<Version, ()> {
    let version = stable(version)?;
    let expected = format!("{DOWNLOAD}/v{version}/StickyNote-Setup-{version}.exe");
    if version <= *current || url != expected || signature.trim().is_empty() {
        return Err(());
    }
    Ok(version)
}

#[cfg(any(target_os = "macos", test))]
fn mac_release(current: &Version, release: &Value) -> CheckResult {
    if release["draft"] != false || release["prerelease"] != false {
        return Err(());
    }
    let version = stable(
        release["tag_name"]
            .as_str()
            .and_then(|s| s.strip_prefix('v'))
            .ok_or(())?,
    )?;
    if version <= *current {
        return Ok(None);
    }
    let name = format!("StickyNote-{version}-mac-arm64.dmg");
    if !release["assets"].as_array().ok_or(())?.iter().any(|asset| {
        asset["name"] == name
            && asset["state"] == "uploaded"
            && asset["size"].as_u64().unwrap_or(0) > 0
    }) {
        return Err(());
    }
    let url = format!("{DOWNLOAD}/v{version}/{name}");
    Ok(Some(Release {
        version,
        package: Package::Manual(url),
        notes: release_notes(release["body"].as_str()),
    }))
}

async fn latest(app: &AppHandle) -> CheckResult {
    let current = &app.package_info().version;
    #[cfg(target_os = "macos")]
    {
        let release = reqwest::Client::builder()
            .user_agent("StickyNote-Studio")
            .timeout(Duration::from_secs(15))
            .build()
            .map_err(|_| ())?
            .get("https://api.github.com/repos/3-squirrels/StickyNote/releases/latest")
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
            .map_err(|_| ())?
            .error_for_status()
            .map_err(|_| ())?
            .json::<Value>()
            .await
            .map_err(|_| ())?;
        mac_release(current, &release)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let updater = app.updater().map_err(|_| ())?;
        let Some(mut update) = tokio::time::timeout(Duration::from_secs(20), updater.check())
            .await
            .map_err(|_| ())?
            .map_err(|_| ())?
        else {
            return Ok(None);
        };
        let version = windows_release(
            current,
            &update.version,
            update.download_url.as_str(),
            &update.signature,
        )?;
        update.timeout = Some(Duration::from_secs(300));
        Ok(Some(Release {
            version,
            notes: release_notes(update.body.as_deref()),
            package: Package::Signed(Box::new(update)),
        }))
    }
}

async fn check(app: &AppHandle, manual: bool) -> Result<(), String> {
    if change(app, |s| s.begin_check(manual))? {
        let result = latest(app).await;
        change(app, |s| s.finish_check(result))?;
    }
    Ok(())
}

async fn install(app: &AppHandle) -> Result<(), String> {
    let Some((package, verified)) = change(app, Updates::begin_install)? else {
        return Ok(());
    };
    let update = match package {
        #[cfg(any(target_os = "macos", test))]
        Package::Manual(url) => {
            if app.opener().open_url(url, None::<&str>).is_err() {
                change(app, |s| {
                    if s.phase == Phase::Available && s.package.is_none() {
                        s.phase = Phase::Error;
                        s.visible = true;
                    }
                })?;
            }
            return Ok(());
        }
        Package::Signed(update) => update,
    };
    if let Some(bytes) = verified {
        return apply(app, update, bytes).await;
    }
    let mut received = 0u64;
    let mut last = 0;
    // The plugin verifies the signature before returning any installer.
    let downloaded = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if let Some(total) = total.filter(|size| *size > 0) {
                    let progress = (received.saturating_mul(100) / total).min(99) as u8;
                    if progress != last {
                        last = progress;
                        let _ = change(app, |s| s.progress = progress);
                    }
                }
            },
            || {},
        )
        .await;
    let Ok(bytes) = downloaded else {
        return change(app, |s| s.phase = Phase::Error);
    };
    // Dismissing during download cancels consent to restart, even if the
    // user subsequently opens the progress dialog again.
    let pending = change(app, |s| {
        if s.finish_download() {
            Some((update, bytes))
        } else {
            s.package = Some(Package::Signed(update));
            s.verified = Some(bytes);
            None
        }
    })?;
    if let Some((update, bytes)) = pending {
        apply(app, update, bytes).await?;
    }
    Ok(())
}

async fn apply(app: &AppHandle, update: Box<Update>, bytes: Vec<u8>) -> Result<(), String> {
    if !crate::prepare_install(app).await {
        return change(app, |s| {
            s.package = Some(Package::Signed(update));
            s.verified = Some(bytes);
            s.phase = Phase::SaveError;
        });
    }
    if update.install(bytes).is_err() {
        change(app, |s| s.phase = Phase::Error)?;
    }
    Ok(())
}

pub fn init(app: &AppHandle, isolated: bool) {
    let signed = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config["pubkey"].as_str())
        .is_some_and(|key| !key.trim().is_empty());
    let enabled = !cfg!(debug_assertions)
        && !isolated
        && (cfg!(all(target_os = "windows", target_arch = "x86_64")) && signed
            || cfg!(all(target_os = "macos", target_arch = "aarch64")));
    app.manage(Mutex::new(Updates::new(
        app.package_info().version.to_string(),
        enabled,
    )));
    if enabled {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(10)).await;
            loop {
                let _ = check(&app, false).await;
                tokio::time::sleep(Duration::from_secs(12 * 60 * 60)).await;
            }
        });
    }
}

pub async fn command(app: AppHandle, action: String) -> Result<Value, String> {
    match action.as_str() {
        "check" => check(&app, true).await?,
        "install" => install(&app).await?,
        "dismiss" => change(&app, Updates::dismiss)?,
        "status" => (),
        _ => return Err("未知的更新操作".into()),
    }
    let state = app.state::<Mutex<Updates>>();
    let updates = state.lock().map_err(|_| "更新状态不可用")?;
    Ok(updates.snapshot())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn available() -> CheckResult {
        Ok(Some(Release {
            version: Version::new(1, 2, 4),
            package: Package::Manual("manual".into()),
            notes: "新增两组贴纸\n优化提醒动画".into(),
        }))
    }

    #[test]
    fn release_notes_are_optional_and_bounded_at_character_boundaries() {
        assert_eq!(release_notes(None), "");
        assert_eq!(release_notes(Some("  \r\n ")), "");
        let text = "喵".repeat(MAX_NOTES_CHARS - 1);
        assert_eq!(
            release_notes(Some(&format!(" {text}🎄!"))),
            format!("{text}🎄")
        );
    }

    #[test]
    fn notes_follow_the_checked_version_until_a_new_check_starts() {
        let mut state = Updates::new("1.2.3".into(), true);
        assert!(state.begin_check(false));
        state.finish_check(available());
        assert_eq!(state.snapshot()["notes"], "新增两组贴纸\n优化提醒动画");
        state.dismiss();
        if !cfg!(target_os = "macos") {
            assert!(!state.begin_check(true));
            assert_eq!(state.snapshot()["notes"], "新增两组贴纸\n优化提醒动画");
            state.dismiss();
        }
        assert!(state.begin_check(false));
        assert_eq!(state.snapshot()["notes"], "");
        state.finish_check(Ok(None));
        assert_eq!(state.snapshot()["notes"], "");
    }

    #[test]
    fn preview_does_not_check_even_on_request() {
        let mut state = Updates::new("1.2.3".into(), false);
        assert!(!state.begin_check(false));
        assert!(!state.visible);
        assert!(!state.begin_check(true));
        assert!(state.visible);
        assert_eq!(state.snapshot()["phase"], "unsupported");
        assert!(state.begin_install().is_none());
    }

    #[test]
    fn background_check_prompts_only_for_a_new_release() {
        let mut state = Updates::new("1.2.3".into(), true);
        assert!(state.begin_check(false));
        state.finish_check(Err(()));
        assert!(!state.visible);
        assert!(state.begin_check(false));
        state.finish_check(Ok(None));
        assert!(!state.visible);
        assert!(state.begin_check(false));
        state.finish_check(available());
        assert!(state.visible);
        assert!(!state.begin_check(false));
        assert_eq!(state.snapshot()["version"], "1.2.4");
        assert!(state.snapshot().get("package").is_none());
        state.dismiss();
        assert!(state.begin_install().is_none());
    }

    #[test]
    fn manual_check_joins_inflight_request_and_honors_dismissal() {
        let mut state = Updates::new("1.2.3".into(), true);
        assert!(state.begin_check(false));
        assert!(!state.begin_check(true));
        assert!(state.visible);
        state.dismiss();
        state.finish_check(available());
        assert_eq!(state.phase, Phase::Available);
        assert!(!state.visible);
    }

    #[test]
    fn manual_download_consumes_one_explicit_confirmation() {
        let mut state = Updates::new("1.2.3".into(), true);
        assert!(state.begin_check(true));
        state.finish_check(available());
        assert!(matches!(
            state.begin_install(),
            Some((Package::Manual(_), None))
        ));
        assert!(!state.visible);
        assert!(state.begin_install().is_none());
    }

    #[test]
    fn reopening_after_dismiss_does_not_authorize_restart() {
        let mut state = Updates::new("1.2.3".into(), true);
        state.phase = Phase::Downloading;
        state.visible = true;
        state.install_after_download = true;
        state.dismiss();
        assert!(!state.begin_check(true));
        assert!(!state.finish_download());
        assert_eq!(state.phase, Phase::Ready);
        state.dismiss();
        assert!(!state.begin_check(false));
        assert_eq!(state.phase, Phase::Ready);
        state.phase = Phase::SaveError;
        assert!(!state.begin_check(true));
        assert_eq!(state.snapshot()["phase"], "save-error");
        state.phase = Phase::Installing;
        state.dismiss();
        assert!(state.visible);
    }

    #[test]
    fn require_stable_newer_windows_installer_for_this_repository() {
        let current = Version::new(1, 2, 3);
        let url = format!("{DOWNLOAD}/v1.2.4/StickyNote-Setup-1.2.4.exe");
        assert!(windows_release(&current, "1.2.4", &url, "sig").is_ok());
        assert!(windows_release(&current, "1.2.4", &url, " ").is_err());
        assert!(windows_release(&current, "1.2.4", "https://example.com", "sig").is_err());
        for input in ["1.2.3", "1.0.0", "1.2.4-beta", "1.2.4+1", "1.2.4/../"] {
            let url = format!("{DOWNLOAD}/v{input}/StickyNote-Setup-{input}.exe");
            assert!(windows_release(&current, input, &url, "sig").is_err());
        }
    }

    #[test]
    fn mac_uses_only_canonical_uploaded_arm64_dmg() {
        let current = Version::new(1, 2, 3);
        let mut release = json!({
            "tag_name": "v1.2.10", "draft": false, "prerelease": false,
            "assets": [{"name":"StickyNote-1.2.10-mac-arm64.dmg", "state":"uploaded",
                "size":1, "browser_download_url":"https://example.com/wrong.dmg"}]
        });
        assert_eq!(mac_release(&current, &release).unwrap().unwrap().notes, "");
        release["body"] = json!(" - 新增贴纸\n- 优化提醒动画\n");
        let checked = mac_release(&current, &release).unwrap().unwrap();
        assert_eq!(checked.notes, "- 新增贴纸\n- 优化提醒动画");
        let Package::Manual(url) = checked.package else {
            panic!("expected a manual download");
        };
        assert_eq!(
            url,
            format!("{DOWNLOAD}/v1.2.10/StickyNote-1.2.10-mac-arm64.dmg")
        );
        assert!(mac_release(&Version::new(1, 3, 0), &release)
            .unwrap()
            .is_none());
        release["assets"][0]["size"] = json!(0);
        assert!(mac_release(&current, &release).is_err());
        release["prerelease"] = json!(true);
        assert!(mac_release(&Version::new(1, 3, 0), &release).is_err());
    }
}
