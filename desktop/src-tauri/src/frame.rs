use crate::geometry::{bookmark_rect, fit, side_popover, Edge, Rect};
use crate::screen::Screen;
use crate::{emit, show};
use serde_json::{json, Value};
use std::time::Instant;
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[derive(Clone, Copy)]
pub struct Drag {
    pub start: Rect,
    pub x: i32,
    pub y: i32,
    pub resize: bool,
}

#[derive(Default)]
pub struct Dock {
    pub edge: Edge,
    pub expanded: bool,
    pub suppressed: bool,
    pub held: bool,
    pub left: Option<Instant>,
}

pub struct Frame {
    pub win: WebviewWindow,
    pub role: &'static str,
    pub id: String,
    pub payload: Value,
    pub screen: Screen,
    pub rect: Rect,
    pub drag: Option<Drag>,
    pub dock: Option<Dock>,
    pub popover: Option<Rect>,
    pub expanded: bool,
}

impl Frame {
    pub fn new(
        app: &AppHandle,
        label: &str,
        role: &'static str,
        id: &str,
        payload: Value,
        screen: Screen,
        rect: Rect,
    ) -> tauri::Result<Self> {
        let active = matches!(role, "main" | "note");
        let top = !active || payload["note"]["top"] == true;
        let win = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
            .title("StickyNote Studio")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .maximizable(false)
            .always_on_top(top)
            .visible(false)
            .focused(false)
            .focusable(active)
            .inner_size(rect.width as f64, rect.height as f64)
            .skip_taskbar(role != "main")
            .disable_drag_drop_handler()
            .on_navigation(|url| {
                matches!(
                    (url.scheme(), url.host_str()),
                    ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
                ) || (cfg!(debug_assertions)
                    && url.origin().ascii_serialization() == "http://127.0.0.1:5188")
            })
            .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
            .build()?;
        screen.apply(&win, rect, None)?;
        Ok(Self {
            win,
            role,
            id: id.into(),
            payload,
            screen,
            rect,
            drag: None,
            dock: None,
            popover: None,
            expanded: false,
        })
    }

    pub fn sync(&mut self, data: Value) {
        if self.payload != data {
            emit(&self.win, json!({"type":"sync","data":data}));
            self.payload = data;
        }
    }

    pub fn bounds(&self) -> Rect {
        self.popover.unwrap_or(self.rect)
    }

    pub fn set(&mut self, screen: Screen, rect: Rect) -> tauri::Result<()> {
        screen.apply(
            &self.win,
            rect,
            (screen == self.screen).then_some(self.rect),
        )?;
        self.screen = screen;
        self.rect = rect;
        Ok(())
    }

    pub fn collapse_popover(&mut self, notify: bool) -> tauri::Result<()> {
        if let Some(original) = self.popover.take() {
            self.set(self.screen, original)?;
            if notify {
                emit(&self.win, json!({"type":"popover-close"}));
            }
        }
        Ok(())
    }

    pub fn popover(&mut self, amount: f64) -> tauri::Result<Value> {
        if amount < 0.0 {
            return Ok(Value::Bool(false));
        }
        if amount == 0.0 {
            self.collapse_popover(false)?;
            return Ok(Value::Bool(true));
        }
        let original = self.bounds();
        self.popover = Some(original);
        let r = Rect {
            height: original.height.saturating_add(amount.ceil() as i32),
            ..original
        };
        self.set(self.screen, fit(r, self.screen.area, 1, 1))?;
        Ok(json!({"height":original.height}))
    }

    pub fn menu_popover(&mut self, extra: i32, min_height: i32) -> tauri::Result<Value> {
        let original = self.bounds();
        let (frame, sheet, side) = side_popover(original, self.screen.area, extra, min_height);
        self.set(self.screen, frame)?;
        self.popover = Some(original);
        Ok(json!({
            "width": sheet.width, "height": sheet.height,
            "left": sheet.x, "top": sheet.y, "side": side,
        }))
    }

    pub fn show_bookmarks(&self) -> tauri::Result<()> {
        debug_assert_eq!(self.role, "bookmarks");
        show(&self.win, false);
        // Tao hides the non-client area but retains WS_CAPTION on Windows.
        // When SetWindowRgn is cleared on hover, Windows can repaint that
        // caption behind the paper. Apply this after show rewrites the flags.
        #[cfg(windows)]
        {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE,
                SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
                WS_EX_WINDOWEDGE, WS_OVERLAPPEDWINDOW, WS_POPUP,
            };
            let hwnd = self.win.hwnd()?.0 as isize;
            self.win.run_on_main_thread(move || {
                let hwnd = hwnd as windows_sys::Win32::Foundation::HWND;
                // SAFETY: this is the bookmark's own HWND, on its UI thread.
                unsafe {
                    let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
                    let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
                    SetWindowLongW(
                        hwnd,
                        GWL_STYLE,
                        ((style & !WS_OVERLAPPEDWINDOW) | WS_POPUP) as i32,
                    );
                    SetWindowLongW(hwnd, GWL_EXSTYLE, (ex & !WS_EX_WINDOWEDGE) as i32);
                    SetWindowPos(
                        hwnd,
                        std::ptr::null_mut(),
                        0,
                        0,
                        0,
                        0,
                        SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
                    );
                }
            })?;
        }
        Ok(())
    }

    pub fn bookmark(
        &mut self,
        screen: Screen,
        expanded: bool,
        y: Option<i32>,
    ) -> tauri::Result<()> {
        let count = self.payload["notes"].as_array().map_or(0, Vec::len);
        let rect = bookmark_rect(&self.id, screen.area, count, expanded, y);
        let mut frame = rect;
        let mut clip = None;
        if cfg!(windows) && rect.width < 64 {
            frame.width = 64;
            if self.id == "right" {
                frame.x = rect.right() - 64;
            }
            clip = Some(Rect {
                x: rect.x - frame.x,
                y: 0,
                ..rect
            });
        }
        self.set(screen, frame)?;
        self.expanded = expanded;
        screen.clip(&self.win, clip)
    }

    pub fn edge(&self) -> Option<Edge> {
        self.dock.as_ref().filter(|d| !d.expanded).map(|d| d.edge)
    }

    pub fn update_edge(&mut self) -> tauri::Result<()> {
        let edge = self.edge();
        if edge.is_some() {
            self.collapse_popover(true)?;
        }
        self.win.set_focusable(edge.is_none())?;
        self.win.set_ignore_cursor_events(edge.is_some())?;
        self.win
            .set_always_on_top(self.dock.is_some() || self.payload["note"]["top"] == true)?;
        emit(&self.win, json!({"type":"top-edge","edge":edge}));
        if edge.is_none() {
            show(&self.win, false);
        }
        Ok(())
    }
}
