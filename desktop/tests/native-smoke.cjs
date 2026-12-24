// Run with node tests/native-smoke.cjs on Windows or macOS with Electron installed.
// This fixture does not load the real UI, register shortcuts or touch the user's notes.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

function isolatedRun() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'StickyNote 测试-'))
  try {
    const fixture = path.join(temp, 'fixture.cjs')
    fs.copyFileSync(__filename, fixture)
    fs.cpSync(path.resolve(__dirname, '../electron'), path.join(temp, 'electron'), { recursive: true })
    fs.mkdirSync(path.join(temp, 'dist'))
    fs.writeFileSync(path.join(temp, 'dist', 'index.html'), '<!doctype html><div>Test</div>')
    const profile = path.join(temp, 'profile')
    const env = { ...process.env, STICKY_USER_DATA: profile, STICKY_TEST: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.VITE_DEV_SERVER_URL
    const run = spawnSync(require('electron'), [fixture], {
      env, cwd: temp, windowsHide: true, encoding: 'utf8', timeout: 30000
    })
    if (run.error) throw run.error
    assert.equal(run.status, 0, run.stderr)
    const saved = JSON.parse(fs.readFileSync(path.join(profile, 'studio.json'), 'utf8'))
    assert.equal(saved.notes[0].desktop, false)
    assert.equal(saved.notes[0].text, '退出时保存')
    assert.equal(Object.hasOwn(saved, 'acks'), false)
    console.log('Electron 小窗、收起与恢复、侧边书签、提醒跳转及持久化测试通过')
  } finally {
    try { fs.rmSync(temp, { force: true, recursive: true, maxRetries: 5 }) }
    catch (error) { console.warn('临时目录暂被占用', error.path) }
  }
}

async function waitFor(fn) {
  for (let i = 0; i < 120; i++) {
    const value = await fn()
    if (value) return value
    await new Promise(resolve => setTimeout(resolve, 60))
  }
  throw Error('等待超时 ' + fn)
}

async function exercise(BrowserWindow) {
  const all = () => BrowserWindow.getAllWindows()
  const js = (win, expression) => win.webContents.executeJavaScript(expression)
  const seen = new Set()
  async function nextWindow(role) {
    const win = await waitFor(() => all().find(w => !seen.has(w)))
    seen.add(win)
    await waitFor(() => !win.webContents.isLoading())
    assert.equal(win.isVisible(), false)
    assert.equal(await js(win, 'stickyHost.role'), role)
    return win
  }
  const main = await nextWindow('main')
  assert.equal(await js(main, 'stickyHost.platform'), process.platform)
  if (process.platform === 'darwin') {
    const menu = require('electron').Menu.getApplicationMenu()
    const roles = menu.items.flatMap(item => item.submenu.items.map(entry => entry.role?.toLowerCase()))
    for (const role of ['copy', 'paste', 'selectall', 'undo', 'quit']) assert.ok(roles.includes(role), role)
  }
  assert.equal(await js(main, 'stickyHost.load()'), null)
  assert.equal(await js(main, 'stickyHost.importLegacy()'), null)
  assert.equal(await js(main, 'stickyHost.update("status").then(s=>s.phase)'), 'unsupported')
  await js(main, 'stickyHost.update("check")')
  assert.equal(await js(main, 'stickyHost.update("status").then(s=>s.visible)'), true)
  await js(main, 'stickyHost.update("dismiss")')
  await js(main, 'window.actions = []; stickyHost.subscribe(e=>actions.push(e)); true')
  const action = async () => {
    await waitFor(() => js(main, 'actions.length'))
    return js(main, 'actions.shift()')
  }
  const { screen } = require('electron')
  const primary = screen.getPrimaryDisplay()
  const area = primary.workArea
  // Keep the isolated app deterministic without touching the real pointer.
  let pointerArea = area
  let pointerOverride
  screen.getCursorScreenPoint = () => pointerOverride || ({ x: pointerArea.x + 100, y: pointerArea.y + 100 })
  const layout = value => js(main, 'stickyHost.layout(' + JSON.stringify(value) + ')')
  const drag = async (win, kind, dx, dy) => {
    await js(win, 'stickyHost.gesture(' + JSON.stringify({ action: kind, x: 350, y: 300 }) + ')')
    await js(win, 'stickyHost.gesture(' + JSON.stringify({ action: 'end', x: 350 + dx, y: 300 + dy }) + ')')
  }
  const mini = main.getBounds()
  assert.deepEqual(mini, { x: area.x + area.width - 356, y: area.y + 28, width: 328, height: 324 })
  assert.equal(main.isResizable(), false)
  assert.equal(await layout({ mode: 'mini', id: 'mini-note', locked: true, top: true }), true)
  assert.equal(main.isMovable(), false)
  assert.equal(main.isAlwaysOnTop(), true)
  await drag(main, 'resize', 100, 50)
  await drag(main, 'move', -120, 24)
  assert.deepEqual(main.getBounds(), mini)
  assert.equal(await layout({ mode: 'panel' }), true)
  const panel = main.getBounds()
  // At 125% scaling a 434 DIP panel spans 542.5 physical pixels.
  assert.ok(Math.abs(panel.width - 434) <= 1)
  assert.equal(panel.height, 552)
  assert.equal(panel.x + panel.width, mini.x + mini.width)
  assert.equal(panel.y, mini.y)
  assert.equal(main.isResizable(), false)
  assert.equal(main.isMaximizable(), false)
  assert.equal(main.isMovable(), true)
  assert.equal(main.isAlwaysOnTop(), false)
  assert.equal(await layout({ mode: 'wall' }), false)
  assert.deepEqual(main.getBounds(), panel)
  assert.equal(await layout({ mode: 'mini', id: 'mini-note' }), true)
  assert.deepEqual(main.getBounds(), mini)
  main.setPosition(area.x, mini.y)
  main.emit('will-move', { preventDefault: () => assert.fail('未锁定时应允许拖动') })
  main.emit('moved')
  assert.deepEqual(await action(), { type: 'patch-note', id: 'mini-note', patch: { hidden: 'left' } })
  assert.deepEqual(main.getBounds(), mini)
  await drag(main, 'move', -80, 20)
  await drag(main, 'resize', 40, 20)
  const resized = { ...mini, x: mini.x - 80, y: mini.y + 20, width: 368, height: 344 }
  assert.deepEqual(main.getBounds(), resized)
  await layout({ mode: 'panel', id: 'mini-note' })
  await layout({ mode: 'mini', id: 'mini-note' })
  assert.deepEqual(main.getBounds(), resized)
  // The font panel extends the frame below the paper and shifts upward at
  // the screen bottom. Repeated measurement must not accumulate its height.
  const bottomMini = { ...resized, y: area.y + area.height - resized.height }
  main.setBounds(bottomMini)
  assert.deepEqual(await js(main, 'stickyHost.popover(170)'), { height: resized.height })
  const frame = main.getBounds()
  const height = Math.min(area.height, resized.height + 170)
  // Windows rounds a fractional physical pixel at the top of a bottom-aligned frame.
  const fractional = process.platform === 'win32' && !Number.isInteger(height * primary.scaleFactor)
  assert.ok(frame.height === height || (fractional && frame.height === height + 1))
  assert.deepEqual(frame, { ...bottomMini, height: frame.height, y: area.y + area.height - frame.height })
  await js(main, 'stickyHost.popover(180)')
  assert.equal(main.getBounds().height, Math.min(area.height, resized.height + 180))
  assert.equal(await js(main, 'stickyHost.popover(-1)'), false)
  await js(main, 'stickyHost.popover(0)')
  assert.deepEqual(main.getBounds(), bottomMini)
  await js(main, 'stickyHost.popover(170)')
  await drag(main, 'resize', 0, 0)
  assert.deepEqual(await action(), { type: 'popover-close' })
  assert.deepEqual(main.getBounds(), bottomMini)
  await drag(main, 'move', 0, resized.y - bottomMini.y)
  assert.deepEqual(main.getBounds(), resized)
  await js(main, 'stickyHost.popover(170)')
  await layout({ mode: 'panel', id: 'mini-note' })
  assert.deepEqual(await action(), { type: 'popover-close' })
  assert.equal(await js(main, 'stickyHost.popover(170)'), false)
  await layout({ mode: 'mini', id: 'mini-note' })
  assert.deepEqual(main.getBounds(), resized)
  await drag(main, 'move', area.x + area.width - resized.x - resized.width, 0)
  assert.deepEqual(await action(), { type: 'patch-note', id: 'mini-note', patch: { hidden: 'right' } })
  assert.deepEqual(main.getBounds(), resized)
  // Reopening an empty desktop should lead to the list, not a transparent window.
  await layout({ mode: 'mini', folded: true })
  await js(main, 'stickyHost.window("show")')
  assert.deepEqual(await action(), { type: 'navigate', panel: 'search' })
  await layout({ mode: 'panel' })
  await layout({ mode: 'mini', id: 'mini-note' })
  assert.deepEqual(main.getBounds(), resized)
  assert.equal(await js(main, 'stickyHost.load()'), null)
  const note = { id: 'ab +?', title: 'demo', text: 'hello', desktop: true, locked: false, stickers: [] }
  const state = {
    notes: [note], settings: { language: 'zh' }, books: [],
    planner: { events: [], tasks: [] }, acks: {}
  }
  const save = () => js(main, 'stickyHost.save(' + JSON.stringify(state) + ')')
  assert.equal(await js(main, 'stickyHost.save({})'), false)
  assert.equal(await save(), true)
  const win = await nextWindow('note')
  assert.deepEqual(win.getSize(), [328, 324])
  const rect = win.getBounds()
  assert.equal(screen.getDisplayMatching(rect).id, primary.id)
  assert.ok(rect.x + rect.width <= resized.x || rect.x >= resized.x + resized.width ||
    rect.y + rect.height <= resized.y || rect.y >= resized.y + resized.height,
    '独立窗口不应重叠 ' + JSON.stringify({ rect, resized }))
  await drag(win, 'resize', 20, 40)
  assert.deepEqual(win.getSize(), [348, 364])
  const noteBounds = win.getBounds()
  await js(win, 'stickyHost.popover(170)')
  const fontFrame = win.getBounds()
  await save()
  assert.deepEqual(win.getBounds(), fontFrame)
  await js(win, 'stickyHost.popover(0)')
  assert.deepEqual(win.getBounds(), noteBounds)
  await js(win, 'stickyHost.popover(170)')
  await new Promise(resolve => {
    win.webContents.once('did-finish-load', resolve)
    win.webContents.reload()
  })
  assert.deepEqual(win.getBounds(), noteBounds)
  assert.deepEqual(await js(win, 'stickyHost.popover(170)'), { height: noteBounds.height })
  await js(win, 'stickyHost.popover(0)')
  assert.deepEqual(win.getBounds(), noteBounds)
  await assert.rejects(js(win, 'stickyHost.layout({mode:"panel"})'))
  await js(win, 'stickyHost.send({type:"navigate",panel:"search"})')
  assert.deepEqual(await action(), { type: 'navigate', panel: 'search' })
  await assert.rejects(js(win, 'stickyHost.update("install")'))
  await js(win, 'stickyHost.send({type:"update-status",data:{phase:"available"}})')
  assert.equal(await js(main, 'actions.length'), 0)
  assert.equal(await js(win, 'stickyHost.id'), note.id)
  assert.deepEqual(await js(win, 'stickyHost.load()'), { note, settings: state.settings, acks: {} })
  await assert.rejects(js(win, 'stickyHost.save({})'))
  await js(win, 'window.latest=null; stickyHost.subscribe(e=>latest=e.data); true')
  state.acks[note.id] = { 'note-source': 3 }
  assert.equal(await save(), true)
  assert.deepEqual((await waitFor(() => js(win, 'latest'))).acks, state.acks)
  note.locked = true
  note.top = true
  assert.equal(await save(), true)
  assert.equal(win.isMovable(), false)
  assert.equal(win.isResizable(), false)
  assert.equal(win.isAlwaysOnTop(), true)
  const beforeClose = win.getBounds()
  await js(win, 'stickyHost.window("close")')
  const close = await action()
  assert.deepEqual(close, { type: 'patch-note', id: note.id, patch: { desktop: false, archived: true } })
  Object.assign(note, close.patch)
  assert.equal(await save(), true)
  assert.equal(all().length, 1)

  note.archived = false
  note.desktop = true
  assert.equal(await save(), true)
  const restored = await nextWindow('note')
  assert.deepEqual(restored.getBounds(), beforeClose)
  assert.deepEqual((await js(restored, 'stickyHost.load()')).note, note)
  assert.equal(restored.isMovable(), false)
  assert.equal(restored.isAlwaysOnTop(), true)
  // Electron exposes setShape but no getter. Record the clip while still
  // applying it to the real window, then verify the renderer's actual DPI.
  const clips = new WeakMap()
  const setShape = BrowserWindow.prototype.setShape
  BrowserWindow.prototype.setShape = function (regions) {
    setShape.call(this, regions)
    clips.set(this, regions)
  }
  async function checkBookmark(win, display, height) {
    const { workArea: a } = display
    const width = process.platform === 'win32' ? 64 : 12
    assert.deepEqual(win.getBounds(), {
      x: a.x + a.width - width, y: a.y, width, height
    })
    if (process.platform === 'win32') {
      assert.deepEqual(clips.get(win), [{ x: width - 12, y: 0, width: 12, height }])
    }
    assert.equal(await js(win, 'devicePixelRatio'), display.scaleFactor)
  }
  note.desktop = false
  note.hidden = 'right'
  state.settings.font = 'maoken'
  note.style = 'tape'
  state.notes.push({ ...note, id: 'second', style: 'paw', font: 'xiaolai' })
  await save()
  const bar = await nextWindow('bookmarks')
  assert.equal(await js(bar, 'stickyHost.popover(170)'), false)
  assert.equal(await js(bar, 'stickyHost.id'), 'right')
  const tabs = await js(bar, 'stickyHost.load()')
  assert.deepEqual(tabs.notes.map(n => [n.style, n.font]), [['tape', 'maoken'], ['paw', 'xiaolai']])
  await checkBookmark(bar, primary, 88)
  await js(bar, 'stickyHost.bookmark({expand:true})')
  if (process.platform === 'win32') assert.deepEqual(clips.get(bar), [])
  assert.ok(Math.abs(bar.getSize()[0] - 198) <= 1)
  assert.equal(bar.getBounds().x + bar.getSize()[0], area.x + area.width)
  assert.equal(bar.getBounds().y, area.y)
  await js(bar, 'stickyHost.bookmark({open:"second"})')
  assert.deepEqual(await action(), { type: 'restore-note', id: 'second' })
  await js(bar, 'stickyHost.bookmark({expand:false})')
  state.notes.pop()
  await save()
  await checkBookmark(bar, primary, 48)
  note.hidden = null
  await save()
  assert.equal(all().length, 1)

  for (const display of screen.getAllDisplays().filter(d => d.id !== primary.id)) {
    pointerArea = display.workArea
    const extra = { ...note, id: 'display-' + display.id, desktop: true }
    state.notes.push(extra)
    await save()
    const other = await nextWindow('note')
    assert.equal(screen.getDisplayMatching(other.getBounds()).id, display.id)
    extra.hidden = 'right'
    await save()
    const edge = await nextWindow('bookmarks')
    await checkBookmark(edge, display, 48)
    await js(edge, 'stickyHost.bookmark({expand:true})')
    await js(edge, 'stickyHost.bookmark({expand:false})')
    await checkBookmark(edge, display, 48)
    state.notes.pop()
    await save()
    assert.equal(all().length, 1)
  }
  pointerArea = area
  BrowserWindow.prototype.setShape = setShape

  // A dragged side rail keeps its height through peek, data refresh and recreation.
  note.hidden = 'right'
  await save()
  const movableBar = await nextWindow('bookmarks')
  const railStart = movableBar.getBounds()
  await js(movableBar, 'stickyHost.bookmark({move:{action:"start",x:100,y:200}})')
  await js(movableBar, 'stickyHost.bookmark({move:{action:"end",x:100,y:280}})')
  assert.equal(movableBar.getBounds().y, Math.min(railStart.y + 80, area.y + area.height - railStart.height))
  const railY = movableBar.getBounds().y
  await js(movableBar, 'stickyHost.bookmark({expand:true})')
  assert.equal(movableBar.getBounds().y, railY)
  note.text = '拖动后的便签'
  await save()
  assert.equal(movableBar.getBounds().y, railY)
  await js(movableBar, 'stickyHost.bookmark({move:{action:"start",x:100,y:200}})')
  await js(movableBar, 'stickyHost.bookmark({move:{action:"change",x:100,y:80}})')
  await js(movableBar, 'stickyHost.bookmark({move:{action:"cancel",x:100,y:80}})')
  assert.equal(movableBar.getBounds().y, railY)
  note.hidden = null
  await save()
  note.hidden = 'right'
  await save()
  const movedAgain = await nextWindow('bookmarks')
  assert.equal(movedAgain.getBounds().y, railY)

  // Top docking has no bookmark window; hover reveals and leaving retracts it.
  note.hidden = 'top'
  note.top = false
  note.locked = false
  await save()
  const topNote = await nextWindow('note')
  assert.equal(all().length, 2)
  let topRect = topNote.getBounds()
  assert.equal(topRect.y, area.y)
  assert.equal(topNote.isVisible(), false)
  const edge = () => js(topNote, 'stickyHost.load().then(data=>data.edge)')
  assert.deepEqual(await edge(), { left: 24, width: topRect.width - 48 })
  assert.equal(topNote.isFocusable(), false)
  await new Promise(resolve => setTimeout(resolve, 120))
  if (process.platform === 'darwin' && area.y > primary.bounds.y) {
    pointerOverride = { x: topRect.x + 100, y: primary.bounds.y }
    await new Promise(resolve => setTimeout(resolve, 180))
    assert.ok(await edge())
  }
  pointerOverride = { x: topRect.x + 100, y: area.y + 8 }
  await waitFor(async () => !await edge())
  assert.equal(topNote.isFocusable(), true)
  assert.equal(topNote.isAlwaysOnTop(), true)
  await drag(topNote, 'resize', 24, 16)
  const resizedTop = topNote.getBounds()
  assert.equal(resizedTop.width, topRect.width + 24)
  assert.equal(resizedTop.height, topRect.height + 16)
  await js(topNote, 'stickyHost.gesture({action:"move",x:350,y:300})')
  await js(topNote, 'stickyHost.gesture({action:"change",x:390,y:340})')
  await js(topNote, 'stickyHost.gesture({action:"cancel",x:390,y:340})')
  assert.deepEqual(topNote.getBounds(), resizedTop)
  topRect = resizedTop
  pointerOverride = { x: topRect.x + 100, y: topRect.y + 100 }
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(await edge(), undefined)
  pointerOverride = { x: topRect.x + 100, y: topRect.y + topRect.height + 20 }
  assert.deepEqual(await waitFor(edge), { left: 24, width: topRect.width - 48 })
  assert.equal(topNote.isFocusable(), false)
  pointerOverride = { x: topRect.x + 100, y: topRect.y + 2 }
  await waitFor(async () => !await edge())
  await drag(topNote, 'move', area.x + 100 - topRect.x, 80)
  const undock = await action()
  assert.deepEqual(undock, { type: 'patch-note', id: note.id, patch: { hidden: null, archived: false } })
  assert.equal(topNote.isAlwaysOnTop(), false)
  Object.assign(note, undock.patch)
  await save()
  assert.equal(all().length, 1)
  note.hidden = 'top'
  await save()
  const topAgain = await nextWindow('note')
  assert.deepEqual(topAgain.getBounds(), resizedTop)
  note.hidden = null
  await save()
  assert.equal(all().length, 1)
  pointerOverride = null

  assert.equal(await js(main, 'stickyHost.remind([{id:3}])'), true)
  const cat = await nextWindow('reminder')
  assert.deepEqual(cat.getSize(), [384, 320])
  assert.equal(cat.isFocusable(), false)
  for (const kind of ['event', 'task']) {
    const actionData = { type: 'focus-item', kind, id: 3 }
    await js(cat, 'stickyHost.send(' + JSON.stringify(actionData) + ')')
    assert.deepEqual(await action(), actionData)
  }
  assert.equal(await js(main, 'stickyHost.remind([])'), true)
  assert.equal(all().length, 1)
  assert.equal(main.isVisible(), false)

  // Force a write error without changing permissions on a real user directory.
  const studio = path.join(process.env.STICKY_USER_DATA, 'studio.json')
  const obstruction = studio + '.tmp'
  fs.mkdirSync(obstruction)
  note.text = '未保存的修改'
  assert.equal(await save(), true)
  assert.deepEqual(await action(), { type: 'save-error' })
  assert.equal((await js(main, 'stickyHost.load()')).notes[0].text, note.text)
  await js(main, 'stickyHost.window("quit")')
  assert.deepEqual(await action(), { type: 'save-error' })
  fs.rmdirSync(obstruction)
  await save()
  assert.deepEqual(await action(), { type: 'save-ok' })
  assert.equal(JSON.parse(fs.readFileSync(studio, 'utf8')).notes[0].text, note.text)
  note.text = '退出时保存'
  assert.equal(await save(), true)
}

if (!process.versions.electron) isolatedRun()
else {
  assert.equal(process.env.STICKY_TEST, '1')
  const { app, BrowserWindow } = require('electron')
  require('./electron/main.cjs')
  app.whenReady().then(() => exercise(BrowserWindow)).then(() => app.quit()).catch(error => {
    console.error(error)
    app.exit(1)
  })
}
