import test from 'node:test'
import assert from 'node:assert/strict'
import {arrange, changeNote, initial, legacyNotes, newNote, normalizeDesktop, papers, prepareStudio, sticker, toggleList} from '../src/model.js'

test('首次启动只有一张可移动的空白便签',()=>{
  const state=prepareStudio(null)
  assert.equal(state.notes.length,1)
  const [n]=state.notes
  assert.equal(n.id,state.front)
  assert.deepEqual([n.title,n.text,n.stickers,n.image,n.locked,n.desktop],['','',[],null,false,false])
  assert.deepEqual(state.books,[])
  assert.deepEqual(state.planner,{events:[],tasks:[]})
  assert.equal(normalizeDesktop(state),state)
})

test('只移除旧版未编辑的样例，保留编辑内容、隐藏状态、回收站与设置',()=>{
  const state=initial()
  state.settings.paper='paw'
  state.notes[0].sample=true
  const edited=changeNote(state.notes,state.front,{text:'我的文字'})[0]
  const hidden=newNote('ticket',1,{hidden:'right'})
  const deleted=newNote('glass',2,{deleted:true})
  const migrated=prepareStudio(state)
  assert.notEqual(migrated.front,state.front)
  assert.equal(migrated.notes[0].style,'paw')
  assert.equal(migrated.notes[0].locked,false)
  const original={...state,notes:[state.notes[0],{...edited,id:'edited'},hidden,deleted]}
  const mixed=prepareStudio(original)
  assert.deepEqual(mixed.notes,original.notes.slice(1))
  assert.equal(mixed.front,'edited')
  assert.equal(mixed.settings,state.settings)
  assert.equal(mixed.books,state.books)
  assert.equal(mixed.planner,state.planner)
  assert.deepEqual(prepareStudio(mixed),mixed)
  assert.equal(prepareStudio({...state,notes:[hidden,deleted]}).front,null)
})

test('主窗口与独立便签不重复，收起后可取回，明确留在墙上的便签不弹窗',()=>{
  const notes=[newNote('butter'),newNote('paw',1,{desktop:true}),newNote('glass',2),newNote('ticket',3,{wallOnly:true})]
  const state=prepareStudio({notes,front:notes[1].id})
  assert.equal(state.front,notes[0].id)
  assert.deepEqual(state.notes.map(n=>n.desktop),[false,true,true,false])
  assert.equal(state.notes[1],notes[1])
  const switched=normalizeDesktop({...state,front:notes[2].id})
  assert.deepEqual(switched.notes.map(n=>n.desktop),[true,true,false,false])
  const hidden=normalizeDesktop({...switched,notes:changeNote(switched.notes,switched.front,{hidden:'right'})})
  assert.equal(hidden.front,notes[0].id)
  const back=normalizeDesktop({...hidden,notes:changeNote(hidden.notes,switched.front,{hidden:null})})
  assert.deepEqual(back,state)
  assert.equal(normalizeDesktop(back),back)
})

test('前六张便签分散摆放，后续便签不与第一张完全重合',()=>{
  const notes=Array.from({length:7},(_,i)=>newNote('butter',i))
  notes.slice(0,6).forEach((n,i)=>{
    for (const other of notes.slice(0,i)) {
      assert.ok(Math.abs(n.x-other.x)>=n.w || Math.abs(n.y-other.y)>=n.h)
    }
  })
  assert.notEqual(notes[0].x,notes[6].x)
})

test('七种纸面均能编辑、收起、恢复，保留贴纸和固定状态',()=>{
  for (const style of Object.keys(papers)) {
    const decor=sticker('heart', 32, 41, 75, -12)
    const n=newNote(style,1,{locked:true,stickers:[decor]})
    const hidden=changeNote([n],n.id,{hidden:'right',text:'买花'})
    const recovered=changeNote(hidden,n.id,{hidden:null})
    assert.deepEqual(recovered[0],{...n,text:'买花'})
    assert.equal(n.text,'')
  }
})
test('切换普通与清单模式后勾选结果保留',()=>{
  const n={text:'去散步\n取快递\n',checks:[false,true,false]}
  assert.deepEqual(toggleList(toggleList(n)),n)
})
test('整理便签跳过锁定、隐藏和已删除的便签',()=>{
  const notes=Array.from({length:4},(_,i)=>newNote('butter',i,{angle:5}))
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
