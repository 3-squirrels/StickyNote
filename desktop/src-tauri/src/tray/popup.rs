//! A single reusable Windows tray menu. It never joins the editor's save queue.
use crate::geometry::Rect;
use serde_json::Value;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const LABEL: &str = "tray-menu";
// Logical size, including room for the soft shadow in tray.css.
const WIDTH: i32 = 236;
const HEIGHT: i32 = 280;

pub fn create(app: &AppHandle, shortcut: bool) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("tray.html".into()))
        .title("")
        .inner_size(WIDTH as f64, HEIGHT as f64)
        .visible(false)
        .focused(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .transparent(true)
        .shadow(false)
        .disable_drag_drop_handler()
        .initialization_script(format!("window.stickyShortcut = {shortcut}"))
        .on_navigation(|url| {
            matches!(
                (url.scheme(), url.host_str()),
                ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
            ) || (cfg!(debug_assertions)
                && url.origin().ascii_serialization() == "http://127.0.0.1:5188")
        })
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
        .build()?;
    Ok(())
}

// Tray coordinates and work areas are already physical pixels. Scale only
// dimensions, including on screens to the left or above the primary display.
fn placement(area: Rect, scale: f64, x: i32, y: i32) -> Rect {
    let px = |v: i32| (f64::from(v) * scale).round() as i32;
    let width = px(WIDTH).min(area.width);
    let height = px(HEIGHT).min(area.height);
    let top = if y - height >= area.y { y - height } else { y };
    Rect {
        x: (x - width / 2).clamp(area.x, area.right() - width),
        y: top.clamp(area.y, area.bottom() - height),
        width,
        height,
    }
}

pub fn show(app: &AppHandle, point: PhysicalPosition<f64>) -> tauri::Result<()> {
    let missing = || std::io::Error::other("找不到托盘菜单或显示器");
    let win = app.get_webview_window(LABEL).ok_or_else(missing)?;
    let screen = app
        .monitor_from_point(point.x, point.y)?
        .ok_or_else(missing)?;
    let work = screen.work_area();
    let area = Rect {
        x: work.position.x,
        y: work.position.y,
        width: work.size.width as i32,
        height: work.size.height as i32,
    };
    let r = placement(area, screen.scale_factor(), point.x as i32, point.y as i32);
    win.set_position(PhysicalPosition::new(r.x, r.y))?;
    win.set_size(PhysicalSize::new(r.width as u32, r.height as u32))?;
    win.show()?;
    win.set_focus()
}

pub fn action(win: &WebviewWindow, id: &str) -> Result<Value, String> {
    win.hide().map_err(|err| err.to_string())?;
    match id {
        "dismiss" => (),
        "open" | "new" | "search" | "side" | "trash" | "updates" | "quit" => {
            super::dispatch(win.app_handle(), id);
        }
        _ => return Err("未知的托盘菜单操作".into()),
    }
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_stays_clear_of_taskbar_on_scaled_secondary_screen() {
        let work = Rect {
            x: -1920,
            y: -160,
            width: 1920,
            height: 1030,
        };
        let menu = placement(work, 1.25, -20, 900);
        assert_eq!((menu.right(), menu.bottom()), (0, 870));
        assert_eq!((menu.width, menu.height), (295, 350));
        let left = placement(work, 1.5, -1920, -150);
        assert_eq!((left.x, left.y), (-1920, -150));
    }

    #[test]
    fn top_and_side_taskbars_and_small_work_areas() {
        let work = Rect {
            x: 50,
            y: 48,
            width: 800,
            height: 600,
        };
        assert_eq!(placement(work, 1., 400, 30).y, work.y);
        assert_eq!(placement(work, 1., 20, 400).x, work.x);
        assert_eq!(placement(work, 4., 800, 20), work);
    }
}
