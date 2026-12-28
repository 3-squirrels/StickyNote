#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod autostart;
mod frame;
mod geometry;
mod screen;
mod storage;
mod studio;
mod tray;
mod updates;

use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use studio::Studio;
use tauri::{AppHandle, Emitter, EventTarget, Manager, RunEvent, WebviewWindow, WindowEvent};
use tauri_plugin_opener::OpenerExt;

type Desk = Mutex<Studio>;
static EXITING: AtomicBool = AtomicBool::new(false);

fn emit(win: &WebviewWindow, event: Value) {
    if let Err(e) = win.emit_to(EventTarget::webview_window(win.label()), "sticky", event) {
        eprintln!("窗口消息发送失败 {e}");
    }
}

fn emit_main(app: &AppHandle, event: Value) {
    if let Some(win) = app.get_webview_window("main") {
        if event["type"] == "update-status" {
            let visible = event["data"]["visible"] == true;
            if let Ok(mut desk) = app.state::<Desk>().lock() {
                desk.update_visible = visible;
                if !visible && desk.folded() {
                    let _ = win.hide();
                }
            }
        }
        emit(&win, event);
    }
}

fn show(win: &WebviewWindow, focus: bool) {
    if storage::testing() {
        return;
    }
    if win.is_minimized().unwrap_or(false) {
        let _ = win.unminimize();
    }
    let _ = win.show();
    if focus {
        let _ = win.set_focus();
    }
}
fn show_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        show(&win, true);
    }
}
fn open_main(app: &AppHandle) {
    show_main(app);
    if app
        .try_state::<Desk>()
        .is_some_and(|d| d.lock().is_ok_and(|s| s.empty()))
    {
        emit_main(app, json!({"type":"navigate","panel":"search"}));
    }
}
static DRAINING: AtomicBool = AtomicBool::new(false);

// Wait for each renderer's ordered IPC queue AND for child edits to be
// acknowledged by the main React snapshot. Never block the event loop here.
async fn drain(app: &AppHandle, installing: bool) -> bool {
    let state = app.state::<Desk>();
    if let Ok(mut desk) = state.lock() {
        desk.begin_drain();
    }
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(10) {
        tokio::time::sleep(Duration::from_millis(30)).await;
        if let Ok(mut desk) = state.try_lock() {
            if let Some(saved) = desk.finish_drain(app, installing) {
                return saved;
            }
        }
    }
    false
}
async fn prepare_install(app: &AppHandle) -> bool {
    if DRAINING.swap(true, Ordering::AcqRel) {
        return false;
    }
    let saved = drain(app, true).await;
    DRAINING.store(false, Ordering::Release);
    saved
}
fn request_quit(app: &AppHandle) {
    if DRAINING.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if drain(&app, false).await {
            EXITING.store(true, Ordering::Release);
            app.exit(0);
            return;
        }
        DRAINING.store(false, Ordering::Release);
        show_main(&app);
        emit_main(&app, json!({"type":"save-error"}));
    });
}

fn route(
    app: AppHandle,
    win: WebviewWindow,
    method: String,
    input: Value,
) -> Result<Value, String> {
    let label = win.label();
    #[cfg(windows)]
    if label == tray::popup::LABEL {
        if method != "tray" {
            return Err("托盘菜单不支持该操作".into());
        }
        return tray::popup::action(&win, input.as_str().unwrap_or_default());
    }
    let main = label == "main";
    match method.as_str() {
        "openMarkdown" if main => return storage::open_markdown(&app),
        "importLegacy" if main => return storage::import_legacy(&app),
        "autostart" if main => return autostart::command(&app, input),
        "pickImage" if main || label.starts_with("note-") => return storage::pick_image(&app),
        "openExternal" if main => {
            let url =
                tauri::Url::parse(input.as_str().unwrap_or_default()).map_err(|e| e.to_string())?;
            if matches!(url.scheme(), "http" | "https") && url.has_host() {
                app.opener()
                    .open_url(url.as_str(), None::<&str>)
                    .map_err(|e| e.to_string())?;
                return Ok(Value::Bool(true));
            }
            return Ok(Value::Bool(false));
        }
        "window" if input == "quit" && main => {
            request_quit(&app);
            return Ok(Value::Null);
        }
        "window" if input == "show" => {
            open_main(&app);
            return Ok(Value::Null);
        }
        _ => {}
    }
    let state = app.state::<Desk>();
    let mut desk = state.lock().map_err(|_| "桌面状态不可用")?;
    if method == "load" {
        return desk.load(&app, label);
    }
    desk.dispatch(&app, label, &method, input)
        .map_err(|e| e.to_string())
}

// Native dialogs and WebView creation may wait on the Windows event loop.
// Do not hold up the event loop waiting for them, or for the desktop mutex.
#[tauri::command]
async fn desktop(
    app: AppHandle,
    window: WebviewWindow,
    method: String,
    input: Value,
) -> Result<Value, String> {
    if method == "update" && window.label() == "main" {
        return updates::command(app, input.as_str().unwrap_or_default().into()).await;
    }
    tauri::async_runtime::spawn_blocking(move || route(app, window, method, input))
        .await
        .map_err(|e| e.to_string())?
}

fn tick(app: AppHandle) {
    let mut last = Instant::now();
    while !EXITING.load(Ordering::Acquire) {
        std::thread::sleep(Duration::from_millis(85));
        let state = app.state::<Desk>();
        let Ok(mut desk) = state.try_lock() else {
            continue;
        };
        desk.flush(&app, false);
        if let Err(e) = desk.poll(&app) {
            eprintln!("顶部便签检测失败 {e}");
        }
        if last.elapsed() >= Duration::from_millis(2500) {
            last = Instant::now();
            if let Err(e) = desk.displays(&app) {
                eprintln!("显示器检测失败 {e}");
            }
            // Hidden system WebViews can throttle browser timers.
            emit_main(&app, json!({"type":"poll-reminders"}));
        }
    }
}

fn main() {
    let isolated = storage::testing() || std::env::var_os("STICKY_USER_DATA").is_some();
    let mut builder = tauri::Builder::default();
    if !isolated {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || open_main(&app));
        }));
    }
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![desktop])
        .setup(move |app| {
            let handle = app.handle();
            let store = storage::Store::open(handle).map_err(std::io::Error::other)?;
            app.manage(Mutex::new(Studio::new(handle, store)?));
            let live = !isolated && !cfg!(debug_assertions);
            autostart::init(handle, live);
            updates::init(handle, !live);
            if !storage::testing() {
                tray::init(handle)?;
            }
            #[cfg(all(windows, debug_assertions))]
            if storage::testing() {
                // Exercise the hidden menu WebView without a tray icon or global shortcut.
                tray::popup::create(handle, false)?;
            }
            let app = handle.clone();
            std::thread::spawn(move || tick(app));
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(windows)]
            if window.label() == tray::popup::LABEL {
                match event {
                    WindowEvent::Focused(false) => {
                        let _ = window.hide();
                    }
                    WindowEvent::CloseRequested { api, .. } if !EXITING.load(Ordering::Acquire) => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    _ => (),
                }
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if EXITING.load(Ordering::Acquire) {
                    return;
                }
                api.prevent_close();
                let label = window.label().to_owned();
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    if let Ok(mut studio) = app.state::<Desk>().lock() {
                        let _ = studio.close(&app, &label);
                    }
                });
            }
        })
        .build(tauri::generate_context!())
        .expect("无法启动 StickyNote Studio");
    app.run(|app, event| match event {
        RunEvent::ExitRequested { api, .. } if !EXITING.load(Ordering::Acquire) => {
            api.prevent_exit();
            request_quit(app);
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => {
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || open_main(&app));
        }
        _ => {}
    });
}
