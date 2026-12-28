// Run from desktop after npm run build. Uses a fresh browser profile and a local Vite preview.
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')

const button = (scope, name) => scope.getByRole('button', { name, exact: true })

async function checkCorners(card) {
  const layout = await card.evaluate(sheet => {
    const box = el => el.getBoundingClientRect()
    const paper = box(sheet)
    const add = box(sheet.querySelector('.mini-top [aria-label="新建便签"]'))
    const actions = [...sheet.querySelectorAll('.mini-top .note-window-actions button')]
    const obstacles = [...sheet.querySelectorAll('.mini-date, .lock .fastener'), ...actions]
    const buttons = [...sheet.querySelectorAll('button:not(.decal, .decal-handle)')]
    const bottomLeft = buttons.filter(el => {
      const r = box(el)
      return r.left >= paper.left && r.left < paper.left + paper.width / 3 &&
        r.bottom <= paper.bottom && r.top > paper.bottom - paper.height / 4
    })
    const blocked = actions.filter(el => {
      const r = box(el)
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (!el.contains(hit) || r.left < paper.left || r.right > add.left ||
        r.top < paper.top || r.bottom > paper.top + paper.height / 4) return true
      return obstacles.some(other => {
        const o = box(other)
        return el !== other && r.right > o.left && r.left < o.right && r.bottom > o.top && r.top < o.bottom
      })
    }).map(el => sheet.className + ' ' + el.getAttribute('aria-label'))
    return {
      bottomLeft: bottomLeft.map(el => el.getAttribute('aria-label')),
      count: actions.length, blocked,
      right: actions.some(el => box(el).right > paper.left + paper.width * 2 / 3)
    }
  })
  assert.deepEqual(layout, { bottomLeft: ['飘雪'], count: 3, blocked: [], right: true })
}

async function checkBelowToolbar(page, card, popup) {
  await popup.waitFor()
  const [paper, tools, panel] = await Promise.all([card.boundingBox(), card.locator('.tools').boundingBox(), popup.boundingBox()])
  assert.ok(panel.y >= paper.y + paper.height, '面板不能遮挡纸面')
  assert.ok(panel.y >= tools.y + tools.height, '面板应在工具栏下方')
  assert.ok(Math.abs(panel.x + panel.width / 2 - tools.x - tools.width / 2) < 1, '面板应与工具栏居中对齐')
  assert.ok(panel.y + panel.height <= page.viewportSize().height, '面板不能越过屏幕底边')
}

async function switchPaper(page, card) {
  const { papers } = await import('../src/model.js')
  await card.hover()
  await button(card, '样式').click()
  const popup = page.locator('.paper-pop[data-popup="style"]')
  await checkBelowToolbar(page, card, popup)
  assert.equal(await popup.getByRole('button', { name: /^(应用|取消)$/ }).count(), 0)
  const styles = Object.keys(papers).filter(key => key !== 'butter')
  for (const style of [...styles, 'butter']) {
    const swatch = button(popup, papers[style])
    await swatch.click()
    await page.waitForFunction(key => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].style === key, style)
    assert.equal(await swatch.getAttribute('aria-pressed'), 'true')
    assert.equal(await popup.locator('.swatch[aria-pressed="true"]').count(), 1)
    assert.ok(await card.evaluate((sheet, key) => sheet.classList.contains(key), style), papers[style])
    await checkCorners(card)
  }
  await button(popup, '关闭').click()
  await popup.waitFor({ state: 'detached' })
}

async function switchFont(page) {
  // Reuse the bottom-right note from stickerLayers, leaving room to center the panel.
  const { width, height } = page.viewportSize()
  await page.setViewportSize({ width: width + 64, height })
  await page.mouse.click(10, 10) // Leave sticker editing.
  const card = page.locator('.mini-window .sheet').first()
  await card.hover()
  const original = await card.boundingBox()
  await button(card, '样式').click()
  await checkBelowToolbar(page, card, page.locator('.paper-pop[data-popup="style"]'))
  // Switching tools must not move the target out from under the pointer.
  await button(card, '字体和字号').click()
  const popup = page.locator('.paper-pop[data-popup="font"]')
  await checkBelowToolbar(page, card, popup)
  assert.ok((await card.boundingBox()).y < original.y, '底部便签应为字体面板让出空间')
  const trigger = popup.getByRole('combobox', { name: '单张字体' })
  await trigger.click()
  const list = popup.getByRole('listbox', { name: '单张字体' })
  await page.waitForFunction(el => el.getBoundingClientRect().bottom <= innerHeight, await list.elementHandle())
  await checkBelowToolbar(page, card, popup)
  await checkBelowToolbar(page, card, list)
  await list.getByRole('option', { name: '悠哉字体' }).click()
  await button(popup, '增大字号').click()
  await page.waitForFunction(() => {
    const note = JSON.parse(localStorage.getItem('sticky-v1')).notes[0]
    return note.font === 'yozai' && note.fontSize === 21
  })
  await trigger.click()
  await list.getByRole('option', { name: '跟随设置' }).click()
  await button(popup, '跟随默认字号').click()
  await page.waitForFunction(() => {
    const note = JSON.parse(localStorage.getItem('sticky-v1')).notes[0]
    return note.font == null && note.fontSize == null
  })
  await button(popup, '关闭').click()
  await popup.waitFor({ state: 'detached' })
  assert.deepEqual(await card.boundingBox(), original, '关闭字体面板后应恢复便签原位置和大小')
  await card.hover()
  await button(card, '贴纸').click()
  const stickers = page.locator('.paper-pop[data-popup="stickers"]')
  await stickers.waitFor()
  assert.deepEqual(await card.boundingBox(), original, '底部便签打开贴纸时不能上跳')
  const panel = await stickers.boundingBox()
  assert.ok(panel.x + panel.width <= original.x, '右下角便签应在左侧展开贴纸')
  await page.keyboard.press('Escape')
  await stickers.waitFor({ state: 'detached' })
  assert.deepEqual(await card.boundingBox(), original, '关闭贴纸后便签应保持原位')
}

async function toggleSnow(card, enabled) {
  await card.hover()
  const toggle = card.locator('button.snow-toggle')
  assert.equal(await toggle.getAttribute('aria-pressed'), String(!enabled))
  await toggle.click()
  await card.locator(`button.snow-toggle[aria-pressed="${enabled}"]`).waitFor()
  if (enabled) {
    await card.locator('.snow-cap').waitFor()
    await card.locator('.snow-fall').waitFor({ state: 'attached' })
    const particles = card.locator('.snow-particle:visible')
    const wide = (await card.boundingBox()).width > 420
    assert.equal(await particles.count(), wide ? 36 : 26)
    const sizes = await particles.locator('svg').evaluateAll(flakes => flakes.map(f => f.clientWidth))
    assert.equal(sizes.length, wide ? 9 : 7)
    assert.ok(Math.max(...sizes) <= 24, '最大雪花不超过 24 像素')
    assert.ok(new Set(sizes).size >= 3 && Math.max(...sizes) >= 2 * Math.min(...sizes), '雪花应有明显的大小变化')
    const durations = await particles.evaluateAll(items => items.map(el =>
      el.getAnimations().find(a => a.animationName === 'note-snowfall').effect.getTiming().duration))
    assert.ok(new Set(durations).size > 1 && durations.every(ms => ms >= 8000 && ms <= 14000), '雪花应慢速错落飘下')
    const ground = await card.locator('.snow-ground svg').evaluate(bank => {
      const paper = bank.closest('.sheet')
      const edge = paper.getBoundingClientRect().bottom
      const animation = bank.getAnimations().find(a => a.animationName === 'snow-gather')
      animation.pause()
      const depths = [0, .3, 1].map(phase => {
        animation.currentTime = animation.effect.getTiming().duration * phase
        return edge - bank.querySelector('path').getBoundingClientRect().top
      })
      const controls = [...paper.querySelectorAll('.snow-toggle,.mini-grab,.mini-resize')]
      const clickable = controls.filter(el => {
        const r = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(r.left+r.width/2, r.bottom-2))
      }).length
      return { depths, clickable }
    })
    const [start, middle, full] = ground.depths
    assert.ok(start <= 0 && middle > 0 && full > middle && full <= 14, '底边应逐渐积起薄雪')
    assert.equal(ground.clickable, 3, '积雪不能挡住开关、拖动和缩放')
    await checkCorners(card)
  } else {
    await card.locator('.note-snow, .snow-fall, .snow-cap, .snow-ground, .sticker-snow').first().waitFor({ state: 'detached' })
  }
}

async function layerScarf(page, card, scarf) {
  // Drag the front band down to Santa. His face should remain accessible in the opening.
  const point = (svg, y) => svg.evaluate((el, y) => {
    const p = new DOMPoint(56, y).matrixTransform(el.getScreenCTM())
    return { x: p.x, y: p.y, hit: document.elementFromPoint(p.x, p.y)?.closest('.decal')?.dataset.type }
  }, y)
  const from = await point(scarf, 51)
  assert.equal(from.hit, 'santa-scarf')
  const to = await point(card.locator('[data-type="santa"] > .doodle-sticker'), 87)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 6 })
  await page.mouse.up()
  const opening = await point(scarf, 26)
  assert.equal(opening.hit, 'santa')
  await page.mouse.click(opening.x, opening.y)
  await card.locator('.decal.editing[data-type="santa"]').waitFor()
  assert.equal((await point(card.locator('[data-type="santa-scarf"] > .doodle-sticker'), 51)).hit, 'santa-scarf')
}

async function stickers(page, card) {
  const { stickerGroups } = await import('../src/stickers.js')
  const group = stickerGroups.find(g => g.id === 'christmas')
  const types = group.items.map(item => item.id)
  assert.deepEqual([...types].sort(), ['apple', 'christmas-tree', 'gift', 'santa', 'santa-hat', 'santa-scarf'])
  for (const item of group.items) {
    await card.hover()
    const original = await card.boundingBox()
    await button(card, '贴纸').click()
    if (item.id === 'santa') {
      const picker = page.locator('.paper-pop[data-popup="stickers"]')
      await picker.waitFor()
      const [paper, panel] = await Promise.all([card.boundingBox(), picker.boundingBox()])
      assert.deepEqual(paper, original, '打开贴纸时应保持原位置和大小')
      assert.ok(panel.y >= paper.y + paper.height, '贴纸面板应在纸张下方')
      await button(page.locator('.sticker-groups'), '锅小酥').click()
      assert.equal(await page.locator('.paper-pop .pop-title').innerText(), '贴纸')
      assert.equal(await page.locator('.choose-sticker[data-group="guo"] button').count(), 6)
    }
    await button(page.locator('.sticker-groups'), '圣诞节').click()
    const grid = page.locator('.choose-sticker[data-group="christmas"]')
    await button(grid, item.label).click()
    const art = card.locator('.decal.editing').getByRole('img', { name: item.label, exact: true })
    await art.waitFor()
    assert.ok(await art.evaluate(svg => svg.getBBox().width > 0), '贴纸缺少图案 ' + item.label)
    const whiteBorder = await art.evaluate(svg => [...svg.querySelectorAll('path')].some(path => {
      const { stroke, strokeWidth } = getComputedStyle(path)
      return stroke === 'rgb(255, 255, 255)' && parseFloat(strokeWidth) >= 8
    }))
    assert.equal(whiteBorder, false, item.label + ' 不应有白色外边')
    if (item.id === 'santa-scarf') await layerScarf(page, card, art)
    await button(card, '完成').click()
  }
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].stickers.length === 6)
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0])
  assert.deepEqual(saved.stickers.map(s => s.type), types)
}

async function checkStickerSnow(card, count) {
  const covered = card.locator('.decal:has(.sticker-snow path[d^="M"])')
  await covered.nth(count - 1).waitFor({ state: 'attached' })
  const caps = card.locator('.decal .sticker-snow')
  assert.equal(await caps.count(), count)
  assert.ok(await caps.evaluateAll(items => items.every(el =>
    el.getAttribute('aria-hidden') === 'true' && getComputedStyle(el).pointerEvents === 'none')))
}

async function checkStickerSelection(card) {
  const outlines = await card.evaluate(sheet =>
    ['.decal.editing', '.decal-frame'].map(selector => getComputedStyle(sheet.querySelector(selector)).outlineStyle))
  assert.deepEqual(outlines, ['none', 'dashed'], '贴纸没有实线焦点框，保留虚线操作框')
}

async function stickerControls(page) {
  await page.reload()
  const card = page.locator('.mini-window .sheet').nth(1)
  const stickers = card.locator('.decal')
  const rotate = card.getByRole('slider', {name:'旋转贴纸'})
  const resize = card.getByRole('slider', {name:'缩放贴纸'})
  const remove = button(card, '删除贴纸')
  const center = async locator => {
    const r = await locator.boundingBox()
    return {x:r.x+r.width/2, y:r.y+r.height/2}
  }
  async function corners() {
    const {x,y} = await center(card.locator('.decal.editing'))
    const a = await center(rotate), b = await center(remove), c = await center(resize)
    assert.ok(a.x < x && a.y > y && b.x > x && b.y < y && c.x > x && c.y > y)
    assert.ok(Math.abs(a.y-c.y) < 1 && Math.abs(b.x-c.x) < 1)
    assert.ok(c.x-a.x >= 23 && c.y-b.y >= 23, '贴纸角标不能重叠')
    for (const handle of [rotate, remove, resize]) await handle.click({trial:true})
  }
  await stickers.first().click()
  await checkStickerSelection(card)
  const other = await stickers.last().getAttribute('data-type')
  await corners()
  const initial = Number(await rotate.getAttribute('aria-valuenow'))
  await rotate.click()
  assert.equal(Number(await rotate.getAttribute('aria-valuenow')), initial-15)
  const from = await center(rotate)
  const pivot = await center(stickers.first())
  await page.mouse.move(from.x,from.y)
  await page.mouse.down()
  await page.mouse.move(2*pivot.x-from.x,2*pivot.y-from.y,{steps:6})
  await page.mouse.up()
  assert.ok(Math.abs(Math.abs(Number(await rotate.getAttribute('aria-valuenow'))-(initial-15))-180)<=2)
  await corners()
  await resize.press('Home')
  assert.equal(await resize.getAttribute('aria-valuenow'),'32')
  await corners()
  const paper = await card.boundingBox()
  await page.mouse.move(pivot.x,pivot.y)
  await page.mouse.down()
  await page.mouse.move(paper.x+paper.width,paper.y+paper.height,{steps:5})
  await page.mouse.up()
  await corners()
  await remove.click()
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[1].stickers.length===1)
  assert.equal(await stickers.count(),1)
  assert.equal(await stickers.first().getAttribute('data-type'),other)
  assert.equal(await card.locator('.decal-handle').count(),0)
}

async function stickerLayers(page) {
  // Partially overlap three stickers near the viewport edge, leaving Santa's right side exposed.
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('sticky-v1'))
    const note = state.notes[0]
    note.browserRect = { left: innerWidth - 288, top: innerHeight - 252, width: 288, height: 252 }
    note.stickers = ['apple', 'gift', 'santa'].map((type, i) =>
      ({ id: type, type, x: 50 + i * 10, y: 60, angle: 0, size: 125 }))
    localStorage.setItem('sticky-v1', JSON.stringify(state))
  })
  await page.reload()
  const card = page.locator('.mini-window .sheet').first()
  const menu = page.locator('.paper-pop[data-popup="layers"]')
  const item = name => menu.getByRole('menuitem', {name, exact: true})
  async function open() {
    await card.locator('.decal[data-type="santa"]').click({button:'right', position:{x:72, y:42}})
    await menu.waitFor()
    assert.equal(await page.locator('.paper-pop[data-popup="more"]').count(), 0)
    assert.ok(await menu.evaluate(el => {
      const r = el.getBoundingClientRect()
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    }))
  }
  async function checkOrder(expected) {
    await menu.waitFor({state:'detached'})
    const gift = card.locator('.decal[data-type="gift"]')
    const hit = await gift.evaluate(el => {
      const r = el.getBoundingClientRect()
      return document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)?.closest('.decal')?.dataset.type
    })
    assert.equal(hit, expected.at(-1))
    assert.deepEqual(await card.locator('.decal').evaluateAll(els => els.map(el => el.dataset.type)), expected)
  }
  await open()
  assert.ok(await item('上移一层').isDisabled() && await item('置于顶层').isDisabled())
  await page.keyboard.press('Escape')
  await checkOrder(['apple','gift','santa'])
  await checkStickerSelection(card)
  await open()
  await page.mouse.click(10, 10)
  await checkOrder(['apple','gift','santa'])
  for (const [action, order] of [
    ['下移一层', ['apple','santa','gift']],
    ['上移一层', ['apple','gift','santa']],
    ['置于底层', ['santa','apple','gift']],
    ['置于顶层', ['apple','gift','santa']]
  ]) {
    await open()
    if (action === '置于顶层') assert.ok(await item('下移一层').isDisabled() && await item('置于底层').isDisabled())
    await item(action).click()
    await checkOrder(order)
    if (action === '置于底层') {
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes[0].stickers[0].type === 'santa')
      await page.reload()
      await checkOrder(order)
    }
  }
}

async function reminder(page, card) {
  await card.hover()
  await button(card, '打开菜单').click()
  await button(card, '设置').click()
  const settings = page.locator('.preferences')
  await button(settings, '提醒角色').click()
  await button(settings, '圣诞老人').click()
  for (const motion of [true, false]) {
    if (!motion) await settings.getByRole('switch', { name: '提醒动效' }).click()
    await button(settings, '预览提醒').click()
    const preview = settings.locator('.doodle-reminder[data-character="santa"]')
    await preview.locator('svg.santa-scene').waitFor()
    assert.equal(await preview.evaluate(el => el.classList.contains('doodle-play')), motion)
    const animation = await preview.locator('.santa-wave').first().evaluate(el => getComputedStyle(el).animationName)
    assert.equal(animation !== 'none', motion)
    await button(preview, '关闭提醒').click()
  }
  await button(settings, '保存设置').click()
  await page.waitForFunction(() => {
    const { settings } = JSON.parse(localStorage.getItem('sticky-v1'))
    return settings.character === 'santa' && settings.animate === false
  })
}

async function checkOceanMotion(page, scene, id) {
  const moon = id === 'moon'
  await scene.locator(moon ? '.moon-ship' : '.dance-body').waitFor()
  const sample = reduced => scene.evaluate(async (root, {moon, reduced}) => {
    // Let a media-query change reach the live preview before taking its baseline.
    await new Promise(requestAnimationFrame)
    const actor = root.querySelector(moon ? '.moon-ship' : '.dance-body')
    const parts = [...root.querySelectorAll(moon ? '.moon-crest' : '.dance-arm, .dance-fin, .dance-head')]
    if (moon ? !parts.length : parts.length !== 5) throw Error('缺少海浪、鱼鳍或头部')
    const pose = () => moon
      ? [actor.getAttribute('transform'), parts[0].getAttribute('d')]
      : [actor, ...parts].map(part => getComputedStyle(part).transform)
    // Use SVG coordinates so the result is independent of window width and DPI.
    const shipX = () => Array.from(actor.transform.baseVal).find(t => t.type === SVGTransform.SVG_TRANSFORM_TRANSLATE)?.matrix.e
    const start = pose()
    const startX = moon && shipX()
    const until = performance.now() + (reduced ? 250 : 3000)
    do {
      await new Promise(requestAnimationFrame)
      const now = pose()
      if (reduced) {
        if (now.some((value, i) => value !== start[i])) return false
      } else if (moon ? shipX() < startX - 5 && now[1] !== start[1] : now.every((value, i) => value !== start[i])) {
        return true
      }
    } while (performance.now() < until)
    if (!reduced) return false
    const a = (moon ? actor : root.querySelector('.dance-head svg')).getBoundingClientRect(), s = root.getBoundingClientRect()
    return getComputedStyle(actor).opacity !== '0' && getComputedStyle(actor).visibility === 'visible' &&
      Math.min(a.right, s.right, innerWidth) > Math.max(a.left, s.left, 0) &&
      Math.min(a.bottom, s.bottom, innerHeight) > Math.max(a.top, s.top, 0)
  }, {moon, reduced})
  assert.ok(await sample(false), moon ? '船应向左航行，浪峰应起伏' : '愣愣鱼的身体、头、肩和两侧鳍尖应分别摆动')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  try {
    assert.ok(await sample(true), '减少动态效果时角色应留在画面中，主体和轮廓均静止')
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
}

async function oceanThemes(page) {
  const { stickerGroups, stickersById } = await import('../src/stickers.js')
  // A minimum-size window with just enough room for one row below the toolbar.
  await page.setViewportSize({ width: 288, height: 460 })
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem('sticky-v1'))
    state.notes = [{ ...state.notes[0], stickers: [], browserRect: { left: 0, top: 0, width: 288, height: 252 } }]
    state.front = state.notes[0].id
    state.settings.animate = true
    localStorage.setItem('sticky-v1', JSON.stringify(state))
  })
  await page.reload()
  const card = page.locator('.mini-window .sheet')
  const picker = page.locator('.paper-pop[data-popup="stickers"]')
  const groups = picker.locator('.sticker-groups')
  const themes = [['bikini', '比奇堡家族', 'bikini-sardines'], ['moon', '月光引航', 'moon-wave']]
  await card.hover()
  await button(card, '贴纸').click()
  await checkBelowToolbar(page, card, picker)
  for (const group of stickerGroups) {
    await button(groups, group.label).click()
    const choices = picker.locator(`.choose-sticker[data-group="${group.id}"] button`)
    assert.equal(await choices.count(), group.items.length)
    await choices.last().click({ trial: true })
  }
  await page.keyboard.press('Escape')
  for (const [, name, type] of themes) {
    await card.hover()
    await button(card, '贴纸').click()
    await button(groups, name).click()
    await button(picker, stickersById.get(type).label).click()
    await card.locator(`.decal.editing[data-type="${type}"] .doodle-sticker`).waitFor()
    await button(card, '完成').click()
  }
  await toggleSnow(card, true)
  await checkStickerSnow(card, themes.length)
  await page.setViewportSize({ width: 440, height: 580 })
  const settings = page.locator('.preferences')
  for (const [id, name] of themes) {
    await card.hover()
    await button(card, '打开菜单').click()
    await button(card, '设置').click()
    await button(settings, '提醒角色').click()
    await button(settings, name).click()
    await button(settings, '预览提醒').click()
    const preview = settings.locator(`.doodle-reminder[data-character="${id}"]`)
    await checkOceanMotion(page, preview.locator(`.${id}-scene`), id)
    await button(preview, '关闭提醒').click()
    await button(settings, '保存设置').click()
    await page.waitForFunction(value => JSON.parse(localStorage.getItem('sticky-v1')).settings.character === value, id)
    await page.reload()
    await checkStickerSnow(card, themes.length)
    assert.deepEqual(await card.locator('.decal').evaluateAll(els => els.map(el => el.dataset.type)), themes.map(t => t[2]))
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('sticky-v1')).settings.character), id)
  }
}

async function exercise(page) {
  const cards = page.locator('.mini-window .sheet')
  const small = cards.first()
  const large = cards.nth(1)
  await large.waitFor()
  assert.equal(await page.locator('.note-snow').count(), 0)
  await toggleSnow(small, true)
  await switchPaper(page, small)
  assert.equal(await large.locator('.note-snow').count(), 0)
  // Snow must not intercept normal input or affect the other sheet.
  await small.locator('.paper-body').click()
  await page.keyboard.insertText('平安夜')
  await page.waitForFunction(() => {
    const [a, b] = JSON.parse(localStorage.getItem('sticky-v1')).notes
    return a.snow && a.text === '平安夜' && !b.snow
  })
  await page.reload()
  await small.locator('.snow-cap').waitFor()
  await toggleSnow(large, true)
  await toggleSnow(small, false)
  await large.locator('.snow-cap').waitFor()
  await stickers(page, small)
  await toggleSnow(small, true)
  await checkStickerSnow(small, 6)
  // Wait for an actual landing and growth of the existing contour, not a timer.
  const edge = await small.locator('.sticker-snow path').first().elementHandle()
  const start = await edge.getAttribute('d')
  await small.locator('.snow-particle[data-landed]').first().waitFor({state:'attached', timeout:16000})
  await page.waitForFunction(({edge, start}) => edge.getAttribute('d') !== start, {edge, start})
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await small.locator('.snow-particle[data-landed]').first().waitFor({state:'detached'})
  assert.ok(await edge.evaluate(path => path.getBBox().height > 0))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await toggleSnow(small, false)
  // Unlike the Christmas SVGs, these two stickers come from separate sprite sheets.
  for (const [group, name] of [['果冻', '果冻 · 趴趴睡'], ['锅小酥', '锅小酥 · 打招呼']]) {
    await large.hover()
    await button(large, '贴纸').click()
    await button(page.locator('.sticker-groups'), group).click()
    await button(page.locator('.choose-sticker'), name).click()
    await button(large, '完成').click()
  }
  await checkStickerSnow(large, 2)
  await reminder(page, large)
  await page.reload()
  await large.locator('.snow-cap').waitFor()
  await checkStickerSnow(large, 2)
  assert.equal(await small.locator('.note-snow').count(), 0)
  assert.equal(await small.locator('.decal').count(), 6)
  assert.equal(await small.locator('.paper-body').inputValue(), '平安夜')
  await toggleSnow(large, false)
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('sticky-v1')).notes.every(n => !n.snow))
  await large.hover()
  await button(large, '打开菜单').click()
  await button(large, '设置').click()
  const settings = page.locator('.preferences')
  await button(settings, '提醒角色').click()
  assert.equal(await button(settings, '圣诞老人').getAttribute('aria-pressed'), 'true')
}

async function run() {
  const { preview } = await import('vite')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  let browser
  try {
    const channel = process.env.STICKY_BROWSER || (process.platform === 'win32' ? 'msedge' : 'chrome')
    browser = await chromium.launch({ channel, headless: true })
    const page = await browser.newPage({ viewport: { width: 1024, height: 720 }, reducedMotion: 'no-preference' })
    page.setDefaultTimeout(8000)
    const note = { title: '', text: '', stickers: [], checks: null }
    await page.addInitScript(state => {
      if (!localStorage.getItem('sticky-v1')) localStorage.setItem('sticky-v1', JSON.stringify(state))
    }, {
      version: 1, front: 'small', books: [], planner: { tasks: [], events: [] },
      settings: { font: 'system', size: 26, opacity: 95, paper: 'butter', animate: true, character: 'orange', leftTabs: false },
      notes: [
        { ...note, id: 'small', style: 'butter', browserRect: { left: 72, top: 80, width: 288, height: 252 } },
        { ...note, id: 'large', style: 'grid', browserRect: { left: 440, top: 60, width: 480, height: 376 } }
      ]
    })
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port)
    await exercise(page)
    await stickerControls(page)
    await stickerLayers(page)
    await switchFont(page)
    await oceanThemes(page)
    console.log('便签按钮位置、纸张即时保存、字体和字号、独立飘雪、贴纸积雪、贴纸层级、清除积雪、圣诞节、比奇堡家族、月光引航的贴纸与提醒和重新加载测试通过')
  } finally {
    await browser?.close()
    await server.close()
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
