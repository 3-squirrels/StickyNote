const { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, screen, session, shell, Tray } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { isDeepStrictEqual } = require('node:util')
const { jsonStore, validStudio, validGeometry, fit, sideAt, imageURI, openMarkdown, readBounded, imageExtensions } = require('./support.cjs')
const { createUpdates } = require('./updates.cjs')

const name = 'StickyNote Studio'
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
let main, edge, reminder, state, positions, tray, updates
let quitting = false
let allowAutoOpen = true
let geometryTimer
let saveTimer
let dirty = false
let failed = false
let rejectedSave = false
const layouts = {
  mini: { width: 328, height: 324 },
  panel: { width: 434, height: 552 },
  wall: { width: 1120, height: 720 }
}
const miniKey = '@main:mini'
const noteSize = { width: 320, height: 304 }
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
    title: name, icon, show: false, frame: false, autoHideMenuBar: true,
    backgroundColor: '#00000000',
    transparent: true, hasShadow: false, skipTaskbar: !isMain,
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
    if (edge === win) edge = null
    if (reminder === win) reminder = null
  })
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-navigate', event => event.preventDefault())
  wc.on('will-redirect', event => event.preventDefault())
  wc.on('will-attach-webview', event => event.preventDefault())
  win.once('ready-to-show', () => show(win, focus))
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

function initialMini() {
  const saved = positions[miniKey]
  const area = saved ? areaFor(saved) : screen.getPrimaryDisplay().workArea
  const { width, height } = layouts.mini
  return fit({
    width, height,
    x: saved?.x ?? area.x + area.width - width - 28,
    y: saved?.y ?? area.y + 28
  }, area)
}

// Keep the original top-right reference point when an expanded window is
// clamped by the display edges. Compacting it should not drift across the desk.
function anchoredBounds(mode) {
  const { width, height } = layouts[mode]
  return fit({ x: anchor.x + anchor.width - width, y: anchor.y, width, height }, areaFor(anchor))
}

function setLayout(next) {
  if (!next || !Object.hasOwn(layouts, next.mode)) return false
  const { mode, id } = next
  const wall = mode === 'wall'
  const locked = mode === 'mini' && !!next.locked
  const top = mode === 'mini' && !!next.top
  if (mode !== layout.mode) {
    if (main.isMaximized()) main.unmaximize()
    const bounds = anchoredBounds(mode)
    main.setResizable(wall)
    main.setMaximizable(wall)
    main.setBounds(bounds)
    main.webContents.send('sticky:resize-handle', wall && !main.isResizable())
  }
  if (main.isMovable() === locked) main.setMovable(!locked)
  if (main.isAlwaysOnTop() !== top) main.setAlwaysOnTop(top)
  layout = { mode, id, locked, top }
  return true
}

function attachMainDrag() {
  let dragging = false
  main.on('will-move', event => {
    if (layout.locked) event.preventDefault()
    else dragging = true
  })
  main.on('moved', () => {
    if (!dragging || main.isMaximized()) return
    dragging = false
    const bounds = main.getBounds()
    const side = layout.mode === 'mini' && layout.id && sideAt(bounds, areaFor(bounds), 6)
    if (side) {
      allowAutoOpen = false
      main.setBounds(anchoredBounds('mini'))
      emit(main, { type: 'patch-note', id: layout.id, patch: { hidden: side } })
      return
    }
    anchor = bounds
    if (layout.mode === 'mini') remember(miniKey, bounds)
  })
}

function createNote(note, restoring) {
  const id = note.id
  const saved = positions[id]
  const area = saved ? areaFor(saved) : pointerArea()
  const offset = (notes.size % 7) * 28
  const rect = fit(saved || {
    x: area.x + area.width - noteSize.width - 64 - offset,
    y: area.y + 60 + offset,
    ...noteSize
  }, area)
  const win = spawn('note', id, payloadFor({ note }), {
    ...rect, minWidth: 260, minHeight: 200, alwaysOnTop: !!note.top,
    movable: !note.locked, resizable: !note.locked
  }, !restoring)
  win.setBounds(rect)
  const record = windows.get(win.webContents)
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('sticky:resize-handle', !record.payload.note.locked && !win.isResizable())
  })
  notes.set(id, win)
  if (!saved) remember(id, rect)
  let dragging = false
  win.on('will-move', event => {
    if (record.payload.note.locked) event.preventDefault()
    else dragging = true
  })
  win.on('moved', () => {
    const bounds = win.getBounds()
    const side = dragging && !record.payload.note.locked && sideAt(bounds, areaFor(bounds), 6)
    dragging = false
    if (side) {
      // Keep the previous bounds for “放回桌面”.
      win.hide()
      allowAutoOpen = false
      emit(main, { type: 'patch-note', id, patch: { hidden: side } })
    } else remember(id, bounds)
  })
  win.on('resized', () => remember(id, win.getBounds()))
  win.on('close', event => {
    if (quitting) return
    event.preventDefault()
    win.hide()
    emit(main, { type: 'patch-note', id, patch: { desktop: false } })
  })
}

function reconcile(restoring = false) {
  const active = new Set()
  for (const note of state?.notes || []) {
    if (!note.desktop || note.deleted || note.hidden || !note.id) continue
    active.add(note.id)
    const win = notes.get(note.id)
    if (!win) {
      createNote(note, restoring)
      continue
    }
    const payload = payloadFor({ note })
    const old = windows.get(win.webContents).payload
    if (old.note.top !== note.top) win.setAlwaysOnTop(!!note.top)
    if (old.note.locked !== note.locked) {
      win.setMovable(!note.locked)
      win.setResizable(!note.locked)
      win.webContents.send('sticky:resize-handle', !note.locked && !win.isResizable())
    }
    if (!isDeepStrictEqual(old, payload)) update(win, payload)
  }
  for (const [id, win] of notes) {
    if (!active.has(id)) win.destroy()
  }
  if (edge) {
    const list = hidden(windows.get(edge.webContents).id)
    if (list.length) update(edge, payloadFor({ notes: list }))
    else edge.destroy()
  }
}

let hoverKey = ''
let hoverSince = 0
let lastInside = 0
function showEdge(side, area = pointerArea(), fromTray = false) {
  const list = hidden(side)
  if (!list.length) {
    if (fromTray) {
      show(main)
      emit(main, { type: 'edge', side })
    }
    return
  }
  edge?.destroy()
  lastInside = Date.now()
  edge = spawn('edge', side, payloadFor({ notes: list }), {
    width: 340, height: area.height,
    x: area.x + (side === 'right' ? area.width - 340 : 0), y: area.y,
    alwaysOnTop: true, movable: false
  }, fromTray)
}

function checkEdges() {
  const point = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(point)
  const side = sideAt({ x: point.x, width: 1 }, display.bounds, 2)
  const now = Date.now()
  if (!side) allowAutoOpen = true
  if (edge) {
    const record = windows.get(edge.webContents)
    const { x, y, width, height } = edge.getBounds()
    if (record.picking || (point.x >= x && point.x < x + width && point.y >= y && point.y < y + height)) {
      lastInside = now
    } else if (now - lastInside > 550 && !record.holding && !(edge.isFocused() && record.editing)) {
      edge.destroy()
    }
    return
  }
  if (!side || !allowAutoOpen || !hidden(side).length) {
    hoverKey = ''
    return
  }
  const key = display.id + ':' + side
  if (key !== hoverKey) {
    hoverKey = key
    hoverSince = now
  } else if (now - hoverSince >= 300) {
    allowAutoOpen = false
    showEdge(side, display.workArea)
  }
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
  const installed = app.isPackaged && !isolated && process.platform === 'win32' &&
    fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
  updates = createUpdates({
    current: app.getVersion(),
    updater: installed ? require('electron-updater').autoUpdater : null,
    // A floating editor may still be waiting for its last change to reach
    // the main renderer's snapshot when the download finishes.
    prepareInstall: () => !!state && !rejectedSave && !pendingEdits.size && flushStudio() && writeGeometry(),
    notify(data) {
      emit(main, { type: 'update-status', data })
      if (data.phase === 'available' && data.visible && tray && (!main.isVisible() || main.isMinimized())) {
        tray.displayBalloon({
          title: 'StickyNote 有新版本',
          content: '点击查看 v' + data.version + '，可选择立即更新或稍后再说。'
        })
      }
    }
  })
  if (installed) {
    main.once('ready-to-show', () => {
      setTimeout(() => updates.check(), 10000).unref()
      setInterval(() => updates.check(), 12 * 60 * 60 * 1000).unref()
    })
  }
}

function setupTray() {
  const newNote = () => emit(main, { type: 'new-note', desktop: true })
  tray = new Tray(icon)
  tray.setToolTip(name)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开主窗口', click: () => show(main) },
    { label: '新建桌面便签    Ctrl+Alt+N', click: newNote },
    ...['left', 'right'].map(side => ({
      label: side === 'left' ? '打开左侧边栏' : '打开右侧边栏',
      click: () => showEdge(side, pointerArea(), true)
    })),
    { type: 'separator' },
    { label: '检查更新', click: () => { show(main); updates.command('check') } },
    { label: '退出', click: () => app.quit() }
  ]))
  tray.on('double-click', () => show(main))
  tray.on('balloon-click', () => show(main))
  globalShortcut.register('CommandOrControl+Alt+N', newNote)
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
  ipcMain.on('sticky:resize', (event, size) => {
    const record = windows.get(event.sender)
    if (!record || event.senderFrame !== event.sender.mainFrame || record.win.isMaximized()) return
    const wall = record.role === 'main' && layout.mode === 'wall'
    if (!wall && !(record.role === 'note' && !record.payload.note.locked)) return
    if (!Number.isFinite(size?.width) || !Number.isFinite(size?.height)) return
    const bounds = record.win.getBounds()
    const rect = fit({ ...bounds, width: size.width, height: size.height }, areaFor(bounds),
      wall ? 860 : 260, wall ? 560 : 200)
    record.win.setBounds(rect)
    if (wall) anchor = rect
    else remember(record.id, rect)
  })
  ipcMain.on('sticky:editing', (event, editing) => {
    const record = windows.get(event.sender)
    if (record?.role === 'edge' && event.senderFrame === event.sender.mainFrame) {
      record.editing = !!editing
    }
  })
  ipc('load', record => record.role === 'main' ? state : record.payload)
  ipc('save', (_, next) => acceptState(next), true)
  ipc('update', (_, action) => updates.command(action), true)
  ipc('layout', (_, next) => setLayout(next), true)
  ipc('window', ({ win, role }, command) => {
    switch (command) {
      case 'show': show(main); break
      case 'close': win.close(); break
      case 'minimize': if (role === 'main') win.minimize(); break
      case 'maximize':
        if (role === 'main' && layout.mode === 'wall') win.isMaximized() ? win.unmaximize() : win.maximize()
        break
      case 'quit': if (role === 'main') app.quit(); break
    }
  })
  ipc('send', (record, action) => {
    if (!action || typeof action.type !== 'string' || ['sync', 'update-status'].includes(action.type)) return
    if (action.type === 'hold-edge' && record.role === 'edge') {
      record.holding = !!action.hold
      lastInside = Date.now()
      return
    }
    if (action.type === 'place-note' && record.role === 'edge') {
      const note = hidden(record.id).find(n => n.id === action.id)
      if (!note || note.locked) return
      const cursor = screen.getCursorScreenPoint()
      const {width, height} = positions[note.id] || noteSize
      remember(note.id, fit({x: cursor.x-width/2, y: cursor.y-height/2, width, height}, pointerArea()))
      emit(main, { type:'patch-note', id:note.id, patch:{desktop:true, hidden:null} })
      return
    }
    if (action.type === 'focus-task') show(main)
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
  ipc('pickImage', async record => {
    record.picking = true
    try {
      const file = await choose(record.win, '图片', imageExtensions)
      return file ? imageURI(file) : null
    } finally {
      record.picking = false
      if (record.win === edge) lastInside = Date.now()
    }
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
  edge?.destroy()
  for (const win of [main, ...notes.values(), reminder]) {
    if (!win || win.isDestroyed() || win.isMaximized()) continue
    const bounds = win.getBounds()
    const area = areaFor(bounds)
    win.setBounds(fit(bounds, area))
  }
}

function start() {
  Menu.setApplicationMenu(null)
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
  attachMainDrag()
  main.on('close', event => {
    if (!quitting && (tray || headless)) {
      event.preventDefault()
      main.hide()
    } else if (!quitting) {
      event.preventDefault()
      setImmediate(() => app.quit())
    }
  })
  main.once('ready-to-show', () => reconcile(true))
  if (!isolated) {
    try { setupTray() } catch (error) { console.error('托盘不可用', error) }
  }
  if (!headless) setInterval(checkEdges, 120).unref()
  screen.on('display-removed', fitWindows)
  screen.on('display-metrics-changed', fitWindows)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => show(main))
  app.on('activate', () => show(main))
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
