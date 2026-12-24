// From desktop: npm run build && node tests/paper-wrap-smoke.cjs
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')

const title = '每日计划与工作备忘'.repeat(3)
const lines = ['整理今天的任务再核对明天的计划'.repeat(3), 'ABCDEF1234567890'.repeat(7)]

function run() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sticky-wrap-'))
  try {
    const note = { id: 'wrap', style: 'butter', title, text: lines.join('\n'), checks: [false, true], stickers: [] }
    fs.writeFileSync(path.join(profile, 'studio.json'), JSON.stringify({
      version: 1, front: note.id, notes: [note], books: [], planner: { tasks: [], events: [] },
      settings: { font: 'system', size: 26, opacity: 95, paper: 'butter' }
    }))
    const env = { ...process.env, STICKY_USER_DATA: profile, STICKY_TEST: '1' }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.VITE_DEV_SERVER_URL
    const child = spawnSync(require('electron'), [__filename], { env, timeout: 30000, windowsHide: true, encoding: 'utf8' })
    if (child.error) throw child.error
    assert.equal(child.status, 0, child.stderr)
    console.log('便签缩放、标题、清单和正文自动换行及滚动测试通过')
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}

// Run in the actual renderer. Use the same resize IPC as the corner handle.
async function measure(width) {
  await stickyHost.gesture({ action: 'resize', x: innerWidth, y: innerHeight })
  await stickyHost.gesture({ action: 'end', x: width, y: 252 })
  await document.fonts.ready
  // The native window can acknowledge the gesture before the renderer resizes.
  const deadline = performance.now() + 2500
  while (Math.abs(innerWidth - width) > 1 || Math.abs(innerHeight - 252) > 1) {
    if (performance.now() > deadline) throw Error(`等待窗口缩放至 ${width}×252 超时，当前 ${innerWidth}×${innerHeight}`)
    await new Promise(requestAnimationFrame)
  }
  const area = document.querySelector('.writing')
  const fields = [...area.querySelectorAll('textarea')]
  const last = fields.at(-1)
  area.scrollTop = 0
  const overlap = fields.some((el, i) => i && el.getBoundingClientRect().top < fields[i-1].getBoundingClientRect().bottom - 1)
  for (const el of [area, ...fields]) {
    if (el.scrollWidth > el.clientWidth + 1) throw Error('横向截断 ' + (el.getAttribute('aria-label') || el.className))
  }
  if (area.scrollHeight > area.clientHeight && !['auto', 'scroll'].includes(getComputedStyle(area).overflowY)) {
    throw Error('无法滚动查看便签')
  }
  area.scrollTop = area.scrollHeight
  return {
    overlap,
    values: fields.map(el => el.value),
    heights: fields.map(el => el.scrollHeight),
    clipped: fields.some(el => el.scrollHeight > el.clientHeight + 1),
    end: last.getBoundingClientRect().bottom <= area.getBoundingClientRect().bottom + 1 &&
      last.getBoundingClientRect().bottom > area.getBoundingClientRect().top
  }
}

async function splitItem() {
  const enter = el => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  const title = document.querySelector('.paper-heading textarea')
  title.focus()
  enter(title)
  const first = document.querySelector('.paper-list textarea')
  if (document.activeElement !== first) throw Error('标题回车未进入清单')
  first.setSelectionRange(6, 6)
  enter(first)
  await Promise.resolve()
  const fields = [...document.querySelectorAll('.paper-list textarea')]
  return {
    text: fields.map(el => el.value),
    checks: [...document.querySelectorAll('.paper-list button')].map(el => el.getAttribute('aria-checked')),
    caret: [fields.indexOf(document.activeElement), document.activeElement.selectionStart]
  }
}

async function exercise(win) {
  const js = code => win.webContents.executeJavaScript(code)
  for (let i = 0; i < 100 && !await js('!!document.querySelector(".paper-list")'); i++) await wait(50)
  for (const expected of [[title, ...lines], [title, lines[0] + '\n☑ ' + lines[1]]]) {
    const sizes = []
    for (const width of [288, 560, 288]) {
      const state = await js(`(${measure})(${width})`)
      assert.deepEqual(state.values, expected)
      assert.ok(!state.clipped && !state.overlap && state.end, '文字重叠或无法滚动到末尾')
      sizes.push(state.heights)
    }
    assert.ok(sizes[0].every((height, i) => height > sizes[1][i]), '放宽窗口后文字未重新换行')
    assert.deepEqual(sizes[0], sizes[2], '缩回原宽度后行高不一致')
    if (expected.length === 3) await js('document.querySelector("[aria-label=清单模式]").click()')
  }
  await js('document.querySelector("[aria-label=清单模式]").click()')
  assert.deepEqual(await js(`(${splitItem})()`), {
    text: [lines[0].slice(0,6), lines[0].slice(6), lines[1]],
    checks: ['false', 'false', 'true'],
    caret: [1, 0]
  })
}

if (!process.versions.electron) run()
else {
  assert.equal(process.env.STICKY_TEST, '1')
  const { app, BrowserWindow } = require('electron')
  require('../electron/main.cjs')
  app.whenReady().then(async () => {
    const [win] = BrowserWindow.getAllWindows()
    win.webContents.setBackgroundThrottling(false)
    await exercise(win)
    app.quit()
  }).catch(error => {
    console.error(error)
    app.exit(1)
  })
}
