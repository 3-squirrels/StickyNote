use serde_json::json;
use tauri::{image::Image, menu::MenuBuilder, tray::TrayIconBuilder, AppHandle};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[cfg(windows)]
pub mod popup;

const NAME: &str = "StickyNote Studio";

// Menu and shortcut callbacks can run on the native event thread. Keep window
// management, save-on-quit and network calls outside that thread.
fn dispatch(app: &AppHandle, action: &str) {
    let app = app.clone();
    let action = action.to_owned();
    tauri::async_runtime::spawn(async move {
        match action.as_str() {
            "open" => {
                crate::open_main(&app);
            }
            "new" => {
                crate::emit_main(&app, json!({"type":"new-note", "desktop":true}));
            }
            "search" | "side" | "trash" | "settings" => {
                crate::show_main(&app);
                crate::emit_main(&app, json!({"type":"navigate", "panel":action}));
            }
            "updates" => {
                crate::show_main(&app);
                let _ = crate::updates::command(app, "check".into()).await;
            }
            "quit" => {
                crate::request_quit(&app);
            }
            _ => (),
        }
    });
}

fn register_shortcut(app: &AppHandle) -> bool {
    let result = app
        .global_shortcut()
        .on_shortcut("CmdOrControl+Alt+N", |app, _, event| {
            if event.state() == ShortcutState::Pressed {
                dispatch(app, "new");
            }
        });
    match result {
        Ok(()) => true,
        Err(error) => {
            eprintln!("无法注册新建便签快捷键，仍可使用托盘菜单。{error}");
            false
        }
    }
}

#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{MenuItemBuilder, SubmenuBuilder, WINDOW_SUBMENU_ID};

    let shortcut = |id: &str, title: &str, keys: &str| {
        MenuItemBuilder::with_id(id, title)
            .accelerator(keys)
            .build(app)
    };
    let application = SubmenuBuilder::new(app, NAME)
        .about_with_text("关于 StickyNote Studio", None)
        .text("updates", "检查更新")
        .item(&shortcut("settings", "设置…", "Cmd+Comma")?)
        .separator()
        .services_with_text("服务")
        .separator()
        .hide_with_text("隐藏 StickyNote Studio")
        .hide_others_with_text("隐藏其他应用")
        .show_all_with_text("全部显示")
        .separator()
        .item(&shortcut("quit", "退出 StickyNote Studio", "Cmd+Q")?)
        .build()?;
    let notes = SubmenuBuilder::new(app, "便签")
        .item(&shortcut("new", "新建桌面便签", "Cmd+N")?)
        .item(&shortcut("search", "全部便签", "Cmd+F")?)
        .text("side", "侧边收纳")
        .text("trash", "回收站")
        .separator()
        .close_window_with_text("关闭窗口")
        .build()?;
    let edit = SubmenuBuilder::new(app, "编辑")
        .undo_with_text("撤销")
        .redo_with_text("重做")
        .separator()
        .cut_with_text("剪切")
        .copy_with_text("复制")
        .paste_with_text("粘贴")
        .select_all_with_text("全选")
        .build()?;
    let window = SubmenuBuilder::with_id(app, WINDOW_SUBMENU_ID, "窗口")
        .minimize_with_text("最小化")
        .maximize_with_text("缩放")
        .fullscreen_with_text("进入全屏")
        .build()?;
    app.set_menu(
        MenuBuilder::new(app)
            .items(&[&application, &notes, &edit, &window])
            .build()?,
    )?;
    Ok(())
}

pub fn init(app: &AppHandle) -> tauri::Result<()> {
    // This listener receives both the macOS application menu and the tray menu.
    app.on_menu_event(|app, event| dispatch(app, event.id().as_ref()));
    #[cfg(target_os = "macos")]
    if let Err(error) = mac_menu(app) {
        eprintln!("无法创建应用菜单。{error}");
    }
    let shortcut = register_shortcut(app);
    let new_note = match shortcut {
        false => "新建桌面便签",
        true if cfg!(target_os = "macos") => "新建桌面便签    ⌥⌘N",
        true => "新建桌面便签    Ctrl+Alt+N",
    };
    let menu = MenuBuilder::new(app)
        .text("open", "打开主窗口")
        .text("new", new_note)
        .text("search", "全部便签")
        .text("side", "侧边收纳")
        .text("trash", "回收站")
        .separator()
        .text("updates", "检查更新")
        .text("quit", "退出")
        .build()?;
    let tooltip = if cfg!(debug_assertions) {
        "StickyNote Studio · 开发预览"
    } else {
        NAME
    };
    let tray = TrayIconBuilder::new().tooltip(tooltip).menu(&menu);
    #[cfg(target_os = "macos")]
    let tray = tray.icon_templated(Image::from_bytes(include_bytes!(
        "../../public/trayTemplate@2x.png"
    ))?);
    #[cfg(not(target_os = "macos"))]
    let tray = {
        use tauri::tray::{MouseButton, TrayIconEvent};
        let icon = match app.default_window_icon() {
            Some(icon) => icon.clone(),
            None => Image::from_bytes(include_bytes!("../../public/trayTemplate@2x.png"))?,
        };
        #[cfg(windows)]
        let tray = {
            if let Err(err) = popup::create(app, shortcut) {
                eprintln!("托盘面板创建失败，将使用系统菜单。{err}");
            }
            tray.show_menu_on_right_click(false)
        };
        tray.icon(icon)
            .show_menu_on_left_click(false)
            .on_tray_icon_event(|tray, event| match event {
                #[cfg(windows)]
                TrayIconEvent::Click {
                    button: MouseButton::Right,
                    button_state: tauri::tray::MouseButtonState::Up,
                    position,
                    ..
                } => {
                    if let Err(err) = popup::show(tray.app_handle(), position) {
                        eprintln!("托盘面板显示失败，将使用系统菜单。{err}");
                        let _ = tray.show_menu();
                    }
                }
                TrayIconEvent::DoubleClick {
                    button: MouseButton::Left,
                    ..
                } => dispatch(tray.app_handle(), "open"),
                _ => (),
            })
    };
    tray.build(app)?;
    Ok(())
}
