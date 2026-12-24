// Accept an Apple Silicon .app or a Windows .exe with embedded frontend assets.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')

function macExecutable(bundle) {
  assert(process.platform === 'darwin' && process.arch === 'arm64', '需要 Apple 芯片 Mac 和 arm64 Node.js')
  assert(bundle && path.isAbsolute(bundle) && bundle.endsWith('.app'), '请传入 .app 绝对路径')
  const contents = path.join(bundle, 'Contents')
  const name = execFileSync('/usr/bin/plutil', [
    '-extract', 'CFBundleExecutable', 'raw', '-o', '-', path.join(contents, 'Info.plist')
  ], { encoding: 'utf8' }).trim()
  assert.equal(name, path.basename(name))
  return path.join(contents, 'MacOS', name)
}

async function smoke(bundle) {
  assert(bundle && path.isAbsolute(bundle))
  const executable = process.platform === 'win32' ? bundle : macExecutable(bundle)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sticky-bundle-'))
  try {
    const profile = path.join(home, 'profile')
    fs.mkdirSync(profile)
    const file = path.join(profile, 'studio.json')
    // Only the renderer migrates these old fields. Persisting the result also
    // exercises the packaged Tauri bridge and Rust JSON store.
    const note = { id: 'kept', style: 'grid', title: '启动检查', text: '保留原文', stickers: [], desktop: false }
    const original = JSON.stringify({
      version: 1, front: note.id, notes: [{ ...note, wallOnly: false, x: 12, y: 34 }],
      settings: { paper: 'grid', font: 'system', size: 22, opacity: 95, animate: false, wall: true },
      books: [], planner: { events: [], tasks: [] }
    })
    fs.writeFileSync(file, original)
    const env = { ...process.env, HOME: home, STICKY_USER_DATA: profile, STICKY_TEST: '1',
      WEBVIEW2_USER_DATA_FOLDER: path.join(home, 'webview') }
    const child = spawn(executable, [], { env, stdio: 'inherit', windowsHide: true })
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
      // Tauri may use the default signal handler. Only our own SIGTERM is expected.
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
      const timeout = setTimeout(() => child.kill('SIGKILL'), 8000)
      try {
        await closed
      } finally {
        clearTimeout(timeout)
      }
    }
    assert.ok(child.signalCode === 'SIGTERM' || child.exitCode === 0, '应用异常退出')
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(saved.front, note.id)
    assert.deepEqual(saved.notes, [{ ...note, archived: false, top: true }])
    assert.equal(saved.settings.size, 22)
    assert.equal(Object.hasOwn(saved.settings, 'wall'), false)
    console.log(process.platform, process.arch, '内置前端启动、便签迁移和保存测试通过')
  } finally {
    // WebView2 subprocesses can hold their profile briefly after the app exits.
    await fs.promises.rm(home, { recursive:true, force:true, maxRetries:16, retryDelay:150 })
  }
}

smoke(process.argv[2]).catch(error => {
  console.error(error)
  process.exitCode = 1
})
