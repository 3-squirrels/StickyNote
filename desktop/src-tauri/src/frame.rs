use crate::geometry::{bookmark_rect, fit, side_popover, sticker_popover, Edge, Rect};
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
    pub retreat_until: Option<Instant>,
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
    pub preview_width: Option<i32>,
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
        let bookmark = cfg!(windows) && role == "bookmarks";
        let win = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
            .title(if bookmark { "" } else { "StickyNote Studio" })
            .decorations(false)
            .transparent(true)
            // A clipped transparent HWND can otherwise expose a stale white
            // backing bitmap above and behind the WebView2 paper on redraw.
            .no_redirection_bitmap(bookmark)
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
        #[cfg(windows)]
        if bookmark {
            Self::prepare_bookmarks(&win)?;
        }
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
            preview_width: None,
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

    fn set_popover_bounds(&mut self, rect: Rect) -> tauri::Result<()> {
        #[cfg(windows)]
        if rect.x != self.rect.x || rect.y != self.rect.y {
            self.screen.apply_popup(&self.win, rect)?;
            self.rect = rect;
            return Ok(());
        }
        self.set(self.screen, rect)
    }

    pub fn collapse_popover(&mut self, notify: bool) -> tauri::Result<()> {
        if let Some(original) = self.popover.take() {
            self.set_popover_bounds(original)?;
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
        self.set_popover_bounds(fit(r, self.screen.area, 1, 1))?;
        Ok(json!({"height":original.height}))
    }

    pub fn menu_popover(
        &mut self,
        extra: i32,
        min_height: i32,
        sticker_height: Option<i32>,
    ) -> tauri::Result<Value> {
        let original = self.bounds();
        let (frame, sheet, side) = match sticker_height {
            Some(height) => sticker_popover(original, self.screen.area, extra, height, min_height),
            None => side_popover(original, self.screen.area, extra, min_height),
        };
        self.set_popover_bounds(frame)?;
        self.popover = Some(original);
        Ok(json!({
            "width": sheet.width, "height": sheet.height,
            "windowWidth": frame.width, "windowHeight": frame.height,
            "left": sheet.x, "top": sheet.y, "side": side,
        }))
    }

    // Remove non-client chrome while hidden, before the first size or region change.
    #[cfg(windows)]
    fn prepare_bookmarks(win: &WebviewWindow) -> tauri::Result<()> {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE, SWP_FRAMECHANGED,
            SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_WINDOWEDGE,
            WS_OVERLAPPEDWINDOW, WS_POPUP,
        };
        let hwnd = win.hwnd()?.0 as isize;
        win.run_on_main_thread(move || {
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
        })
    }

    pub fn show_bookmarks(&self) -> tauri::Result<()> {
        debug_assert_eq!(self.role, "bookmarks");
        #[cfg(not(windows))]
        show(&self.win, false);
        // Tao's show() would restore WS_CAPTION. Show only after clipping.
        #[cfg(windows)]
        if !crate::storage::testing() {
            use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
            let hwnd = self.win.hwnd()?.0 as isize;
            self.win.run_on_main_thread(move || {
                // SAFETY: this is the bookmark's own HWND, on its UI thread.
                unsafe {
                    ShowWindow(hwnd as _, SW_SHOWNOACTIVATE);
                }
            })?;
        }
        Ok(())
    }

    pub fn bookmark(
        &mut self,
        screen: Screen,
        preview_width: Option<i32>,
        y: Option<i32>,
    ) -> tauri::Result<()> {
        let count = self.payload["notes"].as_array().map_or(0, Vec::len);
        let frame = bookmark_rect(
            &self.id,
            screen.area,
            count,
            cfg!(windows) || preview_width.is_some(),
            y,
        );
        self.set(screen, frame)?;
        #[cfg(windows)]
        screen.clip(
            &self.win,
            crate::geometry::bookmark_clip(&self.id, frame, preview_width),
        )?;
        self.preview_width = preview_width;
        Ok(())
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
