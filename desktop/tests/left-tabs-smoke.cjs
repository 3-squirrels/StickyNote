// Run from desktop after npm run build. Exercises left index tabs:
// color picking, vertical scroll (wheel, drag & arrows), switching, deleting + undo, and settings toggle.
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')

async function run() {
  const { preview } = await import('vite')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  let browser
  try {
    const channel = process.env.STICKY_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome')
    browser = await chromium.launch({ channel, headless: true })
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(8000)

    const notes = Array.from({ length: 12 }, (_, i) => ({
      id: 'n-' + (i + 1),
      style: ['butter', 'paw', 'grid', 'tape', 'ruled', 'ticket', 'glass'][i % 7],
      title: i === 0 ? '日常提醒' : '便签 ' + (i + 1),
      text: '第 ' + (i + 1) + ' 条内容',
      stickers: [],
      checks: null,
      locked: false,
      top: true,
      hidden: null,
      deleted: false,
      desktop: false,
      archived: i > 0,
      snow: false,
      browserRect: i === 0 ? { left: 220, top: 120, width: 328, height: 324 } : undefined
    }))

    await page.addInitScript(state => {
      if (!localStorage.getItem('sticky-v1')) localStorage.setItem('sticky-v1', JSON.stringify(state))
    }, {
      version: 1,
      front: 'n-1',
      books: [],
      planner: { tasks: [], events: [] },
      settings: { font: 'system', size: 26, opacity: 95, paper: 'butter', animate: true, character: 'orange', leftTabs: true },
      notes
    })

    await page.goto('http://127.0.0.1:' + server.httpServer.address().port)

    const rail = page.locator('.note-tabs').first()
    const list = rail.locator('.note-tabs-list')
    const tabs = rail.locator('.note-tab')
    await tabs.nth(11).waitFor()
    assert.equal(await tabs.count(), 12)
    assert.equal(await tabs.first().getAttribute('aria-current'), 'true')

    // 1. Overflow & vertical scrolling (down arrow, drag-scroll, wheel, up arrow).
    const dims = await list.evaluate(el => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }))
    assert.ok(dims.scrollHeight > dims.clientHeight, '12 个标签时应可上下滚动')
    await rail.locator('.note-tabs-arrow.down').waitFor()

    const listBox = await list.boundingBox()
    await page.mouse.move(listBox.x + listBox.width / 2, listBox.y + listBox.height - 20)
    await page.mouse.down()
    await page.mouse.move(listBox.x + listBox.width / 2, listBox.y + 20, { steps: 8 })
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelector('.note-tabs-list').scrollTop > 40)
    await rail.locator('.note-tabs-arrow.up').waitFor()
    assert.equal(await page.locator('.mini-window').count(), 1, '上下滑动标签不应误触切换便签')

    const beforeUp = await list.evaluate(el => el.scrollTop)
    await rail.locator('.note-tabs-arrow.up').click()
    await page.waitForFunction(prev => document.querySelector('.note-tabs-list').scrollTop < prev - 40, beforeUp)
    await list.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })

    // 2. Hover quick action pill -> pick color, verify saved & reload preserves it.
    await tabs.first().hover()
    const quick = page.locator('.note-tab-quick')
    await quick.waitFor()
    await quick.getByRole('button', { name: /选择标签颜色/ }).click()
    const menu = page.locator('.tab-menu')
    await menu.waitFor()
    await menu.getByRole('button', { name: '晴空', exact: true }).click()
    await menu.waitFor({ state: 'detached' })
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].tabColor === 'sky')
    assert.equal(await tabs.first().getAttribute('data-color'), 'sky')

    // 3. Right-click tab -> reset color to paper default.
    await tabs.first().click({ button: 'right' })
    await menu.waitFor()
    await menu.getByRole('button', { name: '恢复跟随纸张颜色' }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].tabColor === null)
    assert.equal(await tabs.first().getAttribute('data-color'), 'sun')

    // 4. Click another tab -> switches page IN PLACE (still 1 window at the same rect).
    const beforeSwitchBox = await page.locator('.mini-window').first().boundingBox()
    await tabs.nth(2).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).front === 'n-3')
    assert.equal(await page.locator('.mini-window').count(), 1, '切换标签不应弹出独立窗口')
    assert.equal(await page.locator('.paper-heading textarea').inputValue(), '便签 3')
    assert.equal(await tabs.nth(2).getAttribute('aria-current'), 'true')
    assert.deepEqual(await page.locator('.mini-window').first().boundingBox(), beforeSwitchBox, '切换标签时窗口位置和大小应保持不变')

    // 5. Click "+" in left rail AND "+" in top bar -> creates new page and switches IN PLACE.
    await rail.locator('.note-tab-add').click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes.length === 13)
    assert.equal(await page.locator('.mini-window').count(), 1, '左侧新建标签不应弹出独立窗口')
    assert.equal(await tabs.count(), 13)
    assert.equal(await tabs.nth(12).getAttribute('aria-current'), 'true')
    assert.deepEqual(await page.locator('.mini-window').first().boundingBox(), beforeSwitchBox)

    await page.locator('.mini-top [aria-label="新建便签"]').click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes.length === 14)
    assert.equal(await page.locator('.mini-window').count(), 1, '顶栏新建便签不应弹出独立窗口')
    assert.equal(await tabs.count(), 14)
    assert.equal(await tabs.nth(13).getAttribute('aria-current'), 'true')
    assert.deepEqual(await page.locator('.mini-window').first().boundingBox(), beforeSwitchBox)

    // 6. Delete the currently active tab -> switches cleanly to neighbor tab, Undo switches back.
    const activeId = await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).front)
    await tabs.nth(13).click({ button: 'right' })
    await menu.waitFor()
    await menu.getByRole('button', { name: '删除这张便签' }).click()
    await page.waitForFunction(id => {
      const s = JSON.parse(localStorage.getItem('sticky-v1'))
      return s.notes.find(n => n.id === id)?.deleted === true && s.front !== id && !!s.front
    }, activeId)
    assert.equal(await page.locator('.mini-window').count(), 1, '删除当前页后应切换到相邻标签')
    assert.equal(await tabs.count(), 13)
    await page.locator('.toast').getByRole('button', { name: '撤销' }).click()
    await page.waitForFunction(id => {
      const s = JSON.parse(localStorage.getItem('sticky-v1'))
      return s.notes.find(n => n.id === id)?.deleted === false && s.front === id
    }, activeId)
    assert.equal(await tabs.count(), 14)

    // Switch back to Tab 1 and test deleting an inactive tab via hover quick action + Undo.
    await list.evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
    await tabs.first().click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).front === 'n-1')
    await tabs.nth(3).hover()
    await quick.waitFor()
    await quick.getByRole('button', { name: /删除便签/ }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[3].deleted === true)
    assert.equal(await tabs.count(), 13)
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).front), 'n-1')
    await page.locator('.toast').getByRole('button', { name: '撤销' }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[3].deleted === false)
    assert.equal(await tabs.count(), 14)

    // 7. Dock to top edge in tabbed mode -> clicking "+" or another tab stays top-docked & expanded at the same position.
    await page.locator('.mini-top [data-dock="top"]').click()
    const topTrigger = page.locator('.top-dock-trigger')
    await topTrigger.waitFor()
    const triggerBox = await topTrigger.boundingBox()
    await page.mouse.move(triggerBox.x + triggerBox.width / 2, 6)
    await page.locator('.mini-window .note-tabs .note-tab').first().waitFor()
    const topBox = await page.locator('.mini-window').first().boundingBox()
    const beforeTopCount = await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).notes.length)
    await page.locator('.note-tabs .note-tab-add').click()
    await page.waitForFunction(n => JSON.parse(localStorage.getItem('sticky-v1')).notes.length === n + 1, beforeTopCount)
    assert.equal(await page.locator('.mini-window').count(), 1, '顶部收纳时新建便签应保持单窗展开')
    assert.equal(await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('sticky-v1'))
      const active = s.notes.at(-1)
      return !s.front && active.hidden === 'top' && !active.archived
    }), true, '顶部收纳时新建便签应保持顶部自动隐藏状态')
    assert.deepEqual(await page.locator('.mini-window').first().boundingBox(), topBox, '顶部收纳时新建便签窗口位置和大小不能变动')

    await page.locator('.note-tabs-list').evaluate(el => { el.scrollTop = 0; el.dispatchEvent(new Event('scroll')) })
    await page.locator('.note-tabs .note-tab').first().click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].hidden === 'top')
    assert.equal(await page.locator('.paper-heading textarea').inputValue(), '日常提醒')
    assert.equal(await page.locator('.note-tabs .note-tab').first().getAttribute('data-away'), null, '当前顶部展开的标签不应半透明变暗')
    assert.deepEqual(await page.locator('.mini-window').first().boundingBox(), topBox, '顶部收纳时切换标签位置不能变动')

    // Un-dock back to normal desktop before testing Settings toggle.
    await page.locator('.mini-top [data-dock="top"]').click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).front === 'n-1')

    // 8. Toggle optional feature OFF -> restores multi-window mode; toggling back ON collapses to single window.
    const card = page.locator('.mini-window .sheet').first()
    await card.hover()
    await card.getByRole('button', { name: '打开菜单', exact: true }).click()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    const settings = page.locator('.preferences')
    const toggle = settings.getByRole('switch', { name: '左侧索引标签' })
    assert.equal(await toggle.getAttribute('aria-checked'), 'true')
    await toggle.click()
    await settings.getByRole('button', { name: '保存设置', exact: true }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).settings.leftTabs === false)
    assert.equal(await page.locator('.note-tabs').count(), 0)
    assert.equal(await page.locator('.mini-window').count(), 1, '关闭开关时不应一次性弹出全部历史标签')

    await page.locator('.mini-top [aria-label="新建便签"]').click()
    await page.waitForFunction(() => document.querySelectorAll('.mini-window').length === 2)

    await page.reload()
    assert.equal(await page.locator('.note-tabs').count(), 0)
    assert.equal(await page.locator('.mini-window').count(), 2, '关闭开关后应保留多窗口模式')

    await card.hover()
    await card.getByRole('button', { name: '打开菜单', exact: true }).click()
    await page.getByRole('button', { name: '设置', exact: true }).click()
    await settings.getByRole('switch', { name: '左侧索引标签' }).click()
    await settings.getByRole('button', { name: '保存设置', exact: true }).click()
    await page.locator('.note-tabs .note-tab').first().waitFor()
    assert.equal(await page.locator('.mini-window').count(), 1, '重新开启左侧索引标签后应收拢为单窗口')

    console.log('左侧索引标签（单窗原地切换与新建、颜色选择、多标签上下滑动与箭头、删除切换与撤销、开关切换单/多窗口）测试通过')
  } finally {
    await browser?.close()
    await server.close()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
