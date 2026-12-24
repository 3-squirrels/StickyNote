const { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { isDeepStrictEqual } = require('node:util')
const { jsonStore, validStudio, validGeometry, fit, sideAt, topDockHit, placeNote, bookmarkRect, imageURI, openMarkdown, readBounded, imageExtensions } = require('./support.cjs')
const { createUpdates } = require('./updates.cjs')
const { edgeHeight, topEdges } = require('./topEdges.mjs')

const name = 'StickyNote Studio'
const mac = process.platform === 'darwin'
const dist = path.join(__dirname, '../dist')
const icon = path.join(dist, 'app.ico')
const index = path.join(dist, 'index.html')
const dev = !app.isPackaged && process.env.VITE_DEV_SERVER_URL
const entry = dev ? new URL(dev) : pathToFileURL(index)
if (dev && (entry.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(entry.hostname))) {
  throw Error('开发服务器必须使用本机地址')
}

const headless = process.env.STICKY_TEST === '1'
const isolated = !!process.env.STICKY_USER_DATA || headless
const root = process.env.STICKY_USER_DATA || (headless
  ? fs.mkdtempSync(path.join(app.getPath('temp'), 'sticky-test-'))
  : path.join(app.getPath('appData'), name))
if (!path.isAbsolute(root)) throw Error('STICKY_USER_DATA 必须是绝对路径')
fs.mkdirSync(root, { recursive: true })
app.setName(name)
app.setPath('userData', root)
app.setPath('sessionData', root)
const store = jsonStore(path.join(root, 'studio.json'), validStudio)
const geometry = jsonStore(path.join(root, 'windows.json'), validGeometry)
const windows = new Map()
const notes = new Map()
const pendingEdits = new Map()
const bookmarks = new Map()
let main, reminder, state, positions, tray, updates
let quitting = false
const miniMin = { width: 288, height: 252 }
let geometryTimer
let saveTimer
let dirty = false
let failed = false
let rejectedSave = false
const layouts = {
  mini: { width: 328, height: 324 },
  panel: { width: 434, height: 552 }
}
const miniKey = '@main:mini'
const noteSize = layouts.mini
let layout = { mode: 'mini' }
let anchor

function show(win, focus = true) {
  if (headless || !win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  if (focus) {
    win.show()
    win.focus()
  } else {
    win.showInactive()
  }
}

function emit(win, action) {
  if (win && !win.isDestroyed()) win.webContents.send('sticky:event', action)
}

// An empty desktop has no main note to bring forward.
function openMain() {
  show(main)
  if (layout.mode === 'mini' && !layout.id) emit(main, { type: 'navigate', panel: 'search' })
}

// Child windows see changes immediately. Disk writes use the most recent
// snapshot, including during continuous typing, and are flushed before exit.
function flushStudio() {
  clearTimeout(saveTimer)
  saveTimer = null
  if (!dirty) return true
  try {
    // Acknowledgements only belong to the currently running windows.
    const { acks, ...snapshot } = state
    store.write(snapshot)
    dirty = false
    if (failed) emit(main, { type: 'save-ok' })
    failed = false
    return true
  } catch (error) {
    console.error('保存失败', error)
    if (!failed) show(main)
    failed = true
    emit(main, { type: 'save-error' })
    return false
  }
}

function acceptState(next) {
  rejectedSave = !validStudio(next)
  if (rejectedSave) return false
  for (const [source, { id, seq }] of pendingEdits) {
    if (next.acks?.[id]?.[source] >= seq) pendingEdits.delete(source)
  }
  state = next
  dirty = true
  if (!saveTimer) saveTimer = setTimeout(flushStudio, 220)
  reconcile()
  return !failed
}

function spawn(role, id, payload, options, focus = false) {
  const isMain = role === 'main'
  const win = new BrowserWindow({
    title: name, show: false, frame: false,
    ...(mac
      ? { acceptFirstMouse: true, hiddenInMissionControl: role === 'bookmarks' || role === 'reminder' }
      : { icon, autoHideMenuBar: true, skipTaskbar: !isMain }),
    backgroundColor: '#00000000',
    transparent: true, hasShadow: false,
    maximizable: false, minimizable: isMain, fullscreenable: false,
    resizable: false,
    ...options,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: !isMain && role !== 'reminder',
      additionalArguments: ['--sticky-role=' + role, '--sticky-id=' + encodeURIComponent(id)]
    }
  })
  const wc = win.webContents
  const record = { role, id, win, payload }
  windows.set(wc, record)
  win.once('closed', () => {
    windows.delete(wc)
    if (notes.get(id) === win) notes.delete(id)
    if (bookmarks.get(id) === win) bookmarks.delete(id)
    if (reminder === win) reminder = null
  })
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', event => event.preventDefault())
  wc.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) restorePopover(record)
  })
  wc.on('will-redirect', event => event.preventDefault())
  wc.on('will-attach-webview', event => event.preventDefault())
  win.once('ready-to-show', () => {
    if (!isMain || !layout.folded) show(win, focus && !record.topDock)
  })
  const loaded = dev ? win.loadURL(entry.href) : win.loadFile(index)
  loaded.catch(error => {
    if (!win.isDestroyed()) {
      console.error(error)
      if (isMain) app.quit()
      else win.destroy()
    }
  })
  return win
}

function update(win, payload) {
  const record = windows.get(win.webContents)
  record.payload = payload
  emit(win, { type: 'sync', data: payload })
}

const pointerArea = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
const areaFor = rect => screen.getDisplayMatching(rect).workArea
const hidden = side => (state?.notes || []).filter(note => !note.deleted && note.hidden === side)
const payloadFor = fields => ({ ...fields, settings: state.settings, acks: state.acks || {} })

function writeGeometry() {
  clearTimeout(geometryTimer)
  geometryTimer = null
  try {
    geometry.write(positions)
    return true
  } catch (error) {
    console.error('保存窗口位置失败', error)
    return false
  }
}

function remember(id, rect) {
  positions[id] = rect
  clearTimeout(geometryTimer)
  geometryTimer = setTimeout(writeGeometry, 250)
}

function savedBounds(id) {
  const saved = positions[id]
  if (saved) return fit(saved, areaFor(saved), miniMin.width, miniMin.height)
}

function initialMini() {
  return savedBounds(state?.front) || savedBounds(miniKey) ||
    placeNote(screen.getPrimaryDisplay().workArea, [], noteSize)
}

function saveMini(rect) {
  anchor = rect
  remember(miniKey, rect)
  if (layout.id) remember(layout.id, rect)
}

function anchoredBounds(mode) {
  if (mode === 'mini') return fit(anchor, areaFor(anchor), miniMin.width, miniMin.height)
  const { width, height } = layouts[mode]
  return fit({ x: anchor.x + anchor.width - width, y: anchor.y, width, height }, areaFor(anchor))
}

function restorePopover(record, notify = false) {
  if (!record?.popoverBounds) return
  const bounds = record.popoverBounds
  record.popoverBounds = null
  record.win.setBounds(bounds)
  if (notify) emit(record.win, { type: 'popover-close' })
}

// The font controls need room below the note without resizing the paper or
// writing their temporary frame height into the saved desktop geometry.
function popover(record, extraHeight) {
  if (!Number.isFinite(extraHeight) || extraHeight < 0) return false
  if (extraHeight === 0) {
    restorePopover(record)
    return true
  }
  if (record.role !== 'note' && !(record.role === 'main' && layout.mode === 'mini' && layout.id)) return false
  const bounds = record.popoverBounds || record.win.getBounds()
  record.popoverBounds = bounds
  const area = areaFor(bounds)
  const height = Math.min(area.height, bounds.height + Math.ceil(extraHeight))
  record.win.setBounds({ ...bounds, height,
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)) })
  return { height: bounds.height }
}

function setLayout(next) {
  if (!next || !Object.hasOwn(layouts, next.mode)) return false
  const { mode, id } = next
  const locked = mode === 'mini' && !!next.locked
  const top = mode === 'mini' && !!next.top
  const folded = mode === 'mini' && !id && !!next.folded
  const changed = id !== layout.id
  if (changed || mode !== layout.mode || folded) restorePopover(windows.get(main.webContents), true)
  if (changed && id) {
    anchor = savedBounds(id) || anchor
    remember(id, anchor)
  }
  if (mode !== layout.mode || (changed && mode === 'mini')) {
    main.setBounds(anchoredBounds(mode))
  }
  if (main.isMovable() === locked) main.setMovable(!locked)
  if (main.isAlwaysOnTop() !== top) main.setAlwaysOnTop(top)
  if (folded) main.hide()
  else if (layout.folded || (changed && id && !main.isVisible())) show(main)
  layout = { mode, id, locked, top, folded }
  return true
}

function finishMove(record, bounds, original) {
  const isMain = record.role === 'main'
  const id = isMain ? layout.id : record.id
  const side = id && sideAt(bounds, areaFor(bounds), 8)
  const wasTop = record.payload?.note?.hidden === 'top'
  if (side) {
    if (side === 'top') remember('@top:' + id, bounds)
    if (wasTop && side === 'top') {
      record.win.setBounds({ ...bounds, y: areaFor(bounds).y })
      record.topDock = { suppressed: true }
      syncTopEdges()
      return
    }
    // Restore to the position before the drag, not to the screen edge.
    record.win.setBounds(savedBounds(id) || original)
    emit(main, { type: 'patch-note', id, patch: { hidden: side } })
  } else if (isMain) saveMini(bounds)
  else {
    remember(id, bounds)
    if (wasTop) {
      record.topDock = null
      setTopEdge(record, null)
      record.win.setAlwaysOnTop(!!record.payload.note.top)
      syncTopEdges()
      emit(main, { type: 'patch-note', id, patch: { hidden: null, archived: false } })
    }
  }
}

function attachWindowDrag(win) {
  const record = windows.get(win.webContents)
  let start
  win.on('will-move', event => {
    if (win === main ? layout.locked : record.payload.note.locked) event.preventDefault()
    else {
      restorePopover(record, true)
      start ??= win.getBounds()
    }
  })
  win.on('moved', () => {
    if (!start) return
    const initial = start
    start = null
    const bounds = win.getBounds()
    if (win === main && layout.mode !== 'mini') {
      anchor = fit({ ...anchor, x: bounds.x + bounds.width - anchor.width, y: bounds.y }, areaFor(bounds))
    } else finishMove(record, bounds, initial)
  })
}

// Transparent frameless windows have no reliable resize border on Windows.
// Pointer capture in the renderer supplies screen coordinates throughout a drag.
function gesture(record, input) {
  const { win, role } = record
  const mini = role === 'main' && layout.mode === 'mini' && !!layout.id && !layout.locked
  if (!mini && !(role === 'note' && !record.payload.note.locked)) {
    record.drag = null
    return
  }
  if (!Number.isFinite(input?.x) || !Number.isFinite(input?.y)) return
  if (input.action === 'move' || input.action === 'resize') {
    restorePopover(record, true)
    record.drag = { ...input, start: win.getBounds(), id: mini ? layout.id : record.id }
    return
  }
  const drag = record.drag
  if (!drag || drag.id !== (mini ? layout.id : record.id)) return
  const { start } = drag
  if (input.action === 'cancel') {
    win.setBounds(start)
    record.drag = null
    return
  }
  const dx = Math.round(input.x - drag.x), dy = Math.round(input.y - drag.y)
  const resizing = drag.action === 'resize'
  const rect = resizing
    ? { ...start, width: start.width + dx, height: start.height + dy }
    : { ...start, x: start.x + dx, y: start.y + dy }
  const area = resizing ? areaFor(start) : screen.getDisplayNearestPoint({ x: Math.round(input.x), y: Math.round(input.y) }).workArea
  const bounds = fit(rect, area, miniMin.width, miniMin.height)
  win.setBounds(bounds)
  if (input.action !== 'end') return
  record.drag = null
  if (!resizing) {
    if (dx || dy) finishMove(record, bounds, start)
  } else if (mini) saveMini(bounds)
  else if (record.payload.note.hidden === 'top') {
    remember('@top:' + record.id, bounds)
    remember(record.id, { ...(savedBounds(record.id) || bounds), width: bounds.width, height: bounds.height })
    syncTopEdges()
  } else remember(record.id, bounds)
}

function createNote(note, restoring) {
  const id = note.id
  const saved = savedBounds(id)
  const occupied = [anchor, ...Array.from(notes.values(), w => w.getBounds())]
  let rect = placeNote(saved ? areaFor(saved) : pointerArea(), occupied, saved || noteSize, saved)
  if (note.hidden === 'top') {
    rect = positions['@top:' + id] || saved || rect
    const area = areaFor(rect)
    rect = fit({ ...rect, y: area.y }, area, miniMin.width, miniMin.height)
  }
  const win = spawn('note', id, payloadFor({ note }), {
    ...rect, alwaysOnTop: !!note.top, movable: !note.locked
  }, !restoring)
  win.setBounds(rect)
  notes.set(id, win)
  if (note.hidden === 'top') {
    windows.get(win.webContents).topDock = { suppressed: true }
    remember('@top:' + id, rect)
  } else if (rect !== saved) remember(id, rect)
  attachWindowDrag(win)
  win.on('close', event => {
    if (quitting) return
    event.preventDefault()
    restorePopover(windows.get(win.webContents), true)
    win.hide()
    emit(main, { type: 'patch-note', id, patch: { desktop: false, archived: true,
      ...(windows.get(win.webContents).payload.note.hidden === 'top' ? { hidden: null } : {}) } })
  })
}

// Keep the full note bounds for dragging and restoration, but leave the desktop
// beneath a folded note usable. On macOS hover detection runs outside the window.
function setTopEdge(record, edge) {
  if (isDeepStrictEqual(record.edge, edge)) return
  const { win } = record
  record.edge = edge
  if (edge && win.isFocused()) win.blur()
  win.setFocusable(!edge)
  if (process.platform === 'win32') {
    win.setShape(edge ? [{ x: edge.left, y: 0, width: edge.width, height: edgeHeight + 4 }] : [])
  } else win.setIgnoreMouseEvents(!!edge)
  if (record.topDock) win.setAlwaysOnTop(true)
  emit(win, { type: 'top-edge', edge })
}

function syncTopEdges() {
  const groups = new Map()
  for (const win of notes.values()) {
    const record = windows.get(win.webContents)
    if (!record.topDock) continue
    const rect = record.popoverBounds || win.getBounds()
    const display = screen.getDisplayMatching(rect).id
    if (!groups.has(display)) groups.set(display, [])
    groups.get(display).push({ id: record.id, x: rect.x, width: rect.width })
  }
  for (const group of groups.values()) {
    for (const [id, edge] of topEdges(group)) {
      const record = windows.get(notes.get(id).webContents)
      record.topDock.slot = edge
      if (!record.topDock.expanded) setTopEdge(record, edge)
    }
  }
}

function foldTopNote(record) {
  record.topDock.expanded = false
  restorePopover(record, true)
  setTopEdge(record, record.topDock.slot)
}

function pollTopNotes() {
  const point = screen.getCursorScreenPoint()
  for (const win of notes.values()) {
    const record = windows.get(win.webContents)
    const dock = record.topDock
    if (!dock || record.drag || win.webContents.isLoading()) continue
    const rect = win.getBounds()
    const display = screen.getDisplayMatching(rect)
    // On macOS the first pixels of the display belong to the menu bar.
    const hit = topDockHit(point, rect, mac ? display.workArea : display.bounds, record.edge)
    if (dock.suppressed) {
      if (!hit) dock.suppressed = false
      continue
    }
    if (hit) {
      dock.leftAt = null
      if (!dock.expanded) {
        // The previous sheet can still cover the cursor when sliding to the next edge.
        for (const other of notes.values()) {
          const previous = windows.get(other.webContents)
          if (previous.topDock?.expanded && !previous.drag) foldTopNote(previous)
        }
        dock.expanded = true
        setTopEdge(record, null)
        show(win, false)
      }
    } else if (dock.expanded) {
      dock.leftAt ??= Date.now()
      if (Date.now() - dock.leftAt >= 300) foldTopNote(record)
    }
  }
}

// Windows can give a narrow transparent window a 64px native frame. At a
// monitor boundary that frame can switch to the neighbouring display's DPI.
// Keep the frame on this display and clip both painting and hit testing.
function bookmarkFrame(rect, side) {
  if (process.platform !== 'win32' || rect.width >= 64) return rect
  return { ...rect, width: 64, x: side === 'right' ? rect.x + rect.width - 64 : rect.x }
}

function resizeBookmarks(record, expanded) {
  record.expanded = expanded
  const rect = bookmarkRect(record.id, record.area, record.payload.notes.length, expanded, record.y)
  const frame = bookmarkFrame(rect, record.id)
  record.win.setBounds(frame)
  if (process.platform === 'win32') {
    record.win.setShape(frame.width === rect.width ? [] : [
      { x: rect.x - frame.x, y: 0, width: rect.width, height: rect.height }
    ])
  }
}

function moveBookmarks(record, input) {
  if (!Number.isFinite(input?.x) || !Number.isFinite(input?.y)) return
  if (input.action === 'start') {
    record.drag = { y: input.y, bounds: record.win.getBounds(), previousY: record.y }
    return
  }
  const drag = record.drag
  if (!drag) return
  if (input.action === 'cancel') {
    record.y = drag.previousY
    record.drag = null
    resizeBookmarks(record, record.expanded)
    return
  }
  if (!['change', 'end'].includes(input.action)) return
  record.y = bookmarkRect(record.id, record.area, record.payload.notes.length,
    record.expanded, drag.bounds.y + input.y - drag.y).y
  resizeBookmarks(record, record.expanded)
  if (input.action === 'end') {
    record.drag = null
    remember('@bookmarks:' + record.id, record.win.getBounds())
  }
}

function syncBookmarks(side) {
  const list = hidden(side)
  const win = bookmarks.get(side)
  if (!list.length) {
    win?.destroy()
    return
  }
  // Use the same paper and typeface without sending the full note or image.
  const payload = { notes: list.map(({ id, style, font, title, text }) => ({
    id, style, font: font || state.settings.font,
    title: title.trim().slice(0, 80), text: text.trim().slice(0, 80)
  })) }
  if (!win) {
    const saved = positions['@bookmarks:' + side]
    const area = saved ? areaFor(saved) : positions[list[0].id] ? areaFor(positions[list[0].id]) : areaFor(anchor)
    const bar = spawn('bookmarks', side, payload, {
      ...bookmarkFrame(bookmarkRect(side, area, list.length, false, saved?.y), side),
      movable: false, alwaysOnTop: true, focusable: false
    })
    const record = windows.get(bar.webContents)
    record.area = area
    record.y = saved?.y
    bookmarks.set(side, bar)
    resizeBookmarks(record, false)
    return
  }
  const record = windows.get(win.webContents)
  if (isDeepStrictEqual(record.payload, payload)) return
  const changed = record.payload.notes.length !== list.length
  update(win, payload)
  if (changed) resizeBookmarks(record, record.expanded)
}

function reconcile(restoring = false) {
  const active = new Set()
  let topChanged = false
  for (const note of state?.notes || []) {
    if ((!note.desktop && note.hidden !== 'top') || note.archived || note.deleted ||
        (note.hidden && note.hidden !== 'top') || !note.id || note.sample === true) continue
    active.add(note.id)
    const win = notes.get(note.id)
    if (!win) {
      createNote(note, restoring)
      if (note.hidden === 'top') topChanged = true
      continue
    }
    const payload = payloadFor({ note })
    const record = windows.get(win.webContents)
    const old = record.payload
    if (!record.topDock && old.note.top !== note.top) win.setAlwaysOnTop(!!note.top)
    if (old.note.locked !== note.locked) win.setMovable(!note.locked)
    if (old.note.hidden !== note.hidden) {
      topChanged = true
      restorePopover(record, true)
      if (note.hidden === 'top') {
        const rect = positions['@top:' + note.id] || win.getBounds()
        const bounds = fit({ ...rect, y: areaFor(rect).y }, areaFor(rect), miniMin.width, miniMin.height)
        win.setBounds(bounds)
        remember('@top:' + note.id, bounds)
        record.topDock = { suppressed: true }
        show(win, false)
      } else {
        record.topDock = null
        setTopEdge(record, null)
        win.setAlwaysOnTop(!!note.top)
        win.setBounds(savedBounds(note.id) || win.getBounds())
        show(win)
      }
    }
    if (!isDeepStrictEqual(old, payload)) update(win, payload)
  }
  for (const [id, win] of notes) {
    if (!active.has(id)) {
      if (windows.get(win.webContents).topDock) topChanged = true
      win.destroy()
    }
  }
  if (topChanged) syncTopEdges()
  for (const side of ['left', 'right']) syncBookmarks(side)
}

function showReminder(due) {
  if (!Array.isArray(due)) return false
  if (!due.length) {
    reminder?.destroy()
    return true
  }
  const area = pointerArea()
  const payload = { due, settings: state?.settings }
  if (reminder) update(reminder, payload)
  else reminder = spawn('reminder', '', payload, {
    width: 384, height: 320, x: area.x + area.width - 384, y: area.y + area.height - 320,
    alwaysOnTop: true, focusable: false, movable: false
  })
  return true
}

function setupUpdates() {
  const installed = app.isPackaged && !isolated
  const windowsFeed = installed && process.platform === 'win32' &&
    fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
  const current = app.getVersion()
  function notify(data) {
    if (main.isDestroyed()) return
    emit(main, { type: 'update-status', data })
    if (!data.visible && layout.folded) main.hide()
    if (data.phase === 'available' && data.visible && (!main.isVisible() || main.isMinimized())) {
      if (mac) show(main, false)
      else if (windowsFeed) tray?.displayBalloon({
        title: 'StickyNote 有新版本',
        content: '点击查看 v' + data.version + '，可选择立即更新或稍后再说。'
      })
    }
  }
  if (mac && installed) {
    const { createMacUpdates } = require('./macUpdates.cjs')
    updates = createMacUpdates({ current, notify })
  } else {
    updates = createUpdates({
      current, notify,
      updater: windowsFeed ? require('electron-updater').autoUpdater : null,
      // A floating editor may still be waiting for its last change to reach
      // the main renderer's snapshot when the download finishes.
      prepareInstall: () => !!state && !rejectedSave && !pendingEdits.size && flushStudio() && writeGeometry()
    })
  }
  if (windowsFeed || (mac && installed)) {
    main.once('ready-to-show', () => {
      setTimeout(() => updates.check(), 10000).unref()
      setInterval(() => updates.check(), 12 * 60 * 60 * 1000).unref()
    })
  }
}

function newNote() {
  emit(main, { type: 'new-note', desktop: true })
}

function openPanel(panel) {
  show(main)
  emit(main, { type: 'navigate', panel })
}

function checkUpdates() {
  show(main)
  updates.command('check')
}

function setupMacMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: name, submenu: [
      { role: 'about' },
      { label: '检查更新', click: checkUpdates },
      { label: '设置…', accelerator: 'Command+,', click: () => openPanel('settings') },
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit' }
    ] },
    { label: '便签', submenu: [
      { label: '新建桌面便签', accelerator: 'Command+N', click: newNote },
      { label: '全部便签', accelerator: 'Command+F', click: () => openPanel('search') },
      { label: '侧边收纳', click: () => openPanel('side') },
      { label: '回收站', click: () => openPanel('trash') },
      { type: 'separator' },
      { role: 'close' }
    ] },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ]))
}

function setupTray() {
  const shortcut = mac ? 'Command+Option+N' : 'CommandOrControl+Alt+N'
  const registered = globalShortcut.register(shortcut, newNote)
  const hint = mac ? '    ⌥⌘N' : '    Ctrl+Alt+N'
  if (mac) {
    const image = nativeImage.createFromPath(path.join(dist, 'trayTemplate.png'))
    if (image.isEmpty()) throw Error('无法载入菜单栏图标')
    image.setTemplateImage(true)
    tray = new Tray(image)
  } else tray = new Tray(icon)
  tray.setToolTip(name)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开主窗口', click: openMain },
    { label: '新建桌面便签' + (registered ? hint : ''), click: newNote },
    { label: '全部便签', click: () => openPanel('search') },
    { label: '侧边收纳', click: () => openPanel('side') },
    { label: '回收站', click: () => openPanel('trash') },
    { type: 'separator' },
    { label: '检查更新', click: checkUpdates },
    { label: '退出', click: () => app.quit() }
  ]))
  if (!mac) {
    tray.on('double-click', openMain)
    tray.on('balloon-click', () => show(main))
  }
}

async function choose(win, label, extensions) {
  const result = await dialog.showOpenDialog(win, {
    properties: ['openFile'], filters: [{ name: label, extensions }]
  })
  return result.canceled ? null : result.filePaths[0]
}

function ipc(method, handler, mainOnly = false) {
  ipcMain.handle('sticky:' + method, (event, value) => {
    const record = windows.get(event.sender)
    if (!record || (mainOnly && record.role !== 'main') ||
        event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url.split('#')[0] !== entry.href) throw Error('拒绝未授权的窗口请求')
    return handler(record, value)
  })
}

function setupIPC() {
  ipc('gesture', gesture)
  ipc('popover', popover)
  ipc('bookmark', (record, action) => {
    if (record.role !== 'bookmarks') return false
    if (action?.move) moveBookmarks(record, action.move)
    if (typeof action?.expand === 'boolean' && !record.drag) resizeBookmarks(record, action.expand)
    if (action?.open && hidden(record.id).some(n => n.id === action.open)) {
      emit(main, { type: 'restore-note', id: action.open })
    }
    return true
  })
  ipc('load', record => record.role === 'main' ? state :
    record.edge ? { ...record.payload, edge: record.edge } : record.payload)
  ipc('save', (_, next) => acceptState(next), true)
  ipc('update', (_, action) => updates.command(action), true)
  ipc('layout', (_, next) => setLayout(next), true)
  ipc('window', ({ win, role }, command) => {
    if (role === 'main' && command?.focusNote) {
      show(notes.get(command.focusNote))
      return
    }
    switch (command) {
      case 'show': openMain(); break
      case 'close': win.close(); break
      case 'minimize': if (role === 'main') win.minimize(); break
      case 'quit': if (role === 'main') app.quit(); break
    }
  })
  ipc('send', (record, action) => {
    if (!action || typeof action.type !== 'string' || ['sync', 'update-status'].includes(action.type)) return
    if (action.type === 'focus-item' || action.type === 'navigate') show(main)
    if (action.type === 'patch-note' && record.role === 'note' && action.id !== record.id) return
    if (action.type === 'patch-note' && action.source && Number.isInteger(action.seq)) {
      pendingEdits.set(action.source, { id: action.id, seq: action.seq })
    }
    emit(main, action)
  })
  ipc('remind', (_, due) => showReminder(due), true)
  ipc('openExternal', (_, href) => {
    if (typeof href !== 'string') return
    const target = new URL(href)
    if (target.protocol === 'https:' || target.protocol === 'http:') return shell.openExternal(target.href)
  })
  ipc('pickImage', async ({ win }) => {
    const file = await choose(win, '图片', imageExtensions)
    return file ? imageURI(file) : null
  })
  ipc('openMarkdown', async ({ win }) => {
    const file = await choose(win, 'Markdown', ['md', 'markdown'])
    return file ? openMarkdown(file) : null
  }, true)
  ipc('importLegacy', async ({ win }) => {
    let file = path.join(isolated ? root : app.getPath('appData'), 'StickyNotes', 'data.json')
    if (!fs.existsSync(file)) {
      if (headless) return null
      file = await choose(win, '旧版便签数据', ['json'])
    }
    if (!file) return null
    return JSON.parse(readBounded(file, 32 * 1024 * 1024).toString('utf8').replace(/^\uFEFF/, ''))
  }, true)
}

function setupSession() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  ses.on('will-download', event => event.preventDefault())
  const assets = pathToFileURL(dist + path.sep).href
  ses.webRequest.onBeforeRequest(({ url }, callback) => {
    const request = new URL(url)
    const local = dev
      ? request.host === entry.host && ['http:', 'ws:'].includes(request.protocol)
      : request.protocol === 'file:' && request.href.startsWith(assets)
    callback({ cancel: !local && !['blob:', 'data:', 'devtools:'].includes(request.protocol) })
  })
}

function fitWindows() {
  for (const win of bookmarks.values()) {
    const record = windows.get(win.webContents)
    record.area = areaFor(win.getBounds())
    resizeBookmarks(record, record.expanded)
  }
  for (const win of [main, ...notes.values(), reminder]) {
    if (!win || win.isDestroyed()) continue
    restorePopover(windows.get(win.webContents), true)
    const bounds = win.getBounds()
    const area = areaFor(bounds)
    win.setBounds(fit(bounds, area))
    const record = windows.get(win.webContents)
    if (record.topDock) {
      const rect = fit({ ...bounds, y: area.y }, area, miniMin.width, miniMin.height)
      win.setBounds(rect)
      remember('@top:' + record.id, rect)
    }
  }
  syncTopEdges()
}

function start() {
  if (!mac) Menu.setApplicationMenu(null)
  setupSession()
  setupIPC()
  state = store.read()
  positions = Object.create(null)
  try {
    Object.assign(positions, geometry.read())
  } catch (error) {
    console.error('读取窗口位置失败', error)
  }
  anchor = initialMini()
  main = spawn('main', '', null, anchor, true)
  main.setBounds(anchor)
  setupUpdates()
  if (mac) setupMacMenu()
  attachWindowDrag(main)
  main.on('close', event => {
    if (!quitting && (tray || mac || headless)) {
      event.preventDefault()
      restorePopover(windows.get(main.webContents), true)
      main.hide()
    } else if (!quitting) {
      event.preventDefault()
      setImmediate(() => app.quit())
    }
  })
  main.once('ready-to-show', () => {
    reconcile(true)
    // Ignore the initial launch activation. Later Dock clicks must also work
    // when the only visible windows are non-focusable edge bookmarks.
    if (mac && !headless) app.on('activate', openMain)
  })
  if (!isolated) {
    try { setupTray() } catch (error) { console.error('托盘不可用', error) }
  }
  screen.on('display-removed', fitWindows)
  screen.on('display-metrics-changed', fitWindows)
  const topTimer = setInterval(pollTopNotes, 80)
  app.once('will-quit', () => clearInterval(topTimer))
}

if (!headless && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', openMain)
  app.on('before-quit', event => {
    if (!flushStudio()) {
      event.preventDefault()
      show(main)
      return
    }
    quitting = true
    if (geometryTimer) writeGeometry()
  })
  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    tray?.destroy()
  })
  app.whenReady().then(start).catch(error => {
    console.error(error)
    if (!headless) dialog.showErrorBox(name, '启动失败，已保留原始数据。\n' + error.message)
    app.quit()
  })
}
