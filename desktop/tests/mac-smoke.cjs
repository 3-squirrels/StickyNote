// On Apple Silicon: node tests/mac-smoke.cjs "/Volumes/…/StickyNote Studio.app"
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')

async function smoke(bundle) {
  assert(process.platform === 'darwin' && process.arch === 'arm64', '需要 Apple 芯片 Mac 和 arm64 Node.js')
  assert(bundle && path.isAbsolute(bundle) && bundle.endsWith('.app'), '请传入 .app 绝对路径')
  const contents = path.join(bundle, 'Contents')
  const name = execFileSync('/usr/bin/plutil', [
    '-extract', 'CFBundleExecutable', 'raw', '-o', '-', path.join(contents, 'Info.plist')
  ], { encoding: 'utf8' }).trim()
  assert.equal(name, path.basename(name))
  const executable = path.join(contents, 'MacOS', name)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sticky-mac-'))
  try {
    const profile = path.join(home, 'profile')
    fs.mkdirSync(profile)
    const file = path.join(profile, 'studio.json')
    // Only the renderer migrates these old fields. Persisting the result also
    // exercises the packaged preload bridge and the main process JSON store.
    const note = { id: 'kept', style: 'grid', title: '启动检查', text: '保留原文', stickers: [], desktop: false }
    const original = JSON.stringify({
      version: 1, front: note.id, notes: [{ ...note, wallOnly: false, x: 12, y: 34 }],
      settings: { paper: 'grid', font: 'system', size: 22, opacity: 95, animate: false, wall: true },
      books: [], planner: { events: [], tasks: [] }
    })
    fs.writeFileSync(file, original)
    const env = { ...process.env, HOME: home, STICKY_USER_DATA: profile, STICKY_TEST: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.VITE_DEV_SERVER_URL
    const child = spawn(executable, ['--user-data-dir=' + profile], { cwd: home, env, stdio: 'inherit' })
    await once(child, 'spawn')
    const closed = once(child, 'close')
    try {
      const deadline = Date.now() + 30000
      while (fs.readFileSync(file, 'utf8') === original) {
        assert(child.exitCode === null && child.signalCode === null, '应用在写回便签前退出')
        assert(Date.now() < deadline, '等待应用迁移并保存便签超时')
        await wait(150)
      }
      assert(child.exitCode === null && child.signalCode === null, '应用在测试结束前退出')
    } finally {
      // Electron handles SIGTERM on macOS via Browser::Quit. A signal death
      // (including our timeout fallback) is not a clean application exit.
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
      const timeout = setTimeout(() => child.kill('SIGKILL'), 8000)
      try {
        await closed
      } finally {
        clearTimeout(timeout)
      }
    }
    assert.equal(child.signalCode, null, '应用被信号中止')
    assert.equal(child.exitCode, 0, '应用异常退出')
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(saved.front, note.id)
    assert.deepEqual(saved.notes, [{ ...note, archived: false, top: true }])
    assert.equal(saved.settings.size, 22)
    assert.equal(Object.hasOwn(saved.settings, 'wall'), false)
    console.log('Apple 芯片安装包启动、便签迁移和保存测试通过')
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
}

smoke(process.argv[2]).catch(error => {
  console.error(error)
  process.exitCode = 1
})
