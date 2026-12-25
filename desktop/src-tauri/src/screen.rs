use crate::geometry::Rect;
#[cfg(not(target_os = "macos"))]
use tauri::PhysicalSize;
use tauri::{AppHandle, Monitor, PhysicalPosition, WebviewWindow};
#[cfg(target_os = "macos")]
use tauri::{LogicalPosition, LogicalSize};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
    pub area: Rect,
    scale: f64,
    #[cfg(any(windows, test))]
    pixels: Rect,
    #[cfg(any(windows, test))]
    bounds: Rect,
}

impl From<Monitor> for Screen {
    fn from(m: Monitor) -> Self {
        let scale = m.scale_factor();
        let r = m.work_area();
        #[cfg(windows)]
        return Self::windows(
            Rect {
                x: m.position().x,
                y: m.position().y,
                width: m.size().width as i32,
                height: m.size().height as i32,
            },
            Rect {
                x: r.position.x,
                y: r.position.y,
                width: r.size.width as i32,
                height: r.size.height as i32,
            },
            scale,
        );
        #[cfg(not(windows))]
        {
            let p = r.position.to_logical::<i32>(scale);
            let s = r.size.to_logical::<i32>(scale);
            Self {
                area: Rect {
                    x: p.x,
                    y: p.y,
                    width: s.width,
                    height: s.height,
                },
                scale,
                #[cfg(test)]
                pixels: Rect::default(),
                #[cfg(test)]
                bounds: Rect::default(),
            }
        }
    }
}

impl Screen {
    #[cfg(any(windows, test))]
    fn windows(pixels: Rect, work: Rect, scale: f64) -> Self {
        let dip = |n: i32| (f64::from(n) / scale).round() as i32;
        // Origins are assigned relative to adjacent displays after enumeration.
        let bounds = Rect {
            x: 0,
            y: 0,
            width: dip(pixels.width),
            height: dip(pixels.height),
        };
        let area = Rect {
            x: dip(work.x - pixels.x),
            y: dip(work.y - pixels.y),
            width: dip(work.width),
            height: dip(work.height),
        };
        Self {
            scale,
            area,
            pixels,
            bounds,
        }
    }

    #[cfg(any(not(target_os = "macos"), test))]
    fn px(self, n: i32) -> i32 {
        (f64::from(n) * self.scale).round() as i32
    }

    #[cfg(any(windows, test))]
    fn windows_position(self, x: i32, y: i32) -> PhysicalPosition<i32> {
        PhysicalPosition::new(
            self.pixels.x + self.px(x - self.bounds.x),
            self.pixels.y + self.px(y - self.bounds.y),
        )
    }

    // All persisted positions use the same logical coordinate system as
    // PointerEvent.screenX/Y. Convert only at the native window boundary.
    pub fn apply(
        self,
        win: &WebviewWindow,
        rect: Rect,
        previous: Option<Rect>,
    ) -> tauri::Result<()> {
        // On macOS Tao converts physical coordinates using the window's
        // current scale. Send points directly when moving between displays.
        if previous.is_none_or(|r| r.x != rect.x || r.y != rect.y) {
            #[cfg(target_os = "macos")]
            win.set_position(LogicalPosition::new(rect.x, rect.y))?;
            #[cfg(windows)]
            win.set_position(self.windows_position(rect.x, rect.y))?;
            #[cfg(not(any(windows, target_os = "macos")))]
            win.set_position(PhysicalPosition::new(self.px(rect.x), self.px(rect.y)))?;
        }
        if previous.is_none_or(|r| r.width != rect.width || r.height != rect.height) {
            #[cfg(target_os = "macos")]
            win.set_size(LogicalSize::new(rect.width as u32, rect.height as u32))?;
            #[cfg(not(target_os = "macos"))]
            win.set_size(PhysicalSize::new(
                self.px(rect.width) as u32,
                self.px(rect.height) as u32,
            ))?;
        }
        Ok(())
    }

    // For a palette on the left or above, two separate changes can expose a
    // frame with the new origin and the old size. Move and resize together.
    #[cfg(windows)]
    pub fn apply_popup(self, win: &WebviewWindow, rect: Rect) -> tauri::Result<()> {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER,
        };
        let hwnd = win.hwnd()?.0 as isize;
        let origin = self.windows_position(rect.x, rect.y);
        win.run_on_main_thread(move || {
            // SAFETY: only this WebView's HWND is updated, on the UI thread.
            unsafe {
                SetWindowPos(
                    hwnd as _,
                    std::ptr::null_mut(),
                    origin.x,
                    origin.y,
                    self.px(rect.width),
                    self.px(rect.height),
                    SWP_NOACTIVATE | SWP_NOZORDER,
                );
            }
        })
    }

    // Keep a region even while expanded. Clearing it can expose stale title pixels.
    #[cfg(windows)]
    pub fn clip(self, win: &WebviewWindow, r: Rect) -> tauri::Result<()> {
        use windows_sys::Win32::Graphics::Gdi::{CreateRectRgn, DeleteObject, SetWindowRgn};
        let hwnd = win.hwnd()?.0 as isize;
        win.run_on_main_thread(move || {
            // SAFETY: hwnd belongs to this WebView. SetWindowRgn transfers
            // ownership of the region to the OS only on success.
            unsafe {
                let region = CreateRectRgn(
                    self.px(r.x),
                    self.px(r.y),
                    self.px(r.right()),
                    self.px(r.bottom()),
                );
                if !region.is_null() && SetWindowRgn(hwnd as _, region, 1) == 0 {
                    DeleteObject(region);
                }
            }
        })
    }
}

#[derive(PartialEq)]
pub struct Screens(Vec<Screen>);

impl Screens {
    pub fn new(app: &AppHandle) -> tauri::Result<Self> {
        let mut screens = Vec::new();
        if let Some(m) = app.primary_monitor()? {
            screens.push(m.into());
        }
        for m in app.available_monitors()? {
            let screen = Screen::from(m);
            if !screens.contains(&screen) {
                screens.push(screen);
            }
        }
        if screens.is_empty() {
            return Err(tauri::Error::Io(std::io::Error::other("找不到显示器")));
        }
        #[cfg(windows)]
        Self::arrange_windows(&mut screens);
        Ok(Self(screens))
    }

    pub fn mixed_dpi(&self) -> bool {
        cfg!(windows)
            && self
                .0
                .iter()
                .any(|screen| screen.scale != self.primary().scale)
    }

    // Windows uses a single physical pixel grid. Scale each display locally,
    // joining full display edges (not work areas) outward from the primary.
    #[cfg(any(windows, test))]
    fn arrange_windows(screens: &mut [Screen]) {
        for i in 1..screens.len() {
            let mut closest = None;
            for &parent in &screens[..i] {
                let a = parent.pixels;
                for (index, child) in screens.iter().enumerate().skip(i) {
                    let b = child.pixels;
                    let dx = a.x.max(b.x) - a.right().min(b.right());
                    let dy = a.y.max(b.y) - a.bottom().min(b.bottom());
                    // Prefer the longest shared edge over a corner contact.
                    let rank = (dx.max(0) + dy.max(0), dx.min(dy));
                    if closest.is_none_or(|(best, _, _)| rank < best) {
                        closest = Some((rank, index, parent));
                    }
                }
            }
            let (_, index, parent) = closest.unwrap();
            screens.swap(i, index);
            let child = &mut screens[i];
            let a = parent.pixels;
            let b = child.pixels;
            let base = parent.bounds;
            let dip = |n: i32| (f64::from(n) / parent.scale).round() as i32;
            let align = |start: i32, end: i32, near: i32, far: i32, length: i32| {
                if end <= near {
                    dip(end - near) - length
                } else if end == far && start != near {
                    dip(far - near) - length
                } else {
                    dip(start - near)
                }
            };
            let x = base.x + align(b.x, b.right(), a.x, a.right(), child.bounds.width);
            let y = base.y + align(b.y, b.bottom(), a.y, a.bottom(), child.bounds.height);
            child.bounds.x = x;
            child.bounds.y = y;
            child.area.x += x;
            child.area.y += y;
        }
    }

    pub fn primary(&self) -> Screen {
        self.0[0]
    }

    pub fn nearest(&self, r: Rect) -> Screen {
        *self
            .0
            .iter()
            .min_by_key(|screen| {
                let a = screen.area;
                let width = i64::from(a.right().min(r.right())) - i64::from(a.x.max(r.x));
                let height = i64::from(a.bottom().min(r.bottom())) - i64::from(a.y.max(r.y));
                let overlap = width.max(0) * height.max(0);
                let dx = width.min(0);
                let dy = height.min(0);
                (
                    -overlap,
                    dx.saturating_mul(dx).saturating_add(dy.saturating_mul(dy)),
                )
            })
            .unwrap()
    }

    // Tao reports NSEvent's global coordinates multiplied by the primary
    // display's scale, even while hovering a different display.
    #[cfg(any(target_os = "macos", test))]
    fn mac_cursor(&self, point: PhysicalPosition<f64>) -> (Screen, i32, i32) {
        let p = point.to_logical::<i32>(self.primary().scale);
        let screen = self.nearest(Rect {
            x: p.x,
            y: p.y,
            width: 1,
            height: 1,
        });
        (screen, p.x, p.y)
    }

    #[cfg(target_os = "macos")]
    pub fn cursor(&self, app: &AppHandle) -> Option<(Screen, i32, i32)> {
        Some(self.mac_cursor(app.cursor_position().ok()?))
    }

    #[cfg(any(windows, test))]
    fn windows_cursor(&self, x: i32, y: i32) -> Option<(Screen, i32, i32)> {
        let screen = *self.0.iter().find(|s| {
            let r = s.pixels;
            (r.x..r.right()).contains(&x) && (r.y..r.bottom()).contains(&y)
        })?;
        let p = screen.pixels;
        let b = screen.bounds;
        let dip = |n: i32| (f64::from(n) / screen.scale).floor() as i32;
        Some((screen, b.x + dip(x - p.x), b.y + dip(y - p.y)))
    }

    #[cfg(windows)]
    pub fn cursor(&self, app: &AppHandle) -> Option<(Screen, i32, i32)> {
        let p = app.cursor_position().ok()?;
        self.windows_cursor(p.x as i32, p.y as i32)
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    pub fn cursor(&self, app: &AppHandle) -> Option<(Screen, i32, i32)> {
        let point = app.cursor_position().ok()?;
        let screen = app
            .monitor_from_point(point.x, point.y)
            .ok()
            .flatten()
            .map(Screen::from)
            .unwrap_or(self.primary());
        let p = point.to_logical::<i32>(screen.scale);
        Some((screen, p.x, p.y))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn display(x: i32, y: i32, scale: f64) -> Screen {
        let full = Rect {
            x,
            y,
            width: 1920,
            height: 1080,
        };
        Screen::windows(full, full, scale)
    }

    #[test]
    fn windows_counts_pixels_from_each_display_origin() {
        let mut screens = Screens(vec![
            display(0, 0, 1.0),
            display(3840, 0, 1.0),
            display(1920, 0, 1.5),
        ]);
        Screens::arrange_windows(&mut screens.0);
        let middle = screens.0[1];
        assert_eq!(middle.area.x, 1920);
        assert_eq!(middle.area.width, 1280);
        assert_eq!(screens.0[2].area.x, 3200);
        assert_eq!(screens.nearest(middle.area), middle);
        assert_eq!(screens.windows_cursor(2070, 60), Some((middle, 2020, 40)));
        assert_eq!(
            middle.windows_position(2020, 40),
            PhysicalPosition::new(2070, 60)
        );
        assert_eq!(screens.windows_cursor(3839, 0), Some((middle, 3199, 0)));
    }

    #[test]
    fn windows_negative_displays_keep_taskbar_insets_and_top_edges() {
        let left = Rect {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
        };
        let work = Rect {
            y: 48,
            height: 1032,
            ..left
        };
        let mut screens = Screens(vec![
            display(0, 0, 1.25),
            Screen::windows(left, work, 1.5),
            display(0, -1080, 2.0),
        ]);
        Screens::arrange_windows(&mut screens.0);
        let (left, x, y) = screens.windows_cursor(-1770, 51).unwrap();
        assert_eq!((left.area.x, left.area.y), (-1280, 32));
        assert_eq!((x, y), (-1180, 34));
        assert_eq!(
            left.windows_position(x, y),
            PhysicalPosition::new(-1770, 51)
        );
        let (above, x, y) = screens.windows_cursor(120, -1076).unwrap();
        assert_eq!((above.area.y, x, y), (-540, 60, -538));
        assert_eq!(
            above.windows_position(x, y),
            PhysicalPosition::new(120, -1076)
        );
    }

    #[test]
    fn mac_cursor_keeps_top_edge_coordinates_across_mixed_dpi_displays() {
        let display = |x, scale| Screen {
            area: Rect {
                x,
                y: 24,
                width: 1440,
                height: 876,
            },
            scale,
            pixels: Rect::default(),
            bounds: Rect::default(),
        };
        for (primary, secondary) in [
            (display(0, 2.0), display(1440, 1.0)),
            (display(0, 1.0), display(-1440, 2.0)),
        ] {
            let screens = Screens(vec![primary, secondary]);
            let x = secondary.area.x + 120;
            let point = PhysicalPosition::new(x as f64 * primary.scale, 26.0 * primary.scale);
            assert_eq!(screens.mac_cursor(point), (secondary, x, 26));
        }
    }
}
