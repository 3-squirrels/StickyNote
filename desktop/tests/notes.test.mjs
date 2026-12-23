import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange, changeNote, initial, legacyNotes, newNote, papers, sticker, toggleList} from '../src/model.js'

test('七种纸面均能编辑、收起、恢复，保留贴纸和固定状态',()=>{
  for (const style of Object.keys(papers)) {
    const decor=sticker('heart', 32, 41, 75, -12)
    const n=newNote(style,1,{locked:true,stickers:[decor]})
    const hidden=changeNote([n],n.id,{hidden:'right',text:'买花'})
    const recovered=changeNote(hidden,n.id,{hidden:null})
    assert.deepEqual(recovered[0],{...n,text:'买花',sample:false})
    assert.equal(n.text,'')
  }
})
test('切换普通与清单模式后勾选结果保留',()=>{
  const n={text:'去散步\n取快递\n',checks:[false,true,false]}
  assert.deepEqual(toggleList(toggleList(n)),n)
})
test('整理便签跳过锁定、隐藏和已删除的便签',()=>{
  const {notes}=initial()
  notes[0].locked=true
  notes[1].hidden='left'
  notes[2].deleted=true
  const next=arrange(notes)
  assert.deepEqual(next.slice(0,3),notes.slice(0,3))
  assert.equal(next[3].angle,0)
})
test('旧版多页便签导入副本时保留标题和换行',()=>{
  const source={notes:[{pages:[{title:'随记',text:'A\nB'},{title:'待办',text:'☑ 看书'}]},{text:'便签'}]}
  const backup=structuredClone(source)
  const notes=legacyNotes(source)
  assert.deepEqual(notes.map(n=>[n.title,n.text]),[['随记','A\nB'],['待办','☑ 看书'],['','便签']])
  assert.deepEqual(source,backup)
})
