import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import support from '../electron/support.cjs'
import { edgeHeight, topEdges } from '../electron/topEdges.mjs'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticky-native-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 }))
  return dir
}

test('便签数据损坏时，只从有效的备份恢复', t => {
  const file = path.join(fixture(t), 'studio.json')
  const initial = support.jsonStore(file)
  assert.equal(initial.read(), null)
  initial.write({ v: 1 })
  initial.write({ v: 2 })
  assert.deepEqual(support.jsonStore(file).read(), { v: 2 })
  fs.writeFileSync(file, '{')
  const restored = support.jsonStore(file)
  assert.deepEqual(restored.read(), { v: 1 })
  restored.write({ v: 3 })
  assert.deepEqual(JSON.parse(fs.readFileSync(file + '.bak', 'utf8')), { v: 1 })
  fs.writeFileSync(file, '{')
  fs.writeFileSync(file + '.bak', '{')
  const unreadable = support.jsonStore(file)
  assert.throws(() => unreadable.read())
  assert.throws(() => unreadable.write({ v: 4 }))
  assert.equal(fs.readFileSync(file, 'utf8'), '{')
})

test('能解析但缺少必要字段的主文件会让应用读取正确的备份', t => {
  const file = path.join(fixture(t), 'studio.json')
  const valid = {
    notes: [{ id: 'n', title: '', text: '便签', stickers: [] }],
    settings: {}, books: [], planner: { events: [], tasks: [] }
  }
  fs.writeFileSync(file + '.bak', JSON.stringify(valid))
  for (const invalid of [
    {}, { ...valid, notes: [{}] }, { ...valid, books: [null] },
    { ...valid, planner: { events: [], tasks: {} } }
  ]) {
    fs.writeFileSync(file, JSON.stringify(invalid))
    const store = support.jsonStore(file, support.validStudio)
    assert.deepEqual(store.read(), valid)
    assert.throws(() => store.write(invalid))
    store.write(valid)
    assert.deepEqual(JSON.parse(fs.readFileSync(file + '.bak', 'utf8')), valid)
  }
  assert.equal(support.validGeometry({ n: { x: -6, y: 0, width: 360, height: 300 } }), true)
  assert.equal(support.validGeometry({ n: { x: 'invalid', y: 0, width: 360, height: -3 } }), false)
})

test('工作区支持负坐标，屏幕断开后仍能看见便签并在左右贴边', () => {
  const area = { x: -1024, y: 32, width: 1024, height: 640 }
  const left = support.fit({ x: -2000, y: -1, width: 180, height: 170 }, area)
  const right = support.fit({ x: 1300, y: 848, width: 350, height: 900 }, area)
  assert.deepEqual(left, { x: -1024, y: 32, width: 260, height: 200 })
  assert.deepEqual(right, { x: -350, y: 32, width: 350, height: 640 })
  assert.equal(support.sideAt(left, area, 6), 'left')
  assert.equal(support.sideAt(right, area, 6), 'right')
  assert.equal(support.sideAt({ ...left, x: -940 }, area, 6), 'top')
  assert.equal(support.sideAt({ ...left, x: -940, y: 52 }, area, 6), null)
})

test('桌面便签优先分开摆放，取回时避开占用原位置的新便签', () => {
  const area = { x: -1440, y: 24, width: 1440, height: 900 }
  const size = { width: 328, height: 324 }
  const placed = []
  for (let i = 0; i < 6; i++) {
    const next = support.placeNote(area, placed, size, i === 2 ? placed[0] : undefined)
    for (const old of placed) {
      assert.ok(Math.abs(old.x - next.x) >= next.width || Math.abs(old.y - next.y) >= next.height)
    }
    placed.push(next)
  }
  const saved = placed.pop()
  assert.deepEqual(support.placeNote(area, placed, size, saved), saved)
})

test('书签从工作区右上角向下排列，数量变化和展开预览时保持顶部位置', () => {
  const area = { x: -1440, y: 24, width: 1440, height: 900 }
  for (const expanded of [false, true]) {
    const right = support.bookmarkRect('right',area,3,expanded)
    assert.equal(right.x+right.width, 0)
    assert.equal(right.y,area.y)
    assert.equal(support.bookmarkRect('right',area,1,expanded).y,area.y)
    assert.equal(support.bookmarkRect('left',area,48,expanded).y,area.y)
    assert.equal(right.height,128)
    assert.equal(right.width, expanded ? 198 : 12)
    assert.equal(support.bookmarkRect('left',area,48,expanded).height,810)
  }
})

test('侧边书签保留拖动高度，展开和屏幕缩小时仍在可用区域内', () => {
  const area = { x: -1440, y: 24, width: 1440, height: 900 }
  for (const side of ['left', 'right']) {
    assert.equal(support.bookmarkRect(side, area, 3, false, 180).y, 180)
    assert.equal(support.bookmarkRect(side, area, 3, true, 180).y, 180)
    assert.equal(support.bookmarkRect(side, area, 3, true, -200).y, area.y)
    const bottom = support.bookmarkRect(side, area, 3, false, 2000)
    assert.equal(bottom.y + bottom.height, area.y + area.height)
  }
})

test('顶部仅从可见纸边唤出，展开后覆盖便签与顶部任务栏间隙', () => {
  const display = { x: -1440, y: -900, width: 1440, height: 900 }
  const rect = { x: -1000, y: -860, width: 328, height: 324 }
  const edge = topEdges([{ id: 'only', ...rect }]).get('only')
  assert.deepEqual(edge, { left: 24, width: 280 })
  assert.equal(support.topDockHit({ x: -900, y: -900 }, rect, display, edge), false)
  assert.equal(support.topDockHit({ x: -976, y: -860 }, rect, display, edge), true)
  assert.equal(support.topDockHit({ x: -900, y: -861 + edgeHeight }, rect, display, edge), true)
  assert.equal(support.topDockHit({ x: -900, y: -860 + edgeHeight }, rect, display, edge), false)
  assert.equal(support.topDockHit({ x: -977, y: -860 }, rect, display, edge), false)
  assert.equal(support.topDockHit({ x: -696, y: -860 }, rect, display, edge), false)
  assert.equal(support.topDockHit({ x: -900, y: -880 }, rect, display, null), true)
  assert.equal(support.topDockHit({ x: -900, y: -700 }, rect, display, null), true)
  assert.equal(support.topDockHit({ x: -900, y: -536 }, rect, display, null), false)
})

test('重叠的顶部便签各自露出可单独悬停的纸边', () => {
  for (const rects of [
    Array.from({length:4}, (_,id)=>({id,x:90,width:328})),
    [[118,420],[297,288],[73,328],[113,402]].map(([x,width],id)=>({id,x,width}))
  ]) {
    const edges = topEdges(rects)
    for (const rect of rects) {
      const edge = edges.get(rect.id)
      assert.ok(edge.left >= 24 && edge.width >= 40 && edge.left + edge.width <= rect.width - 24)
      for (const offset of [0,edge.width-1]) {
        const point = {x:rect.x+edge.left+offset,y:5}
        const hits = rects.filter(r=>support.topDockHit(point,{...r,y:0},{y:0},edges.get(r.id)))
        assert.deepEqual(hits,[rect])
      }
    }
  }
})

test('Markdown 读取中文相对图片，并跳过目录外、丢失及远程图片', t => {
  const root = fixture(t)
  const folder = path.join(root, '笔记')
  const source = path.join(folder, '便签.md')
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder, '小 猫.png'), 'cat')
  fs.writeFileSync(path.join(root, 'private.png'), 'private')
  const text = [
    '![猫](小%20猫.png "一只小猫")',
    '![找不到](./missing.png)',
    '![外部](../private.png)',
    '![编码](%2e%2e%2fprivate.png)',
    '![网络](https://example.org/remote.png)'
  ].join('\n')
  fs.writeFileSync(source, '\uFEFF' + text)
  assert.deepEqual(support.openMarkdown(source), {
    name: '便签.md', text, images: { '小%20猫.png': 'data:image/png;base64,Y2F0' }
  })
})
