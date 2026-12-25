import test from 'node:test'
import assert from 'node:assert/strict'
import {updateHighlights} from '../src/updateNotes.js'

test('更新摘要只取前三条短句，兼容 Markdown 列表与换行', () => {
  const notes = '## 本次更新\r\n- **贴纸**可以旋转\r\n\r\n* 增加[提醒](https://example.com)\n3. 修复黑框\n- 第四条'
  assert.deepEqual(updateHighlights(notes), ['贴纸可以旋转', '增加提醒', '修复黑框'])
})

test('Mac 正文和 Windows 摘要显示相同，忽略 GitHub 自动生成的段落', () => {
  const notes = '- 便签靠边更顺滑\n- 增加两组贴纸'
  const generated = "## What's Changed\n* Merge branch by @author\n**Full Changelog**: https://example.com"
  assert.deepEqual(updateHighlights(notes + '\n\n' + generated), updateHighlights(notes))
  for (const body of [undefined, null, '', '   ', generated, '**Full Changelog**: https://example.com']) {
    assert.deepEqual(updateHighlights(body), [])
  }
})

test('长摘要不会截断单个 Unicode 码点', () => {
  const line = '贴'.repeat(34) + '🌙'
  assert.deepEqual(updateHighlights(line + '便签'), [line + '…'])
})
