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
    await lineReminder(browser, page.url())
    await agendaAndMenu(browser, page.url())
    await dragBookmark(browser, page.url())
    await topSlide(browser, page.url())
    await trayMenu(browser, page.url())
    console.log('便签缩放、自动换行、滚动、单行提醒、计划单汇总、便签菜单、单张书签拖动、顶部收放和托盘菜单测试通过')
  } finally {
    await browser?.close()
    await server.close()
  }
}

async function trayMenu(browser, url) {
  const page = await browser.newPage({ viewport: {width:236,height:280}, deviceScaleFactor:1.25 })
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    window.isTauri = true
    window.actions = []
    window.__TAURI_INTERNALS__ = {
      invoke:async (cmd,{method,input}) => {
        if(cmd==='desktop' && method==='tray') window.actions.push(input)
      }
    }
  })
  await page.goto(new URL('/tray.html',url).href)
  const menu = page.getByRole('menu')
  await menu.waitFor()
  assert.equal(await menu.locator('kbd').innerText(),'Ctrl+Alt+N')
  assert.ok(await menu.evaluate(el=>el.scrollWidth===el.clientWidth && el.scrollHeight===el.clientHeight))
  for(const key of ['ArrowUp','Home','ArrowDown','Enter','Escape']) await page.keyboard.press(key)
  for(const item of await page.getByRole('menuitem').all()) await item.click()
  await page.mouse.click(2,2)
  assert.deepEqual(await page.evaluate(()=>window.actions),
    ['new','dismiss','open','new','search','side','trash','updates','quit','dismiss'])
  await page.close()
}

async function topSlide(browser, url) {
  const page = await browser.newPage({ viewport: { width: 820, height: 650 }, reducedMotion: 'no-preference' })
  page.setDefaultTimeout(8000)
  const { initial, newNote } = await import('../src/model.js')
  const note = newNote('grid', { hidden: 'top', title: '顶部过渡' })
  await page.addInitScript(data => localStorage.setItem('sticky-v1', JSON.stringify(data)),
    { ...initial(), front: null, notes: [note] })
  await page.goto(url)
  const trigger = page.locator('.top-dock-trigger')
  const card = page.locator('.mini-window')
  await trigger.waitFor()
  const hit = await trigger.boundingBox()
  assert.equal(hit.height, 10)
  assert.equal(await trigger.locator('.top-edge-paper').evaluate(el => el.getBoundingClientRect().bottom), 5)
  const enter = () => page.mouse.move(hit.x + hit.width / 2, 8)
  await enter()
  await page.waitForSelector('.mini-window[data-sliding]')
  const midway = await card.evaluate(el => {
    const slide = el.getAnimations()[0]
    slide.pause()
    const duration = slide.effect.getTiming().duration
    slide.currentTime = duration / 2
    return { duration, y: el.getBoundingClientRect().top }
  })
  assert.ok(midway.duration >= 450 && midway.y < -15 && midway.y > -250)
  await page.mouse.move(30, 580)
  await page.waitForFunction(() => {
    const animation = document.querySelector('.mini-window')?.getAnimations()[0]
    if (!animation || animation.playbackRate >= 0) return false
    animation.pause()
    return true
  })
  assert.ok(Math.abs((await card.boundingBox()).y - midway.y) < 60, '中途收回应该从原位置折返')
  await enter()
  await page.waitForSelector('.mini-window:not([data-sliding])')
  assert.equal((await card.boundingBox()).y, 0)
  // An animation can lose its transform a frame before React unmounts it.
  // Sampling only the final edge would miss the full sheet flashing back.
  await card.evaluate(el => {
    const sheet = el.querySelector('.sheet')
    const samples = window.retreatSamples = []
    const observer = new MutationObserver(() => {
      const slide = el.getAnimations()[0]
      if (slide && slide.playbackRate < 0) {
        observer.disconnect()
        slide.addEventListener('finish', () => {
          samples.push(el.isConnected ? sheet.getBoundingClientRect().bottom : 5)
        }, {once:true})
      }
    })
    observer.observe(el, {attributes:true, attributeFilter:['data-sliding']})
  })
  await page.mouse.move(30, 580)
  await card.waitFor({state:'detached'})
  const samples = await page.evaluate(() => window.retreatSamples)
  assert.ok(samples.length && samples.every(bottom => bottom <= 6), '收回末帧不应闪回展开高度 ' + samples)
  await enter()
  await page.waitForSelector('.mini-window:not([data-sliding])')
  assert.equal((await card.boundingBox()).y, 0)
  await page.mouse.move(30, 580)
  await card.waitFor({state:'detached'})
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await enter()
  await card.waitFor()
  assert.equal(await card.getAttribute('data-sliding'), null)
  await page.close()
}

async function dragBookmark(browser, url) {
  const page = await browser.newPage({ viewport: { width: 715, height: 689 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  const { initial, newNote } = await import('../src/model.js')
  const state = initial()
  state.front = null
  state.notes = ['butter', 'grid', 'paw'].map((style, i) =>
    newNote(style, { title: '右侧书签' + (i + 1), hidden: 'right' }))
  await page.addInitScript(data => {
    if (!localStorage.getItem('sticky-v1')) localStorage.setItem('sticky-v1', JSON.stringify(data))
  }, state)
  await page.goto(url)

  const tabs = page.locator('[data-side="right"] .bookmark-tab')
  // Compare positions by title, since dragging may also change the DOM order.
  const positions = () => tabs.evaluateAll(els => Object.fromEntries(els.map(el =>
    [el.querySelector('.bookmark-caption').textContent, Math.round(el.getBoundingClientRect().top)])))
  await tabs.nth(2).waitFor()
  const before = await positions()
  const [above, middle, below] = Object.keys(before).sort((a, b) => before[a] - before[b])
  const target = page.getByRole('button', { name: '打开便签 · ' + middle, exact: true })
  const box = await target.boundingBox()
  const x = box.x + box.width - 5, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 220, { steps: 10 })
  await page.mouse.up()
  await page.mouse.move(350, 450)
  const moved = await positions()
  assert.equal(moved[above], before[above])
  assert.equal(moved[below], before[below])
  assert.ok(moved[middle] > before[below] + box.height, '中间的书签应能拖到另外两张下方')
  assert.equal(await page.locator('.sheet').count(), 0, '拖动时不应误开便签')
  await page.reload()
  await tabs.nth(2).waitFor()
  assert.deepEqual(await positions(), moved)
  await target.hover()
  await page.locator('.bookmark-tab[data-peek] .bookmark-caption').waitFor()
  assert.ok((await target.boundingBox()).width > box.width, '悬停应展开书签预览')
  await target.click()
  assert.equal(await page.locator('.paper-heading textarea').inputValue(), middle)
  assert.equal(await tabs.count(), 2)
}

async function agendaAndMenu(browser, url) {
  const page = await browser.newPage({ viewport: { width: 715, height: 689 }, timezoneId: 'Asia/Shanghai' })
  page.setDefaultTimeout(8000)
  const date = '2030-12-24'
  await page.clock.setFixedTime(new Date(date + 'T07:00:00+08:00'))
  const { initial, newNote } = await import('../src/model.js')
  const state = initial()
  state.notes[0].title = '桌面便签'
  state.planner.events = [
    { id: 'event', title: '早会', date, time: '09:25' },
    { id: 'tomorrow', title: '次日会议', date: '2030-12-25', time: '09:00' }
  ]
  state.planner.tasks = [
    { id: 'untimed', title: '整理文件', date, time: '', done: false },
    { id: 'late', title: '买水果', date, time: '17:30', done: false },
    { id: 'early', title: '晨跑', date, time: '08:00', done: false }
  ]
  state.notes.push(newNote('grid', {
    hidden: 'right', text: '明天取件\n寄包裹', checks: [false, false],
    lineReminders: [
      { id: 'later', date: '2030-12-25', time: '16:00', minutes: 5 },
      { id: 'parcel', date, time: '09:30', minutes: 10 }
    ]
  }), newNote('paw', {
    deleted: true, text: '已删除', checks: [false],
    lineReminders: [{ id: 'removed', date, time: '08:30', minutes: 0 }]
  }))
  await page.addInitScript(data => localStorage.setItem('sticky-v1', JSON.stringify(data)), state)
  await page.goto(url)

  const agenda = page.locator('.sp-agenda [data-item]')
  const openPlan = page.locator('.mini-date')
  await openPlan.click()
  await agenda.first().waitFor()
  // The parcel alarm fires at 09:20, but its start time is after the 09:25 event.
  const expected = [['晨跑', '待办'], ['早会', '日程'], ['寄包裹', '便签'], ['买水果', '待办'], ['整理文件', '待办']]
  const rows = await agenda.allTextContents()
  assert.equal(rows.length, expected.length)
  expected.forEach(([title, source], i) => {
    assert.ok(rows[i].includes(title) && rows[i].includes(source), '计划单顺序或来源错误 ' + rows[i])
  })
  const check = agenda.filter({ hasText: '寄包裹' }).getByRole('checkbox')
  await check.click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[1].checks[1])
  const side = await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[1])
  assert.deepEqual(side.checks, [false, true])
  assert.equal(side.hidden, 'right')
  await page.locator('.sp-grid [aria-label^="2030-12-25"]').click()
  await agenda.filter({ hasText: '次日会议' }).waitFor()
  assert.equal(await check.count(), 0)
  await page.locator('.mini-back').click()
  await openPlan.click()
  await check.waitFor()
  assert.equal(await check.getAttribute('aria-checked'), 'true')
  await page.locator('.mini-back').click()

  const trigger = page.locator('[aria-label="打开菜单"]')
  const menu = page.locator('.mini-menu')
  const oldMenu = page.locator('.tools [aria-label="更多操作"], .paper-pop[data-popup="more"]')
  async function checkMenu() {
    await menu.waitFor()
    assert.ok(await menu.evaluate(el => {
      const paper = document.querySelector('.sheet').getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return (r.left >= paper.right || r.right <= paper.left) &&
        r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
    }), '便签菜单应在纸张旁完整显示')
  }
  await page.locator('.sheet').click({ button: 'right', position: { x: 7, y: 90 } })
  assert.equal(await oldMenu.count(), 0)
  await page.keyboard.press('Escape')
  await trigger.click()
  await checkMenu()
  const actions = await menu.locator('button').allTextContents()
  for (const item of ['固定位置', '收至左侧', '添加照片', '查看回收站', '删除这张便签']) {
    assert.ok(actions.includes(item), '便签菜单缺少 ' + item)
  }
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await trigger.click({ button: 'right' })
  await checkMenu()
  assert.equal(await oldMenu.count(), 0)
  assert.deepEqual(await menu.locator('button').allTextContents(), actions)
  await menu.getByRole('button', { name: '删除这张便签' }).click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].deleted)
  await page.locator('.toast').getByRole('button', { name: '撤销' }).click()
  assert.equal(await page.locator('.paper-heading textarea').inputValue(), '桌面便签')
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].deleted), false)
}

async function lineReminder(browser, url) {
  // Use a fresh profile and a fixed local clock. Reload must read the actual saved reminder.
  const page = await browser.newPage({ viewport: { width: 288, height: 252 }, timezoneId: 'Asia/Shanghai' })
  page.setDefaultTimeout(8000)
  await page.clock.setFixedTime(new Date('2030-12-24T23:30:00+08:00'))
  const { initial } = await import('../src/model.js')
  const state = initial()
  Object.assign(state.notes[0], { title: '清单', text: '买苹果\n寄礼物', checks: [false, false] })
  state.settings.character = 'santa'
  await page.addInitScript(data => {
    if (!localStorage.getItem('sticky-v1')) localStorage.setItem('sticky-v1', JSON.stringify(data))
  }, state)
  await page.goto(url)

  const rows = page.locator('.paper-list > div')
  const dialog = page.getByRole('dialog', { name: '清单提醒' })
  const date = dialog.getByRole('button', { name: '事项日期', exact: true })
  const time = dialog.getByRole('button', { name: '事项时间', exact: true })
  const offset = m => dialog.getByRole('button', { name: m ? '提前 ' + m + ' 分钟' : '准时', exact: true })
  const hint = dialog.locator('.alarm-hint')
  const submit = dialog.getByRole('button', { name: '保存提醒' })
  const picker = page.locator('dialog[open]')
  const alarms = () => page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].lineReminders || [])
  async function checkBounds(panel, name) {
    await panel.waitFor()
    assert.ok(await panel.evaluate(el => {
      const r = el.getBoundingClientRect()
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    }), '小窗口中的' + name + '超出边界')
  }
  async function chooseTime(value) {
    const [hours, minutes] = value.split(':')
    await time.click()
    await checkBounds(picker, '时间选择器')
    await picker.getByRole('listbox', { name: '小时' }).pressSequentially(hours)
    await picker.getByRole('listbox', { name: '分钟' }).pressSequentially(minutes)
    await picker.getByRole('button', { name: '完成', exact: true }).click()
    await picker.waitFor({ state: 'hidden' })
    assert.equal(await time.getAttribute('value'), value)
  }
  async function save(index, start, minutes, alertTime) {
    await date.click()
    await checkBounds(picker, '日历')
    await picker.getByRole('button', { name: '2030-12-25', exact: true }).click()
    await picker.waitFor({ state: 'hidden' })
    assert.equal(await date.getAttribute('value'), '2030-12-25')
    await chooseTime(start)
    await offset(minutes).click()
    assert.equal(await offset(minutes).getAttribute('aria-pressed'), 'true')
    assert.ok((await hint.innerText()).includes(alertTime))
    await submit.click()
    await dialog.waitFor({ state: 'hidden' })
    await rows.nth(index).locator('.line-alarm').waitFor()
    const saved = (await alarms())[index]
    assert.deepEqual([saved.date, saved.time, saved.minutes], ['2030-12-25', start, minutes])
  }

  await rows.nth(1).locator('textarea').click({ button: 'right' })
  await checkBounds(dialog, '清单提醒')
  assert.equal(await date.getAttribute('value'), '2030-12-24')
  assert.equal(await time.getAttribute('value'), '23:45')
  assert.equal(await offset(5).getAttribute('aria-pressed'), 'true')
  assert.ok((await hint.innerText()).includes('23:40'))
  // The start is still in the future, but the five-minute reminder is already late.
  await chooseTime('23:34')
  assert.equal(await submit.isEnabled(), false)
  assert.match(await dialog.getByRole('alert').innerText(), /提醒时间已过/)
  assert.equal((await alarms()).filter(Boolean).length, 0)
  await save(1, '00:05', 5, '00:00')
  await page.reload()
  await rows.nth(1).locator('.line-alarm').waitFor()
  assert.equal(await page.locator('.line-alarm').count(), 1)

  const first = rows.first().locator('textarea')
  await first.press('End')
  await first.press('Enter')
  const moved = rows.nth(2).locator('.line-alarm')
  await moved.click()
  assert.equal(await date.getAttribute('value'), '2030-12-25')
  assert.equal(await time.getAttribute('value'), '00:05')
  assert.equal(await offset(5).getAttribute('aria-pressed'), 'true')
  assert.equal((await alarms()).filter(Boolean).length, 1)
  await save(2, '00:10', 0, '00:10')
  await moved.click()
  assert.equal(await offset(0).getAttribute('aria-pressed'), 'true')
  await dialog.getByRole('button', { name: '取消提醒' }).click()
  await moved.waitFor({ state: 'detached' })
  assert.equal((await alarms()).filter(Boolean).length, 0)

  await rows.nth(2).locator('textarea').click({ button: 'right' })
  await save(2, '00:03', 10, '23:53')
  await page.setViewportSize({ width: 715, height: 689 })
  await page.getByRole('button', { name: '收至右侧' }).click()
  await page.locator('.bookmark-tab').waitFor()
  await page.clock.setFixedTime(new Date('2030-12-24T23:53:01+08:00'))
  const reminder = page.locator('.doodle-reminder[data-character="santa"]')
  assert.equal(await reminder.locator('.doodle-task').innerText(), '寄礼物')
  assert.match(await reminder.locator('.doodle-caption').innerText(), /还有\s*10\s*分钟/)
  await reminder.getByRole('button', { name: '查看便签' }).click()
  await rows.nth(2).locator('textarea:focus').waitFor()
  assert.equal(await rows.nth(2).locator('textarea').inputValue(), '寄礼物')
  await reminder.waitFor({ state: 'hidden' })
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
