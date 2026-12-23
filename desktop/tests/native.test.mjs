import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import support from '../electron/support.cjs'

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
  assert.equal(support.sideAt({ ...left, x: -940 }, area, 6), null)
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
