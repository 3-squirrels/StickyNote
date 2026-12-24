// From desktop: npm run test:wrap. Set STICKY_BROWSER to chrome or msedge.
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')

const title = '每日计划与工作备忘'.repeat(3)
const lines = ['整理今天的任务再核对明天的计划'.repeat(3), 'ABCDEF1234567890'.repeat(7)]

async function run() {
  const { preview } = await import('vite')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  let browser
  try {
    const channel = process.env.STICKY_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome')
    browser = await chromium.launch({ channel, headless: true })
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 } })
    const note = { id: 'wrap', style: 'butter', title, text: lines.join('\n'), checks: [false, true], stickers: [] }
    await page.addInitScript(state => localStorage.setItem('sticky-v1', JSON.stringify(state)), {
      version: 1, front: note.id, notes: [note], books: [], planner: { tasks: [], events: [] },
      settings: { font: 'system', size: 26, opacity: 95, paper: 'butter' }
    })
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port)
    await exercise(page)
    console.log('便签缩放、标题、清单和正文自动换行及滚动测试通过')
  } finally {
    await browser?.close()
    await server.close()
  }
}

async function resize(page, width) {
  const box = await page.locator('.mini-window').boundingBox()
  const handle = await page.locator('.mini-resize').boundingBox()
  const x = handle.x + handle.width / 2
  const y = handle.y + handle.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + width - box.width, y + 252 - box.height, { steps: 4 })
  await page.mouse.up()
  await page.waitForFunction(w => {
    const note = document.querySelector('.mini-window')
    return note.offsetWidth === w && note.offsetHeight === 252
  }, width, { timeout: 2500 })
}

async function measure() {
  await document.fonts.ready
  await new Promise(requestAnimationFrame)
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

async function exercise(page) {
  await page.locator('.paper-list').waitFor()
  const toggle = () => page.locator('[aria-label="清单模式"]').evaluate(el => el.click())
  for (const expected of [[title, ...lines], [title, lines[0] + '\n☑ ' + lines[1]]]) {
    const sizes = []
    for (const width of [288, 560, 288]) {
      await resize(page, width)
      const state = await page.evaluate(measure)
      assert.deepEqual(state.values, expected)
      assert.ok(!state.clipped && !state.overlap && state.end, '文字重叠或无法滚动到末尾')
      sizes.push(state.heights)
    }
    assert.ok(sizes[0].every((height, i) => height > sizes[1][i]), '放宽窗口后文字未重新换行')
    assert.deepEqual(sizes[0], sizes[2], '缩回原宽度后行高不一致')
    await toggle()
  }
  await page.locator('.paper-list').waitFor()
  assert.deepEqual(await page.evaluate(splitItem), {
    text: [lines[0].slice(0,6), lines[0].slice(6), lines[1]],
    checks: ['false', 'false', 'true'],
    caret: [1, 0]
  })
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
