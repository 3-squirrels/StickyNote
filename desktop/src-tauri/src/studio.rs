use crate::frame::{Dock, Drag, Frame};
use crate::geometry::{
    bookmark_rect, bookmark_y, fit, place_note, retreat_hit, side_at, strip_left_tabs,
    top_dock_hit, top_edges, with_left_tabs, Rect, BOOKMARK_PITCH, BOOKMARK_WIDTH, LEFT_TAB_GUTTER,
    RETRACT_MS,
};
use crate::screen::Screens;
use crate::storage::{valid_studio, Store};
use crate::{emit_main, show, show_main};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Result};

const MINI: &str = "@main:mini";
const INITIAL: Rect = Rect {
    x: 0,
    y: 0,
    width: 328,
    height: 324,
};

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}
fn coord(v: &Value) -> Option<i32> {
    v.as_f64().map(|n| n.round() as i32)
}
fn fitted(r: Rect, a: Rect) -> Rect {
    fit(r, a, 288, 252)
}
fn fit_note(r: Rect, a: Rect, left_tabs: bool) -> Rect {
    fit(r, a, if left_tabs { 288 + LEFT_TAB_GUTTER } else { 288 }, 252)
}
fn tab_data(state: &Value) -> Vec<Value> {
    state["notes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|n| n["deleted"] != true && n["sample"] != true)
        .map(|n| {
            let short = |v: &Value| text(v).trim().chars().take(48).collect::<String>();
            json!({
                "id": n["id"],
                "title": short(&n["title"]),
                "text": short(&n["text"]),
                "style": n["style"],
                "tabColor": n["tabColor"],
                "hidden": n["hidden"],
                "archived": n["archived"] == true,
            })
        })
        .collect()
}
fn is_child(note: &Value) -> bool {
    note["sample"] != true
        && note["archived"] != true
        && note["deleted"] != true
        && (note["hidden"] == "top"
            || (note["desktop"] == true && text(&note["hidden"]).is_empty()))
}
fn bookmark_data(state: &Value, side: &str) -> Vec<Value> {
    state["notes"].as_array().into_iter().flatten()
        .filter(|n|n["deleted"]!=true && n["hidden"]==side && n["sample"]!=true)
        .map(|n|{
            let short=|v:&Value|text(v).trim().chars().take(80).collect::<String>();
            let font=if text(&n["font"]).is_empty(){&state["settings"]["font"]}else{&n["font"]};
            json!({"id":n["id"],"style":n["style"],"font":font,"title":short(&n["title"]),"text":short(&n["text"])})
        }).collect()
}

fn bookmark_key(side: &str, note: &Value) -> String {
    format!("@bookmark:{side}:{}", text(&note["id"]))
}

// Share a small WebView between touching bookmarks. A gap is real desktop,
// not a transparent strip intercepting clicks. An overfull rail can scroll.
fn bookmark_groups(
    side: &str,
    area: Rect,
    positions: &HashMap<String, Rect>,
    notes: Vec<Value>,
) -> Vec<(i32, Vec<Value>)> {
    let mut rows: Vec<_> = notes
        .into_iter()
        .map(|n| (positions.get(&bookmark_key(side, &n)).map(|r| r.y), n))
        .collect();
    if rows.is_empty() {
        return Vec::new();
    }
    let legacy = positions.get(&format!("@bookmarks:{side}")).map(|r| r.y);
    // Keep the old rail and its existing order on first load.
    if rows.iter().all(|(saved, _)| saved.is_none()) {
        let start = bookmark_rect(side, area, rows.len(), false, legacy).y;
        return vec![(start, rows.into_iter().map(|(_, n)| n).collect())];
    }
    // Reserve visible slots before fitting off-screen or new bookmarks.
    let bottom = area.bottom().saturating_sub(BOOKMARK_PITCH + 8);
    rows.sort_by_key(|(saved, _)| match saved {
        Some(y) if (area.y..=bottom).contains(y) => 0,
        Some(_) => 1,
        None => 2,
    });
    let capacity = (area.height.saturating_sub(8).max(0) / BOOKMARK_PITCH) as usize;
    let mut taken = Vec::new();
    if rows.len() <= capacity {
        for (saved, _) in &rows {
            let Some(y) = bookmark_y(area, saved.unwrap_or(area.y), &taken) else {
                break;
            };
            taken.push(y);
        }
    }
    if taken.len() < rows.len() {
        rows.sort_by_key(|(saved, _)| saved.unwrap_or(i32::MAX));
        let start = bookmark_rect(side, area, rows.len(), false, rows[0].0).y;
        return vec![(start, rows.into_iter().map(|(_, n)| n).collect())];
    }
    let mut placed: Vec<_> = taken.into_iter().zip(rows).collect();
    placed.sort_by_key(|(y, _)| *y);
    let mut groups: Vec<(i32, Vec<Value>)> = Vec::new();
    for (y, (_, note)) in placed {
        if let Some((top, group)) = groups.last_mut() {
            if y - *top == group.len() as i32 * BOOKMARK_PITCH {
                group.push(note);
                continue;
            }
        }
        groups.push((y, vec![note]));
    }
    groups
}

#[derive(Default)]
struct Edits(HashMap<String, (String, u64)>);
impl Edits {
    fn record(&mut self, event: &Value) {
        if let (Some(source), Some(id), Some(seq)) = (
            event["source"].as_str(),
            event["id"].as_str(),
            event["seq"].as_u64(),
        ) {
            self.0.insert(source.into(), (id.into(), seq));
        }
    }
    fn acknowledge(&mut self, snapshot: &Value) {
        self.0.retain(|source, (id, seq)| {
            snapshot["acks"][id.as_str()][source.as_str()]
                .as_u64()
                .is_none_or(|n| n < *seq)
        });
    }
}

pub struct Studio {
    store: Store,
    state: Value,
    loaded: bool,
    dirty: Option<Instant>,
    failed: bool,
    rejected: bool,
    pending: Edits,
    draining: HashMap<String, u64>,
    positions: HashMap<String, Rect>,
    moved: bool,
    frames: BTreeMap<String, Frame>,
    serial: u64,
    screens: Screens,
    anchor: Rect,
    layout: Value,
    pub update_visible: bool,
}

impl Studio {
    pub fn new(app: &AppHandle, store: Store) -> Result<Self> {
        let screens = Screens::new(app)?;
        let positions: HashMap<String, Rect> =
            serde_json::from_value(store.geometry()).unwrap_or_default();
        let anchor = positions
            .get(MINI)
            .map(|&r| fitted(r, screens.nearest(r).area))
            .unwrap_or_else(|| place_note(screens.primary().area, &[], INITIAL, None));
        let main_screen = screens.nearest(anchor);
        let main = Frame::new(
            app,
            "main",
            "main",
            "",
            Value::Null,
            main_screen,
            with_left_tabs(anchor, main_screen.area, true),
        )?;
        Ok(Self {
            store,
            state: Value::Null,
            loaded: false,
            dirty: None,
            failed: false,
            rejected: false,
            pending: Edits::default(),
            draining: HashMap::new(),
            positions,
            moved: false,
            frames: BTreeMap::from([("main".into(), main)]),
            serial: 0,
            screens,
            anchor,
            layout: json!({"mode":"mini"}),
            update_visible: false,
        })
    }

    pub fn folded(&self) -> bool {
        self.layout["folded"] == true && self.layout["mode"] == "mini"
    }
    pub fn empty(&self) -> bool {
        self.layout["mode"] == "mini" && text(&self.layout["id"]).is_empty()
    }
    fn left_tabs(&self) -> bool {
        self.state["settings"]["leftTabs"] != false
    }

    fn remember(&mut self, key: &str, r: Rect) {
        if self.positions.insert(key.into(), r) != Some(r) {
            self.moved = true;
        }
    }
    fn saved(&self, key: &str) -> Option<Rect> {
        self.positions
            .get(key)
            .map(|&r| fitted(r, self.screens.nearest(r).area))
    }

    pub fn flush(&mut self, app: &AppHandle, force: bool) -> bool {
        if self.moved {
            match self.store.save_geometry(&json!(self.positions)) {
                Ok(()) => self.moved = false,
                Err(e) => eprintln!("无法保存便签位置 {e}"),
            }
        }
        if self
            .dirty
            .is_some_and(|t| force || t.elapsed() >= Duration::from_millis(220))
        {
            match self.store.save(&self.state) {
                Ok(()) => {
                    self.dirty = None;
                    if self.failed {
                        emit_main(app, json!({"type":"save-ok"}));
                    }
                    self.failed = false;
                }
                Err(e) => {
                    eprintln!("保存失败 {e}");
                    if !self.failed {
                        show_main(app);
                        emit_main(app, json!({"type":"save-error"}));
                    }
                    self.dirty = None;
                    self.failed = true;
                }
            }
        }
        !self.failed && !self.rejected && self.pending.0.is_empty()
    }
    pub fn begin_drain(&mut self) {
        self.serial += 1;
        self.draining.clear();
        for (label, frame) in &self.frames {
            if matches!(frame.role, "main" | "note") && self.loaded {
                self.draining.insert(label.clone(), self.serial);
                crate::emit(&frame.win, json!({"type":"drain","token":self.serial}));
            }
        }
    }

    pub fn finish_drain(&mut self, app: &AppHandle, installing: bool) -> Option<bool> {
        if !self.draining.is_empty() || !self.pending.0.is_empty() {
            return None;
        }
        Some((!installing || (self.loaded && !self.state.is_null())) && self.flush(app, true))
    }

    pub fn load(&mut self, app: &AppHandle, label: &str) -> std::result::Result<Value, String> {
        if label == "main" {
            if !self.loaded {
                self.state = self.store.load().inspect_err(|_| show_main(app))?;
                self.loaded = true;
                if let Some(rect) = self.saved(text(&self.state["front"])) {
                    self.anchor = rect;
                }
            }
            return Ok(self.state.clone());
        }
        let f = self.frames.get(label).ok_or("窗口已关闭")?;
        let mut data = f.payload.clone();
        if let Some(edge) = f.edge() {
            data["edge"] = json!(edge);
        }
        Ok(data)
    }

    fn save(&mut self, app: &AppHandle, data: Value) -> Result<bool> {
        self.rejected = !self.loaded || !valid_studio(&data);
        if self.rejected {
            return Ok(false);
        }
        let tabs_changed = self.left_tabs() != (data["settings"]["leftTabs"] != false);
        self.pending.acknowledge(&data);
        self.state = data;
        self.dirty.get_or_insert_with(Instant::now);
        if tabs_changed && self.layout["mode"] == "mini" {
            self.layout(self.layout.clone(), true)?;
        }
        self.reconcile(app)?;
        Ok(!self.failed)
    }

    fn layout(&mut self, next: Value, force: bool) -> Result<()> {
        let mini = next["mode"] == "mini";
        if !mini && next["mode"] != "panel" {
            return Ok(());
        }
        let id = text(&next["id"]);
        let changed = self.layout["id"] != next["id"];
        let left_tabs = if next["leftTabs"].is_boolean() {
            next["leftTabs"] == true
        } else {
            self.left_tabs()
        };
        let tabs_changed = self.layout["leftTabs"] != json!(left_tabs);
        let in_place = mini
            && left_tabs
            && self.layout["mode"] == "mini"
            && !tabs_changed
            && !force
            && self.layout["folded"] != true;
        let resize = force
            || self.layout["mode"] != next["mode"]
            || (mini && ((changed && !in_place) || tabs_changed));
        if changed && !id.is_empty() {
            if !left_tabs || self.layout["folded"] == true {
                self.anchor = self.saved(id).unwrap_or(self.anchor);
            }
            self.remember(id, self.anchor);
            if left_tabs {
                self.remember(MINI, self.anchor);
            }
        }
        let screen = self.screens.nearest(self.anchor);
        let main = self.frames.get_mut("main").unwrap();
        let folded = mini && next["folded"] == true && !self.update_visible;
        if folded {
            // Hide before restoring the main window's saved desktop position.
            main.win.hide()?;
        }
        if resize || changed {
            main.drag = None;
            main.collapse_popover(true)?;
        }
        if resize {
            let r = if mini {
                with_left_tabs(self.anchor, screen.area, left_tabs)
            } else {
                fit(
                    Rect {
                        x: self.anchor.right() - 434,
                        y: self.anchor.y,
                        width: 434,
                        height: 616,
                    },
                    screen.area,
                    1,
                    1,
                )
            };
            main.set(screen, r)?;
        }
        let want_top = mini && next["top"] == true;
        let was_top = self.layout["mode"] == "mini" && self.layout["top"] == true;
        if resize || want_top != was_top {
            main.win.set_always_on_top(want_top)?;
        }
        if !folded && (resize || self.layout["folded"] == true || changed) {
            show(&main.win, true);
        }
        self.layout = next;
        Ok(())
    }

    fn reconcile(&mut self, app: &AppHandle) -> Result<()> {
        let mut active = HashSet::new();
        let mut children = Vec::new();
        let tabs = tab_data(&self.state);
        for note in self.state["notes"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|n| is_child(n))
        {
            active.insert(text(&note["id"]).to_owned());
            children.push(json!({
                "note": note,
                "settings": self.state["settings"],
                "acks": self.state["acks"],
                "tabs": tabs,
            }));
        }
        let mut stale: Vec<_> = self
            .frames
            .iter()
            .filter(|(_, f)| f.role == "note" && !active.contains(f.id.as_str()))
            .map(|(label, _)| label.clone())
            .collect();
        // In tabbed mode, switching or creating tabs while top-docked swaps the
        // active note inside the existing top-docked frame in place so the note
        // stays stationary at its top-edge position without closing or jumping.
        if self.left_tabs() {
            let incoming_top: Vec<usize> = children
                .iter()
                .enumerate()
                .filter(|(_, p)| {
                    p["note"]["hidden"] == "top"
                        && !self
                            .frames
                            .values()
                            .any(|f| f.role == "note" && f.id == text(&p["note"]["id"]))
                })
                .map(|(i, _)| i)
                .collect();
            let stale_top = stale
                .iter()
                .position(|k| self.frames.get(k).is_some_and(|f| f.dock.is_some()));
            if incoming_top.len() == 1 {
                if let Some(pos) = stale_top {
                    let key = stale.remove(pos);
                    let new_id = text(&children[incoming_top[0]]["note"]["id"]).to_owned();
                    let base = {
                        let f = self.frames.get_mut(&key).unwrap();
                        f.collapse_popover(true)?;
                        f.drag = None;
                        f.id = new_id.clone();
                        if let Some(d) = &mut f.dock {
                            if !d.expanded {
                                d.expanded = true;
                                d.suppressed = false;
                                d.left = None;
                                d.retreat_until = None;
                                f.update_edge()?;
                                show(&f.win, true);
                            }
                        }
                        strip_left_tabs(f.bounds(), f.payload["settings"]["leftTabs"] != false)
                    };
                    self.remember(&format!("@top:{new_id}"), base);
                }
            }
        }
        for key in stale {
            self.remove(&key)?;
        }
        for payload in children {
            self.note(app, payload)?;
        }
        self.slots()?;
        for side in ["left", "right"] {
            self.bookmarks(app, side)?;
        }
        Ok(())
    }

    fn remove(&mut self, key: &str) -> Result<()> {
        self.draining.remove(key);
        if let Some(f) = self.frames.remove(key) {
            f.win.destroy()?;
        }
        Ok(())
    }

    fn note(&mut self, app: &AppHandle, payload: Value) -> Result<()> {
        let id = text(&payload["note"]["id"]).to_owned();
        let top = payload["note"]["hidden"] == "top";
        let left_tabs = self.left_tabs();
        let saved = self.saved(&id);
        let key = format!("@top:{id}");
        let docked = self.saved(&key);
        let previous = self
            .frames
            .values_mut()
            .find(|f| f.role == "note" && f.id == id);
        if let Some(f) = previous {
            if f.payload == payload {
                return Ok(());
            }
            let prev_left_tabs = f.payload["settings"]["leftTabs"] != false;
            if top != f.dock.is_some() {
                f.collapse_popover(true)?;
                f.drag = None;
                let base = if top {
                    docked.unwrap_or_else(|| strip_left_tabs(f.rect, prev_left_tabs))
                } else {
                    saved.unwrap_or_else(|| strip_left_tabs(f.rect, prev_left_tabs))
                };
                let screen = self.screens.nearest(base);
                let mut r = with_left_tabs(base, screen.area, left_tabs);
                if top {
                    r.y = screen.area.y;
                }
                f.set(screen, r)?;
                f.dock = top.then(|| Dock {
                    suppressed: true,
                    ..Default::default()
                });
                if !top {
                    f.update_edge()?;
                    show(&f.win, true);
                }
            } else if prev_left_tabs != left_tabs {
                f.collapse_popover(true)?;
                f.drag = None;
                let base = strip_left_tabs(f.bounds(), prev_left_tabs);
                let screen = self.screens.nearest(base);
                let mut r = with_left_tabs(base, screen.area, left_tabs);
                if top {
                    r.y = screen.area.y;
                }
                f.set(screen, r)?;
            }
            if !top
                && (f.payload["note"]["top"] != payload["note"]["top"]
                    || f.payload["note"]["hidden"] == "top")
            {
                f.win.set_always_on_top(payload["note"]["top"] == true)?;
            }
            f.sync(payload);
            if top {
                let rect = strip_left_tabs(f.bounds(), left_tabs);
                self.remember(&key, rect);
            }
            return Ok(());
        }
        let mut occupied = vec![self.anchor];
        occupied.extend(
            self.frames
                .values()
                .filter(|f| f.role == "note")
                .map(|f| strip_left_tabs(f.bounds(), left_tabs)),
        );
        let screen = saved
            .map(|r| self.screens.nearest(r))
            .or_else(|| self.screens.cursor(app).map(|p| p.0))
            .unwrap_or(self.screens.primary());
        let mut base = place_note(screen.area, &occupied, saved.unwrap_or(INITIAL), saved);
        if top {
            base = docked.or(saved).unwrap_or(base);
            base.y = self.screens.nearest(base).area.y;
        }
        let screen = self.screens.nearest(base);
        let mut r = with_left_tabs(base, screen.area, left_tabs);
        if top {
            r.y = screen.area.y;
        }
        self.serial += 1;
        let label = format!("note-{}", self.serial);
        let mut f = Frame::new(app, &label, "note", &id, payload, screen, r)?;
        if top {
            f.dock = Some(Dock {
                suppressed: true,
                ..Default::default()
            });
        }
        self.remember(if top { &key } else { &id }, base);
        show(&f.win, !top && saved.is_none());
        self.frames.insert(label, f);
        Ok(())
    }

    fn bookmarks(&mut self, app: &AppHandle, side: &str) -> Result<()> {
        let mut notes = bookmark_data(&self.state, side);
        let mut available = Vec::new();
        for (label, f) in &self.frames {
            if f.role != "bookmarks" || f.id != side {
                continue;
            }
            if f.drag.is_some() {
                // Preserve the WebView and pointer capture of the dragged row.
                let moving = f.payload["notes"].as_array().unwrap();
                notes.retain(|note| !moving.iter().any(|n| n["id"] == note["id"]));
            } else {
                available.push((label.clone(), f.rect.y));
            }
        }
        let anchor = notes
            .iter()
            .find_map(|n| self.positions.get(&bookmark_key(side, n)))
            .or_else(|| self.positions.get(&format!("@bookmarks:{side}")))
            .or_else(|| {
                notes
                    .first()
                    .and_then(|n| self.positions.get(text(&n["id"])))
            })
            .copied()
            .unwrap_or(self.anchor);
        let screen = self.screens.nearest(anchor);
        let mut groups = bookmark_groups(side, screen.area, &self.positions, notes);
        // Keep unaffected windows in place when a rail splits above them.
        groups.sort_by_key(|(y, _)| !available.iter().any(|(_, top)| top == y));
        for (y, group) in groups {
            let count = group.len();
            let r = bookmark_rect(side, screen.area, count, false, Some(y));
            for (i, n) in group.iter().enumerate() {
                let row = Rect {
                    y: r.y.saturating_add(i as i32 * BOOKMARK_PITCH),
                    height: BOOKMARK_PITCH + 8,
                    ..r
                };
                self.remember(&bookmark_key(side, n), row);
            }
            let data = json!({"notes":group});
            if !available.is_empty() {
                let index = available
                    .iter()
                    .position(|(_, top)| *top == r.y)
                    .unwrap_or(0);
                let (label, _) = available.swap_remove(index);
                let f = self.frames.get_mut(&label).unwrap();
                let resized = f.screen != screen || f.rect.y != r.y || f.rect.height != r.height;
                f.sync(data);
                if resized {
                    f.bookmark(screen, f.preview_width, Some(r.y))?;
                }
            } else {
                self.serial += 1;
                let label = format!("edge-{side}-{}", self.serial);
                let frame = bookmark_rect(side, screen.area, count, cfg!(windows), Some(r.y));
                let mut f = Frame::new(app, &label, "bookmarks", side, data, screen, frame)?;
                f.bookmark(screen, None, Some(r.y))?;
                f.show_bookmarks()?;
                self.frames.insert(label, f);
            }
        }
        for (label, _) in available {
            self.remove(&label)?;
        }
        Ok(())
    }

    fn reminder(&mut self, app: &AppHandle, due: Value) -> Result<()> {
        if due.as_array().is_none_or(Vec::is_empty) {
            return self.remove("reminder");
        }
        let data = json!({"due":due,"settings":self.state["settings"]});
        if let Some(f) = self.frames.get_mut("reminder") {
            f.sync(data);
        } else {
            let screen = self
                .screens
                .cursor(app)
                .map(|p| p.0)
                .unwrap_or(self.screens.primary());
            let r = Rect {
                x: screen.area.right() - 384,
                y: screen.area.bottom() - 320,
                width: 384,
                height: 320,
            };
            let f = Frame::new(app, "reminder", "reminder", "", data, screen, r)?;
            show(&f.win, false);
            self.frames.insert("reminder".into(), f);
        }
        Ok(())
    }

    fn slots(&mut self) -> Result<()> {
        let left_tabs = self.left_tabs();
        let gutter = if left_tabs { LEFT_TAB_GUTTER } else { 0 };
        let mut groups: HashMap<(i32, i32), Vec<_>> = HashMap::new();
        for (label, f) in &self.frames {
            if f.dock.is_some() {
                let a = f.screen.area;
                groups
                    .entry((a.x, a.y))
                    .or_default()
                    .push((label.clone(), strip_left_tabs(f.bounds(), left_tabs)));
            }
        }
        for group in groups.values() {
            for (label, mut edge) in top_edges(group) {
                edge.left = edge.left.saturating_add(gutter);
                let f = self.frames.get_mut(&label).unwrap();
                let d = f.dock.as_mut().unwrap();
                if d.edge != edge {
                    d.edge = edge;
                    if !d.expanded {
                        f.update_edge()?;
                    }
                }
            }
        }
        Ok(())
    }

    pub fn poll(&mut self, app: &AppHandle) -> Result<()> {
        if !self.frames.values().any(|f| f.dock.is_some()) {
            return Ok(());
        }
        let Some((screen, x, y)) = self.screens.cursor(app) else {
            return Ok(());
        };
        let left_tabs = self.left_tabs();
        let mut open = None;
        let mut returning = None;
        let mut over_expanded = false;
        for (label, f) in &mut self.frames {
            if f.drag.is_some() || f.dock.is_none() {
                continue;
            }
            let hit = f.screen == screen && top_dock_hit(x, y, f.rect, f.screen.area, f.edge());
            let d = f.dock.as_mut().unwrap();
            if d.suppressed {
                d.suppressed = hit;
                continue;
            }
            if let Some(until) = d.retreat_until {
                let remaining = until.saturating_duration_since(Instant::now());
                if remaining.is_zero() {
                    d.retreat_until = None;
                } else if f.screen == screen
                    && retreat_hit(
                        x,
                        y,
                        strip_left_tabs(f.rect, left_tabs),
                        remaining.as_millis() as u64,
                    )
                {
                    returning = Some(label.clone());
                }
            }
            if hit || d.held {
                d.left = None;
                over_expanded |= d.expanded;
                if !d.expanded {
                    open = Some(label.clone());
                }
            } else if d.expanded
                && d.left.get_or_insert_with(Instant::now).elapsed() >= Duration::from_millis(300)
            {
                d.expanded = false;
                f.update_edge()?;
            }
        }
        // An overlapping paper sliding away must never steal a newly opened one.
        if !over_expanded && open.is_none() {
            open = returning;
        }
        if let Some(label) = open {
            for (key, f) in &mut self.frames {
                if let Some(d) = &mut f.dock {
                    if !d.held && f.drag.is_none() && d.expanded != (key == &label) {
                        d.expanded = key == &label;
                        // Re-entering a retreating sheet starts a new hover.
                        // Its previous leave deadline has already expired.
                        d.left = None;
                        d.retreat_until = None;
                        f.update_edge()?;
                    }
                }
            }
        }
        Ok(())
    }

    pub fn displays(&mut self, app: &AppHandle) -> Result<()> {
        let screens = Screens::new(app)?;
        if screens == self.screens {
            return Ok(());
        }
        self.screens = screens;
        self.anchor = fitted(self.anchor, self.screens.nearest(self.anchor).area);
        self.layout(self.layout.clone(), true)?;
        let left_tabs = self.left_tabs();
        for f in self.frames.values_mut().filter(|f| f.role != "main") {
            f.collapse_popover(true)?;
            let screen = self.screens.nearest(f.rect);
            f.drag = None;
            if f.role == "bookmarks" {
                f.bookmark(screen, f.preview_width, Some(f.rect.y))?;
            } else if f.role == "note" {
                let base = fitted(strip_left_tabs(f.rect, left_tabs), screen.area);
                let mut r = with_left_tabs(base, screen.area, left_tabs);
                if f.dock.is_some() {
                    r.y = screen.area.y;
                }
                f.set(screen, r)?;
            } else {
                let r = fitted(f.rect, screen.area);
                f.set(screen, r)?;
            }
        }
        for side in ["left", "right"] {
            self.bookmarks(app, side)?;
        }
        self.slots()
    }

    fn bookmark(&mut self, app: &AppHandle, label: &str, input: Value) -> Result<()> {
        let f = self.frames.get_mut(label).unwrap();
        let movement = &input["move"];
        if let Some(y) = coord(&movement["y"]) {
            let action = text(&movement["action"]);
            let rows = f.payload["notes"].as_array().unwrap();
            let Some(index) = rows
                .iter()
                .position(|n| n["id"] == movement["id"] || movement["id"].is_null())
            else {
                return Ok(());
            };
            let note = rows[index].clone();
            let side = f.id.clone();
            if action == "start" {
                let offset = coord(&movement["top"])
                    .map(|top| top.saturating_sub(4))
                    .unwrap_or(index as i32 * BOOKMARK_PITCH);
                f.drag = Some(Drag {
                    start: Rect {
                        y: f.rect.y.saturating_add(offset),
                        ..f.rect
                    },
                    x: 0,
                    y,
                    resize: false,
                });
            } else if let Some(drag) = f.drag {
                let next = if action == "cancel" {
                    drag.start.y
                } else {
                    drag.start.y.saturating_add(y.saturating_sub(drag.y))
                };
                if action == "change" {
                    let split = rows.len() > 1;
                    if split {
                        f.sync(json!({"notes":[note]}));
                    }
                    f.bookmark(f.screen, f.preview_width, Some(next))?;
                    if split {
                        self.bookmarks(app, &side)?;
                    }
                } else if action == "cancel" || action == "end" {
                    f.drag = None;
                    if action == "end" {
                        let area = f.screen.area;
                        let taken: Vec<_> = bookmark_data(&self.state, &side)
                            .iter()
                            .filter(|n| n["id"] != note["id"])
                            .filter_map(|n| {
                                self.positions.get(&bookmark_key(&side, n)).map(|r| r.y)
                            })
                            .collect();
                        let target = bookmark_y(area, next, &taken).unwrap_or(next);
                        let r = bookmark_rect(&side, area, 1, false, Some(target));
                        self.remember(&bookmark_key(&side, &note), r);
                    }
                    self.bookmarks(app, &side)?;
                }
            }
            return Ok(());
        }
        if let Some(expand) = input["expand"].as_bool() {
            let width = expand.then(|| coord(&input["width"]).unwrap_or(BOOKMARK_WIDTH));
            if f.drag.is_none() && f.preview_width != width {
                f.bookmark(f.screen, width, Some(f.rect.y))?;
            }
        }
        if input["open"].is_string()
            && f.payload["notes"]
                .as_array()
                .is_some_and(|ns| ns.iter().any(|n| n["id"] == input["open"]))
        {
            emit_main(app, json!({"type":"restore-note","id":input["open"]}));
        }
        Ok(())
    }

    fn gesture(&mut self, app: &AppHandle, label: &str, input: Value) -> Result<()> {
        let main = label == "main";
        let panel = main && self.layout["mode"] == "panel";
        let left_tabs = !panel && self.left_tabs();
        let f = self.frames.get_mut(label).unwrap();
        let id = if main {
            text(&self.layout["id"]).to_owned()
        } else {
            f.id.clone()
        };
        if !panel
            && (id.is_empty()
                || if main {
                    self.layout["locked"] == true
                } else {
                    f.payload["note"]["locked"] == true
                })
        {
            f.drag = None;
            return Ok(());
        }
        let (Some(x), Some(y)) = (coord(&input["x"]), coord(&input["y"])) else {
            return Ok(());
        };
        // On mixed-DPI Windows desktops WebView screenX/Y switch scales at
        // the boundary. Use a common desktop coordinate space throughout.
        let cursor = if self.screens.mixed_dpi() && !crate::storage::testing() {
            self.screens.cursor(app)
        } else {
            None
        };
        let (x, y) = cursor.map(|(_, x, y)| (x, y)).unwrap_or((x, y));
        let action = text(&input["action"]);
        if action == "move" || (action == "resize" && !panel) {
            f.collapse_popover(true)?;
            f.drag = Some(Drag {
                start: f.rect,
                x,
                y,
                resize: action == "resize",
            });
            return Ok(());
        }
        let Some(d) = f.drag else { return Ok(()) };
        let s = d.start;
        if action == "cancel" {
            f.drag = None;
            return f.set(self.screens.nearest(s), s);
        }
        let dx = x.saturating_sub(d.x);
        let dy = y.saturating_sub(d.y);
        let r = if d.resize {
            Rect {
                width: s.width.saturating_add(dx),
                height: s.height.saturating_add(dy),
                ..s
            }
        } else {
            Rect {
                x: s.x.saturating_add(dx),
                y: s.y.saturating_add(dy),
                ..s
            }
        };
        let screen = if d.resize {
            self.screens.nearest(s)
        } else if let Some((screen, _, _)) = cursor {
            screen
        } else {
            self.screens.nearest(Rect {
                x,
                y,
                width: 1,
                height: 1,
            })
        };
        let r = if panel {
            fitted(r, screen.area)
        } else {
            fit_note(r, screen.area, left_tabs)
        };
        f.set(screen, r)?;
        if action != "end" {
            return Ok(());
        }
        f.drag = None;
        if dx == 0 && dy == 0 {
            return Ok(());
        }
        if panel {
            self.anchor = fitted(
                Rect {
                    x: r.right() - self.anchor.width,
                    y: r.y,
                    ..self.anchor
                },
                screen.area,
            );
            return Ok(());
        }
        let docked = f.dock.is_some();
        let base = strip_left_tabs(r, left_tabs);
        if !d.resize {
            if let Some(side) = side_at(r, screen.area) {
                if docked && side == "top" {
                    let r = Rect {
                        y: screen.area.y,
                        ..r
                    };
                    f.set(screen, r)?;
                    f.dock = Some(Dock {
                        suppressed: true,
                        ..Default::default()
                    });
                    self.remember(&format!("@top:{id}"), strip_left_tabs(r, left_tabs));
                    return self.slots();
                }
                // Leave the window at the drop location until the editor
                // folds it. Its saved desktop position is used on restore.
                if side == "top" {
                    self.remember(&format!("@top:{id}"), base);
                }
                emit_main(
                    app,
                    json!({"type":"patch-note","id":id,"patch":{"hidden":side}}),
                );
                return Ok(());
            }
            if docked {
                f.dock = None;
                f.update_edge()?;
                emit_main(
                    app,
                    json!({"type":"patch-note","id":id,"patch":{"hidden":null,"archived":false}}),
                );
            }
        }
        if main {
            self.anchor = base;
            self.remember(MINI, base);
        }
        if docked && d.resize {
            self.remember(&format!("@top:{id}"), base);
            let restored = self.saved(&id).unwrap_or(base);
            self.remember(
                &id,
                Rect {
                    width: base.width,
                    height: base.height,
                    ..restored
                },
            );
        } else {
            self.remember(&id, base);
        }
        if docked {
            self.slots()?;
        }
        Ok(())
    }

    pub fn close(&mut self, app: &AppHandle, label: &str) -> Result<()> {
        let Some(f) = self.frames.get_mut(label) else {
            return Ok(());
        };
        if f.role == "reminder" {
            return self.remove(label);
        }
        if f.role == "bookmarks" {
            return Ok(());
        }
        f.collapse_popover(true)?;
        f.win.hide()?;
        if f.role == "note" {
            emit_main(
                app,
                json!({"type":"patch-note","id":f.id,"patch":{"desktop":false,"archived":true,"hidden":null}}),
            );
        }
        Ok(())
    }

    pub fn dispatch(
        &mut self,
        app: &AppHandle,
        label: &str,
        method: &str,
        input: Value,
    ) -> Result<Value> {
        let Some(f) = self.frames.get(label) else {
            return Ok(Value::Null);
        };
        let main = label == "main";
        let note = f.role == "note";
        match method {
            "drained" => {
                if self.draining.get(label).copied() == input.as_u64() {
                    self.draining.remove(label);
                }
            }
            "identity" => {
                return Ok(
                    json!({"role":f.role,"id":f.id,"platform":if cfg!(target_os="macos"){"darwin"}else{"win32"}}),
                )
            }
            "save" if main => return self.save(app, input).map(Value::Bool),
            "layout" if main => self.layout(input, false)?,
            "remind" if main => self.reminder(app, input)?,
            "gesture" if main || note => self.gesture(app, label, input)?,
            "bookmark" if f.role == "bookmarks" => self.bookmark(app, label, input)?,
            "popover" if note || (main && self.layout["mode"] == "mini") => {
                let frame = self.frames.get_mut(label).unwrap();
                if let Some(n) = input.as_f64() {
                    return frame.popover(n);
                }
                if let (Some(width), Some(height)) =
                    (input["sideWidth"].as_f64(), input["minHeight"].as_f64())
                {
                    if width > 0.0 && height >= 0.0 {
                        let sticker_height = input["stickerHeight"]
                            .as_f64()
                            .filter(|&h| h >= height)
                            .map(|h| h.ceil() as i32);
                        return frame.menu_popover(
                            width.ceil() as i32,
                            height.ceil() as i32,
                            sticker_height,
                        );
                    }
                }
                return Ok(Value::Bool(false));
            }
            "window" => match text(&input) {
                "close" => self.close(app, label)?,
                "minimize" if main => f.win.minimize()?,
                _ if note && input["dockRetreat"].is_u64() => {
                    if let Some(dock) = &mut self.frames.get_mut(label).unwrap().dock {
                        if !dock.expanded && !dock.suppressed {
                            let ms = input["dockRetreat"].as_u64().unwrap().min(RETRACT_MS);
                            dock.retreat_until = Some(Instant::now() + Duration::from_millis(ms));
                        }
                    }
                }
                _ if note && input["holdDock"].is_boolean() => {
                    if let Some(dock) = &mut self.frames.get_mut(label).unwrap().dock {
                        dock.held = input["holdDock"] == true;
                    }
                }
                _ if main && input["focusNote"].is_string() => {
                    if let Some(child) = self
                        .frames
                        .values_mut()
                        .find(|w| w.role == "note" && w.id == input["focusNote"])
                    {
                        if let Some(d) = &mut child.dock {
                            if !d.expanded {
                                d.expanded = true;
                                d.suppressed = false;
                                d.left = None;
                                d.retreat_until = None;
                                child.update_edge()?;
                            }
                        }
                        show(&child.win, true);
                        if let Some(id) = input["focusLine"].as_str() {
                            // A newly restored WebView may still be loading.
                            child.payload["focusLine"] = json!(id);
                            crate::emit(&child.win, json!({"type":"focus-line","id":id}));
                        }
                    }
                }
                _ => {}
            },
            "send" => {
                match text(&input["type"]) {
                    "patch-note" if note && input["id"] == f.id => self.pending.record(&input),
                    "patch-tab" if note => {}
                    "focus-note" if note => {}
                    "new-note" if note => {}
                    "navigate" if note => show_main(app),
                    "focus-item" if f.role == "reminder" => show_main(app),
                    _ => return Ok(Value::Bool(false)),
                }
                emit_main(app, input);
            }
            _ => return Ok(Value::Bool(false)),
        }
        Ok(Value::Bool(true))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn separates_desktop_top_archived_and_hidden_notes() {
        assert!(is_child(&json!({"desktop":true})));
        assert!(is_child(&json!({"hidden":"top","desktop":false})));
        for n in [
            json!({"desktop":true,"hidden":"right"}),
            json!({"desktop":true,"archived":true}),
            json!({"hidden":"top","deleted":true}),
            json!({"desktop":true,"sample":true}),
        ] {
            assert!(!is_child(&n));
        }
    }
    #[test]
    fn bookmark_only_exposes_a_short_preview() {
        let state = json!({"settings":{"font":"fallback"},"notes":[{"hidden":"right","id":"one","title":"  便签  ","text":"好".repeat(100),"image":"data:"},{"id":"two","hidden":"left"}]});
        let notes = bookmark_data(&state, "right");
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0]["font"], "fallback");
        assert_eq!(notes[0]["title"], "便签");
        assert_eq!(text(&notes[0]["text"]).chars().count(), 80);
        assert!(notes[0].get("image").is_none());
    }
    #[test]
    fn bookmarks_split_and_rejoin_without_moving_their_neighbours() {
        let area = Rect {
            x: 0,
            y: 0,
            width: 920,
            height: 640,
        };
        let a = json!({"id":"a"});
        let b = json!({"id":"b"});
        let c = json!({"id":"c"});
        let notes = vec![a.clone(), b.clone(), c.clone()];
        let mut positions = HashMap::from([("@bookmarks:right".into(), Rect { y: 30, ..area })]);
        assert_eq!(
            bookmark_groups("right", area, &positions, notes.clone()),
            vec![(30, notes.clone())]
        );
        assert_eq!(
            bookmark_groups("left", area, &positions, notes.clone()),
            vec![(0, notes.clone())]
        );
        for (n, y) in [(&a, 30), (&b, 300), (&c, 110)] {
            positions.insert(bookmark_key("right", n), Rect { y, ..area });
        }
        assert_eq!(
            bookmark_groups("right", area, &positions, notes.clone()),
            vec![
                (30, vec![a.clone()]),
                (110, vec![c.clone()]),
                (300, vec![b.clone()])
            ]
        );
        let d = json!({"id":"d"});
        let mut with_new = notes;
        with_new.insert(0, d.clone());
        assert_eq!(
            bookmark_groups("right", area, &positions, with_new),
            vec![(30, vec![a, d, c]), (300, vec![b])]
        );
    }
    #[test]
    fn crowded_bookmarks_share_one_scrollable_window() {
        let area = Rect {
            x: 0,
            y: 0,
            width: 920,
            height: 100,
        };
        let notes: Vec<_> = (0..42).map(|i| json!({"id":i.to_string()})).collect();
        let positions = HashMap::from([(bookmark_key("left", &notes[1]), Rect { y: 0, ..area })]);
        let groups = bookmark_groups("left", area, &positions, notes);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].1.len(), 42);
        assert_eq!(groups[0].1[0]["id"], "1");
    }
    #[test]
    fn old_main_snapshot_cannot_acknowledge_new_child_edits() {
        let mut edits = Edits::default();
        edits.record(&json!({"source":"child","id":"one","seq":3}));
        edits.acknowledge(&json!({"acks":{"one":{"child":2}}}));
        assert!(!edits.0.is_empty());
        edits.acknowledge(&json!({"acks":{"one":{"child":3}}}));
        assert!(edits.0.is_empty());
    }
}
