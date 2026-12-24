import test from 'node:test'
import assert from 'node:assert/strict'
import {bookmarkPositions,moveBookmark} from '../src/bookmarkPositions.js'

const notes=['a','b','c'].map(id=>({id}))

test('侧边书签按原有整组位置展开，只保存拖动项的新位置',()=>{
  assert.deepEqual(bookmarkPositions(notes,undefined,420),{a:0,b:40,c:80})
  const old=bookmarkPositions(notes,60,420)
  assert.deepEqual(old,{a:60,b:100,c:140})
  const moved=moveBookmark(old,'b',311,420)
  assert.deepEqual(moved,{a:60,b:311,c:140})
  assert.equal(old.b,100)
  assert.deepEqual(bookmarkPositions(notes,moved,420),moved)
  assert.deepEqual(bookmarkPositions(notes.slice(1),moved,420),{b:311,c:140})
})

test('拖动项在边缘或与其他书签重叠时停在最近空位，邻居不移动',()=>{
  const start={a:80,b:185,c:330}
  assert.deepEqual(moveBookmark(start,'b',109,420),{a:80,b:120,c:330})
  assert.deepEqual(moveBookmark(start,'b',-90,420),{a:80,b:0,c:330})
  assert.deepEqual(moveBookmark(start,'b',600,420),{a:80,b:372,c:330})
  assert.deepEqual(bookmarkPositions(notes,{b:0,c:40},420),{a:80,b:0,c:40})
  assert.deepEqual(bookmarkPositions(notes,{a:500,b:152,c:112},200),{a:72,b:152,c:112})
})

test('空间不足时书签可以继续向下排列供滚动查看',()=>{
  const positions=bookmarkPositions(notes,{},92)
  assert.deepEqual(positions,{a:0,b:40,c:80})
  assert.deepEqual(bookmarkPositions(notes,positions,92),positions)
})
