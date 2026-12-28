//! Window positions and sizes use the logical pixels stored in windows.json.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

impl Rect {
    pub fn right(self) -> i32 {
        self.x.saturating_add(self.width)
    }

    pub fn bottom(self) -> i32 {
        self.y.saturating_add(self.height)
    }

    fn overlap(self, other: Self) -> i64 {
        let width = self
            .right()
            .min(other.right())
            .saturating_sub(self.x.max(other.x));
        let height = self
            .bottom()
            .min(other.bottom())
            .saturating_sub(self.y.max(other.y));
        i64::from(width.max(0)) * i64::from(height.max(0))
    }
}

pub const LEFT_TAB_GUTTER: i32 = 48;

pub fn with_left_tabs(base: Rect, area: Rect, enabled: bool) -> Rect {
    let base = fit(base, area, 288, 252);
    if !enabled {
        return base;
    }
    fit(
        Rect {
            x: base.x.saturating_sub(LEFT_TAB_GUTTER),
            width: base.width.saturating_add(LEFT_TAB_GUTTER),
            ..base
        },
        area,
        288 + LEFT_TAB_GUTTER,
        252,
    )
}

pub fn strip_left_tabs(frame: Rect, enabled: bool) -> Rect {
    if !enabled {
        return frame;
    }
    Rect {
        x: frame.x.saturating_add(LEFT_TAB_GUTTER),
        width: frame.width.saturating_sub(LEFT_TAB_GUTTER).max(288),
        ..frame
    }
}

pub fn fit(rect: Rect, area: Rect, min_width: i32, min_height: i32) -> Rect {
    // Even the minimum editor size may be larger than a small work area.
    let width = rect.width.max(min_width).min(area.width);
    let height = rect.height.max(min_height).min(area.height);
    Rect {
        x: rect
            .x
            .clamp(area.x, area.x.saturating_add(area.width - width)),
        y: rect
            .y
            .clamp(area.y, area.y.saturating_add(area.height - height)),
        width,
        height,
    }
}

/// Temporary WebView bounds, the original note inside it, and the menu side.
/// Keep the sheet stationary when possible. If neither gap is large enough,
/// borrow space on the wider side so the sheet moves the shortest distance.
pub fn side_popover(
    note: Rect,
    area: Rect,
    extra: i32,
    min_height: i32,
) -> (Rect, Rect, &'static str) {
    let left = note.x.saturating_sub(area.x);
    let right = area.right().saturating_sub(note.right());
    let use_left = right < extra && left > right;
    let width = note.width.saturating_add(extra).min(area.width);
    let offset = if use_left {
        (width - note.width).max(0)
    } else {
        0
    };
    let frame = fit(
        Rect {
            x: note.x.saturating_sub(offset),
            width,
            ..note
        },
        area,
        1,
        min_height,
    );
    let sheet = Rect {
        x: offset,
        y: note.y.saturating_sub(frame.y),
        ..note
    };
    (frame, sheet, if use_left { "left" } else { "right" })
}

/// Grow into free space around the note. The sticker grid scrolls when
/// there is room for a row but not for the entire palette.
pub fn sticker_popover(
    note: Rect,
    area: Rect,
    width: i32,
    height: i32,
    min_below: i32,
) -> (Rect, Rect, &'static str) {
    let below = area.bottom().saturating_sub(note.bottom());
    let left = note.x.saturating_sub(area.x);
    let right = area.right().saturating_sub(note.right());
    let above = note.y.saturating_sub(area.y);
    let sheet = Rect { x: 0, y: 0, ..note };
    if below >= min_below {
        let extra = below.min(height);
        return (
            Rect {
                height: note.height + extra,
                ..note
            },
            sheet,
            "bottom",
        );
    }
    if left.max(right) < width && above >= min_below {
        let extra = above.min(height);
        let frame = Rect {
            y: note.y - extra,
            height: note.height + extra,
            ..note
        };
        return (frame, Rect { y: extra, ..sheet }, "top");
    }
    // Never move the sheet to make the side panel fit on a small display.
    side_popover(note, area, width.min(left.max(right).max(0)), 0)
}

pub fn side_at(rect: Rect, area: Rect) -> Option<&'static str> {
    const TOLERANCE: i32 = 8;
    if rect.x <= area.x.saturating_add(TOLERANCE) {
        Some("left")
    } else if rect.right() >= area.right().saturating_sub(TOLERANCE) {
        Some("right")
    } else if rect.y <= area.y.saturating_add(TOLERANCE) {
        Some("top")
    } else {
        None
    }
}

/// The caller fits the saved bounds to their own monitor before placement.
pub fn place_note(area: Rect, occupied: &[Rect], size: Rect, saved: Option<Rect>) -> Rect {
    if let Some(old) = saved {
        if !occupied
            .iter()
            .any(|r| r.x.abs_diff(old.x) < 44 && r.y.abs_diff(old.y) < 44)
        {
            return old;
        }
    }

    let initial = fit(
        Rect {
            x: area.right().saturating_sub(size.width).saturating_sub(28),
            y: area.y.saturating_add(28),
            ..size
        },
        area,
        260,
        200,
    );
    let mut xs = vec![initial.x];
    let mut ys = vec![initial.y];
    for r in occupied {
        xs.extend([r.x.saturating_sub(initial.width), r.right()]);
        ys.extend([r.bottom(), r.y.saturating_sub(initial.height)]);
    }
    xs.extend([area.x.saturating_add(20), area.x]);
    ys.extend([area.y.saturating_add(20), area.y]);

    // Shared rows and columns should only be scored once. Preserve candidate
    // order to break ties between equal gaps exactly as the original desk did.
    let mut seen = HashSet::with_capacity(xs.len());
    xs.retain(|&x| seen.insert(x));
    seen.clear();
    ys.retain(|&y| seen.insert(y));
    let mut best = initial;
    let mut score = i64::MAX;
    for y in ys {
        for &x in &xs {
            let candidate = fit(Rect { x, y, ..initial }, area, 260, 200);
            let mut cost = 0_i64;
            for &other in occupied {
                cost = cost.saturating_add(candidate.overlap(other));
                if cost >= score {
                    break;
                }
            }
            if cost == 0 {
                return candidate;
            }
            if cost < score {
                score = cost;
                best = candidate;
            }
        }
    }
    if occupied.iter().any(|r| r.x == best.x && r.y == best.y) {
        let gap = 36 * (1 + (occupied.len() % 5) as i32);
        let offset = |pos: i32, start: i32| {
            if pos > start.saturating_add(gap) {
                pos - gap
            } else {
                pos.saturating_add(gap)
            }
        };
        best.x = offset(best.x, area.x);
        best.y = offset(best.y, area.y);
        best = fit(best, area, 260, 200);
    }
    best
}

pub const BOOKMARK_PITCH: i32 = 40;

// A row begins four pixels below its window. Neighbouring rows can share
// those margins, so group origins are exactly one pitch apart.
pub fn bookmark_y(area: Rect, desired: i32, taken: &[i32]) -> Option<i32> {
    let bottom = area.bottom().saturating_sub(BOOKMARK_PITCH + 8).max(area.y);
    let y = desired.clamp(area.y, bottom);
    let fits = |pos: &i32| {
        (area.y..=bottom).contains(pos)
            && taken
                .iter()
                .all(|v| v.abs_diff(*pos) >= BOOKMARK_PITCH as u32)
    };
    if fits(&y) {
        return Some(y);
    }
    taken
        .iter()
        .flat_map(|v| {
            [
                v.saturating_sub(BOOKMARK_PITCH),
                v.saturating_add(BOOKMARK_PITCH),
            ]
        })
        .filter(fits)
        .min_by_key(|pos| (pos.abs_diff(y), *pos))
}

pub const BOOKMARK_WIDTH: i32 = 198;
const BOOKMARK_TIP: i32 = 12;

pub fn bookmark_rect(side: &str, area: Rect, count: usize, expanded: bool, y: Option<i32>) -> Rect {
    let width = area.width.min(if expanded {
        BOOKMARK_WIDTH
    } else {
        BOOKMARK_TIP
    });
    let rows = count
        .saturating_mul(BOOKMARK_PITCH as usize)
        .saturating_add(8);
    let height = rows.min((i64::from(area.height) * 9 / 10) as usize) as i32;
    Rect {
        x: if side == "left" {
            area.x
        } else {
            area.right() - width
        },
        y: y.unwrap_or(area.y).clamp(area.y, area.bottom() - height),
        width,
        height,
    }
}

// Keep the Windows WebView stationary. Only the exposed paper accepts input.
#[cfg(any(windows, test))]
pub fn bookmark_clip(side: &str, frame: Rect, preview: Option<i32>) -> Rect {
    let width = preview
        .unwrap_or(BOOKMARK_TIP)
        .max(BOOKMARK_TIP)
        .min(frame.width);
    Rect {
        x: if side == "right" {
            frame.width - width
        } else {
            0
        },
        y: 0,
        width,
        height: frame.height,
    }
}

// The renderer shows just 5 px of paper but accepts hover across the full 10 px.
pub const EDGE_HEIGHT: i32 = 10;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Edge {
    pub left: i32,
    pub width: i32,
}

/// Supply the notes on one monitor, in stable order for coincident centers.
/// An edge is relative to its note, so an expanded editor retains its position.
pub fn top_edges(rects: &[(String, Rect)]) -> HashMap<String, Edge> {
    struct Strip<'a> {
        id: &'a str,
        x: i64,
        start: i64,
        end: i64,
        twice_center: i64,
        limit: i64,
    }
    let mut strips: Vec<_> = rects
        .iter()
        .map(|(id, rect)| {
            let x = i64::from(rect.x);
            let width = i64::from(rect.width);
            let inset = 24.min(width / 4);
            Strip {
                id,
                x,
                start: x + inset,
                end: x + width - inset,
                twice_center: x * 2 + width,
                limit: 0,
            }
        })
        .collect();
    strips.sort_by_key(|strip| strip.twice_center);

    // Match the browser preview: reserve space right-to-left, then divide the
    // overlap at each midpoint. Shrink the minimum only if a strip cannot fit.
    let mut edges = HashMap::with_capacity(rects.len());
    for min in (12..=96_i64).rev().step_by(4).chain((1..=8).rev()) {
        let gap = 6.min(min - 1);
        let mut limit = i64::MAX;
        for strip in strips.iter_mut().rev() {
            strip.limit = strip.end.min(limit);
            limit = strip.limit - min - gap;
        }
        let mut left = i64::MIN;
        for (i, strip) in strips.iter().enumerate() {
            left = left.max(strip.start);
            if strip.limit - left < min {
                break;
            }
            let split = strips.get(i + 1).map_or(strip.end, |next| {
                // Round toward negative infinity on monitors left of the primary.
                (strip.twice_center + next.twice_center - 2 * gap).div_euclid(4)
            });
            let right = strip.limit.min(split.max(left + min));
            edges.insert(
                strip.id.to_owned(),
                Edge {
                    left: (left - strip.x) as i32,
                    width: (right - left) as i32,
                },
            );
            left = right + gap;
        }
        if edges.len() == strips.len() {
            return edges;
        }
        edges.clear();
    }
    // More notes than pixels: keep every strip inside its own sheet.
    for strip in strips {
        edges.insert(
            strip.id.to_owned(),
            Edge {
                left: (strip.start - strip.x) as i32,
                width: (strip.end - strip.start) as i32,
            },
        );
    }
    edges
}

// Mirror DockMini's smoothstep curve and Mini's insets. The native window is
// click-through during retraction, so only poll over paper that is still visible.
pub const RETRACT_MS: u64 = 620;

pub fn retreat_hit(x: i32, y: i32, rect: Rect, remaining_ms: u64) -> bool {
    let t = remaining_ms.min(RETRACT_MS) as f64 / RETRACT_MS as f64;
    let visible = 5.0 + (rect.height as f64 - 49.0 - 5.0) * t * t * (3.0 - 2.0 * t);
    let dy = y.saturating_sub(rect.y);
    (rect.x.saturating_add(24)..rect.right().saturating_sub(24)).contains(&x)
        && dy >= EDGE_HEIGHT
        && (dy as f64) < visible
}

pub fn top_dock_hit(x: i32, y: i32, rect: Rect, display: Rect, edge: Option<Edge>) -> bool {
    if let Some(edge) = edge {
        let left = rect.x.saturating_add(edge.left);
        (left..left.saturating_add(edge.width)).contains(&x)
            && (rect.y..rect.y.saturating_add(EDGE_HEIGHT)).contains(&y)
    } else {
        (rect.x..rect.right()).contains(&x) && (display.y..rect.bottom()).contains(&y)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: i32, height: i32) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn stickers_use_free_space_without_displacing_the_note() {
        let area = rect(-1280, 40, 1280, 800);
        for (note, side) in [
            (rect(-1100, 40, 328, 324), "bottom"),
            (rect(-1100, 300, 328, 324), "bottom"),
            (rect(-1100, 516, 328, 324), "right"),
            (rect(-328, 516, 328, 324), "left"),
            (rect(-1200, 516, 1100, 324), "top"),
            (rect(-1200, 40, 1100, 800), "right"),
        ] {
            let (frame, sheet, direction) = sticker_popover(note, area, 298, 316, 208);
            assert_eq!(direction, side);
            assert_eq!(fit(frame, area, 1, 1), frame);
            assert_eq!(frame.x + sheet.x, note.x);
            assert_eq!(frame.y + sheet.y, note.y);
            assert_eq!((sheet.width, sheet.height), (note.width, note.height));
            if side == "bottom" {
                assert_eq!(frame.bottom(), (note.bottom() + 316).min(area.bottom()));
            }
        }
    }

    #[test]
    fn menu_expands_right_then_left_without_moving_the_sheet() {
        let area = rect(-1024, 32, 1024, 640);
        let middle = rect(-488, 100, 328, 400);
        assert_eq!(
            side_popover(middle, area, 160, 350),
            (rect(-488, 100, 488, 400), rect(0, 0, 328, 400), "right")
        );
        let corner = rect(-328, 420, 328, 252);
        assert_eq!(
            side_popover(corner, area, 160, 350),
            (rect(-488, 322, 488, 350), rect(160, 98, 328, 252), "left")
        );
    }

    #[test]
    fn menu_on_a_small_display_uses_only_the_available_space() {
        let area = rect(0, 0, 510, 300);
        assert_eq!(
            side_popover(rect(62, 0, 328, 300), area, 160, 350),
            (rect(22, 0, 488, 300), rect(0, 0, 328, 300), "right")
        );
        assert_eq!(
            side_popover(rect(145, 0, 350, 300), area, 160, 350),
            (area, rect(160, 0, 350, 300), "left")
        );
        assert_eq!(
            side_popover(rect(16, 0, 494, 300), area, 160, 350),
            (area, rect(16, 0, 494, 300), "left")
        );
    }

    #[test]
    fn saved_coordinates_and_corner_priority_survive_screen_changes() {
        let area = rect(-1024, 32, 1024, 640);
        let saved: Rect =
            serde_json::from_str(r#"{"x":-2000,"y":-1,"width":180,"height":170}"#).unwrap();
        let left = fit(saved, area, 260, 200);
        assert_eq!(left, rect(-1024, 32, 260, 200));
        assert_eq!(fit(saved, area, 1280, 720), area);
        let right = fit(rect(1300, 848, 350, 900), area, 260, 200);
        assert_eq!(right, rect(-350, 32, 350, 640));
        assert_eq!(side_at(left, area), Some("left"));
        assert_eq!(side_at(right, area), Some("right"));
        assert_eq!(side_at(rect(-900, 40, 300, 300), area), Some("top"));
        assert_eq!(side_at(rect(-900, 41, 300, 300), area), None);
    }

    #[test]
    fn restore_keeps_free_locations_and_moves_colliding_notes() {
        let area = rect(-1440, 24, 1440, 900);
        let size = rect(0, 0, 328, 324);
        let mut notes = Vec::new();
        for y in [52, 376] {
            for x in [-356, -684, -1012, -1340] {
                let next = place_note(area, &notes, size, notes.first().copied());
                assert_eq!(next, rect(x, y, 328, 324));
                notes.push(next);
            }
        }
        let saved = notes.pop();
        assert_eq!(Some(place_note(area, &notes, size, saved)), saved);
    }

    #[test]
    fn crowded_screen_exposes_grab_area() {
        let area = rect(0, 0, 600, 500);
        let size = rect(0, 0, 328, 324);
        let mut notes = Vec::new();
        for (x, y) in [(244, 28), (0, 176), (272, 176), (0, 0), (272, 0), (36, 140)] {
            let next = place_note(area, &notes, size, None);
            assert_eq!(next, rect(x, y, 328, 324));
            notes.push(next);
        }
    }

    #[test]
    fn single_bookmark_moves_to_the_closest_free_position() {
        let area = rect(0, -100, 420, 400);
        let occupied = [-100, -60, 20];
        assert_eq!(bookmark_y(area, -5, &occupied), Some(-20));
        assert_eq!(bookmark_y(area, 30, &occupied), Some(60));
        assert_eq!(bookmark_y(area, 139, &occupied), Some(139));
        assert_eq!(bookmark_y(area, i32::MAX, &occupied), Some(252));
        assert_eq!(bookmark_y(rect(0, 0, 600, 88), 0, &[0, 40]), None);
    }

    #[test]
    fn bookmark_clipping_tracks_the_paper_on_both_edges() {
        let frame = rect(-198, 24, 198, 88);
        for (preview, width) in [
            (None, 12),
            (Some(103), 103),
            (Some(999), 198),
            (Some(-1), 12),
        ] {
            assert_eq!(
                bookmark_clip("right", frame, preview),
                rect(198 - width, 0, width, 88)
            );
            assert_eq!(bookmark_clip("left", frame, preview), rect(0, 0, width, 88));
        }
    }

    #[test]
    fn bookmarks_stay_at_the_top_unless_dragged() {
        let area = rect(-1440, 24, 1440, 900);
        for expanded in [false, true] {
            let width = if expanded { 198 } else { 12 };
            let right = bookmark_rect("right", area, 3, expanded, None);
            assert_eq!(right, rect(-width, 24, width, 128));
            for side in ["left", "right"] {
                let bar = bookmark_rect(side, area, 48, expanded, Some(-90));
                assert_eq!((bar.y, bar.height), (24, 810));
                assert_eq!(bookmark_rect(side, area, 3, expanded, Some(180)).y, 180);
                assert_eq!(
                    bookmark_rect(side, area, 3, expanded, Some(2000)).bottom(),
                    924
                );
            }
        }
    }

    #[test]
    fn overlapping_paper_edges_match_the_preview() {
        let cases = [
            (
                vec![(90, 328); 4],
                vec![(24, 70), (100, 64), (170, 64), (240, 64)],
            ),
            (
                vec![(118, 420), (297, 288), (73, 328), (113, 402)],
                vec![(245, 96), (168, 96), (24, 158), (148, 96)],
            ),
            (vec![(-1008, 317), (-876, 319)], vec![(24, 198), (96, 199)]),
        ];
        for (coords, expected) in cases {
            let notes: Vec<_> = coords
                .into_iter()
                .enumerate()
                .map(|(id, (x, w))| (id.to_string(), rect(x, 0, w, 324)))
                .collect();
            let edges = top_edges(&notes);
            for ((id, r), (left, width)) in notes.iter().zip(expected) {
                assert_eq!(edges[id], Edge { left, width });
                for x in [r.x + left, r.x + left + width - 1] {
                    let hits = notes.iter().filter(|(key, note)| {
                        top_dock_hit(x, 5, *note, Rect::default(), Some(edges[key]))
                    });
                    assert_eq!(hits.count(), 1);
                }
            }
        }
    }

    #[test]
    fn partial_retraction_only_reopens_over_visible_paper() {
        let note = rect(-1000, -860, 328, 324);
        let halfway = RETRACT_MS / 2;
        assert!(retreat_hit(-900, -721, note, halfway));
        assert!(!retreat_hit(-900, -720, note, halfway));
        assert!(!retreat_hit(-977, -810, note, halfway));
        assert!(!retreat_hit(-900, -851, note, halfway));
        assert!(!retreat_hit(-900, -810, note, 0));
    }

    #[test]
    fn left_tabs_gutter_expands_left_and_round_trips_base_bounds() {
        let area = rect(0, 0, 1440, 900);
        let base = rect(400, 100, 328, 324);
        assert_eq!(with_left_tabs(base, area, false), base);
        let expanded = with_left_tabs(base, area, true);
        assert_eq!(expanded, rect(400 - LEFT_TAB_GUTTER, 100, 328 + LEFT_TAB_GUTTER, 324));
        assert_eq!(strip_left_tabs(expanded, true), base);
        assert_eq!(strip_left_tabs(base, false), base);
        let near_edge = with_left_tabs(rect(10, 100, 328, 324), area, true);
        assert_eq!(near_edge.x, 0);
        assert_eq!(near_edge.width, 328 + LEFT_TAB_GUTTER);
    }

    #[test]
    fn hover_target_covers_ten_pixels_and_expands_to_the_full_note() {
        let display = rect(-1440, -900, 1440, 900);
        let note = rect(-1000, -860, 328, 324);
        let edge = Some(top_edges(&[("only".into(), note)])["only"]);
        assert_eq!(
            edge,
            Some(Edge {
                left: 24,
                width: 280
            })
        );
        assert!(top_dock_hit(-976, -860, note, display, edge));
        assert!(top_dock_hit(-900, -851, note, display, edge));
        assert!(!top_dock_hit(-900, -850, note, display, edge));
        assert!(!top_dock_hit(-977, -860, note, display, edge));
        assert!(!top_dock_hit(-696, -860, note, display, edge));
        assert!(!top_dock_hit(-900, -880, note, display, edge));
        assert!(top_dock_hit(-900, -880, note, display, None));
        assert!(!top_dock_hit(-900, -536, note, display, None));
    }
}
