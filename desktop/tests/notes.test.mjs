import test from 'node:test'
import assert from 'node:assert/strict'
import {stickerGroups, stickersById} from '../src/stickers.js'
import {changeNote, cleanPhrases, initial, isVisible, legacyNotes, moveSticker, newNote, normalizeDesktop, papers, placeSticker, prepareStudio, sticker, stickerPosition, stickerTransform, tabColorFor, tabColors, toggleList} from '../src/model.js'

test('首次启动只有一张可移动的空白便签',()=>{
  const state=prepareStudio(null)
  assert.equal(state.notes.length,1)
  const [n]=state.notes
  assert.equal(n.id,state.front)
  assert.deepEqual([n.title,n.text,n.stickers,n.image,n.locked,n.desktop],['','',[],null,false,false])
  assert.equal(n.archived,false)
  assert.equal(n.top,true)
  assert.equal(isVisible(n),true)
  assert.ok(!('wall' in state.settings))
  for(const key of ['x','y','w','h','angle','wallOnly']) assert.ok(!(key in n))
  assert.deepEqual(state.books,[])
  assert.deepEqual(state.planner,{events:[],tasks:[]})
  assert.equal(normalizeDesktop(state),state)
})

test('缺少置顶设置的旧便签默认置顶，明确取消置顶后重启保留选择',()=>{
  const state=initial()
  const {top,...legacy}=state.notes[0]
  const restored=prepareStudio({...state,notes:[legacy]})
  assert.equal(restored.notes[0].top,true)
  const unpinned={...restored,notes:changeNote(restored.notes,legacy.id,{top:false})}
  assert.equal(prepareStudio(JSON.parse(JSON.stringify(unpinned))).notes[0].top,false)
})

test('喜欢的话按原顺序保留换行，忽略空白和无效项',()=>{
  const lines=['第一行\n第二行','  ',null,'\n','  保留缩进',{},'最后一句']
  assert.deepEqual(cleanPhrases(lines),['第一行\n第二行','  保留缩进','最后一句'])
  assert.deepEqual(cleanPhrases('旧设置'),[])
  assert.deepEqual(cleanPhrases(undefined),[])
})

test('旧设置不写入示例语句，重开后记住喜欢的话、暂停状态和默认纸',()=>{
  const state=initial()
  assert.equal(prepareStudio(state).settings.phrases,undefined)
  const settings={...state.settings,paper:'ticket',phrases:['第一句','第二句\n换行'],autoPreview:false}
  const restored=prepareStudio(JSON.parse(JSON.stringify({...state,settings})))
  assert.deepEqual(restored.settings,settings)
  assert.deepEqual(restored.notes,state.notes)
  assert.equal(prepareStudio(restored).settings,restored.settings)
  const old={...settings,phrases:[42,'\n','还在']}
  assert.deepEqual(prepareStudio({...state,settings:old}).settings,{...settings,phrases:['还在']})
  assert.equal(old.phrases.length,3)
})

test('提醒角色默认用橘子糖，兼容旧设置，保留已选的小豆泥和动效开关',()=>{
  const state=prepareStudio(null)
  assert.equal(state.settings.character,'orange')
  const {character,...settings}=state.settings
  for(const previous of [settings,{...settings,character:'unknown'}]) {
    const migrated=prepareStudio({...state,settings:{...previous,animate:false}})
    assert.deepEqual(migrated.settings,{...settings,character:'orange',animate:false})
  }
  const chosen={...settings,character:'bean',animate:false}
  assert.deepEqual(prepareStudio({...state,settings:chosen}).settings,chosen)
})

test('贴纸分类保留旧编号，比奇堡家族和月光引航的贴纸与提醒选择分别保存',()=>{
  const groups=Object.fromEntries(stickerGroups.map(group=>[group.id,group.items]))
  assert.deepEqual(groups.jelly.map(s=>s.id),['jelly-nap','jelly-sit','jelly-ruff'])
  assert.deepEqual(groups.bean.map(s=>s.id),['bean','bean-wave'])
  assert.deepEqual(groups.mood.map(s=>s.id).sort(),
    'angry cat cool cry flower heart kiss laugh like sad shy smile spark sprout star sun'.split(' '))
  assert.deepEqual(groups.guo.map(s=>s.frame),[0,1,2,3,4,5])
  assert.deepEqual(groups.bikini.map(s=>s.id).sort(),
    'bikini-cool bikini-dazed bikini-dopey bikini-flat bikini-limp bikini-sardines bikini-work'.split(' '))
  assert.deepEqual(groups.moon.map(s=>s.id).sort(),
    'moon-boat moon-night moon-sail moon-star moon-tide moon-wave'.split(' '))
  assert.equal(stickersById.size,Object.values(groups).flat().length,'不同分类不能复用贴纸编号')
  const state=initial()
  const stickers=[...stickersById.keys()].map(type=>sticker(type))
  state.notes=changeNote(state.notes,state.front,{stickers})
  for(const character of ['guo','bean','orange','jelly','bikini','moon']){
    state.settings.character=character
    const restored=prepareStudio(JSON.parse(JSON.stringify(state)))
    assert.equal(restored.settings.character,character)
    assert.deepEqual(restored.notes[0].stickers,stickers)
  }
})

test('调整贴纸层级只移动选中的那张，越界和单张操作保持原样',()=>{
  const a=sticker('apple',13,24,68,-9), b=sticker('apple'), c=sticker('gift')
  const items=Object.freeze([a,b,c])
  assert.deepEqual(moveSticker(items,1,2),[a,c,b])
  assert.deepEqual(moveSticker(items,1,0),[b,a,c])
  assert.deepEqual(moveSticker(items,0,2),[b,c,a])
  assert.deepEqual(moveSticker(items,2,0),[c,a,b])
  assert.equal(moveSticker(items,0,-1),items)
  assert.equal(moveSticker(items,2,3),items)
  const single=[a]
  assert.equal(moveSticker(single,0,0),single)
})

test('旧围巾初次打开保留前景位置，手动置底后重开不再调整',()=>{
  const state=initial()
  const scarf=sticker('santa-scarf'), cat=sticker('bean')
  assert.equal(prepareStudio(state).notes[0],state.notes[0])
  state.notes[0].stickers=[scarf,cat]
  const migrated=prepareStudio(state)
  assert.deepEqual(migrated.notes[0].stickers,[cat,scarf])
  const stickers=moveSticker(migrated.notes[0].stickers,1,0)
  const notes=changeNote(migrated.notes,migrated.front,{stickers})
  const restored=prepareStudio(JSON.parse(JSON.stringify({...migrated,notes})))
  assert.deepEqual(restored.notes[0].stickers,[scarf,cat])
})

test('每张便签独立保存飘雪开关，收起再取回仍保留圣诞贴纸和提醒角色',()=>{
  const state=initial()
  const group=stickerGroups.find(g=>g.id==='christmas')
  const types=group.items.map(item=>item.id)
  assert.deepEqual(types,['santa','santa-hat','santa-scarf','apple','gift','christmas-tree'])
  const stickers=types.map(type=>sticker(type))
  assert.equal(state.notes[0].snow,false)
  const old=newNote('grid')
  delete old.snow
  const notes=changeNote([...state.notes,old],state.front,{snow:true,stickers,hidden:'right'})
  const saved={...state,notes,settings:{...state.settings,character:'santa'}}
  const loaded=prepareStudio(JSON.parse(JSON.stringify(saved)))
  assert.equal(loaded.settings.character,'santa')
  assert.equal(loaded.notes[0].snow,true)
  assert.ok(!loaded.notes[1].snow)
  const restored=changeNote(loaded.notes,state.front,{hidden:null,snow:false})
  assert.equal(restored[0].snow,false)
  assert.deepEqual(restored[0].stickers,stickers)
  assert.equal(restored[1],loaded.notes[1])
})

test('重开后记住果冻，切换提醒角色不影响三款果冻贴纸',()=>{
  const state=initial()
  const stickers=[]
  for(const type of ['jelly-nap','jelly-sit','jelly-ruff']) {
    stickers.push(placeSticker(type,stickers))
  }
  assert.equal(new Set(stickers.map(s=>s.id)).size,3)
  stickers[1]={...stickers[1],x:24,y:71,size:96,angle:-12}
  const notes=changeNote(state.notes,state.front,{stickers,hidden:'right'})
  for(const character of ['jelly','bean','orange']) {
    const settings={...state.settings,character,animate:false}
    const loaded=prepareStudio(JSON.parse(JSON.stringify({...state,notes,settings})))
    assert.deepEqual(loaded.settings,settings)
    const restored=normalizeDesktop({...loaded,notes:changeNote(loaded.notes,state.front,{hidden:null})})
    assert.deepEqual(restored.notes[0].stickers,stickers)
  }
})

test('只移除旧版未编辑的样例，保留编辑内容、隐藏状态、回收站与设置',()=>{
  const state=initial()
  state.settings.paper='paw'
  state.notes[0].sample=true
  const edited=changeNote(state.notes,state.front,{text:'我的文字'})[0]
  const hidden=newNote('ticket',{hidden:'right'})
  const deleted=newNote('glass',{deleted:true})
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

test('主窗口与独立便签不重复，侧边便签可取回，归档便签不弹窗',()=>{
  const notes=[newNote('butter'),newNote('paw',{desktop:true}),newNote('glass'),newNote('ticket',{archived:true})]
  const state=prepareStudio({notes,front:notes[1].id,settings:{leftTabs:false}})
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

test('旧版收起便签迁入归档，保留内容、桌面位置和贴纸，取回后重启不再归档',()=>{
  const studio=initial()
  const {archived,...original}=newNote('paw',{
    title:'日记',text:'内容',locked:true,stickers:[sticker('heart',30,40,80,-15)],
    browserRect:{left:30,top:42,width:401,height:360}
  })
  const old={...original,wallOnly:true,x:110,y:150,w:326,h:279,angle:15,desktop:true}
  const data={...studio,settings:{...studio.settings,wall:'lake'},notes:[old],front:old.id}
  const before=structuredClone(data)
  const state=prepareStudio(data)
  assert.deepEqual(data,before)
  assert.equal(state.front,null)
  assert.deepEqual(state.notes,[{...original,archived:true}])
  assert.equal(isVisible(state.notes[0]),false)
  assert.deepEqual(state.settings,studio.settings)
  const restored=normalizeDesktop({...state, notes:changeNote(state.notes,old.id,{archived:false})})
  assert.equal(restored.front,old.id)
  assert.deepEqual(prepareStudio(restored),restored)
  const mixed=prepareStudio({...data,notes:[{...old,archived:false}]})
  assert.deepEqual(mixed,restored)
})

test('从 0.4.0 升级时只打开原主便签和独立桌面便签，其余留在列表',()=>{
  function previous(props={}) {
    const {archived,...note}=newNote('tape',{x:0,y:40,w:326,h:279,...props})
    return note
  }
  const notes=[previous({text:'记录'}),previous({desktop:true}),previous(),previous({hidden:'right'})]
  const state=prepareStudio({notes,front:notes[2].id,settings:{leftTabs:false}})
  assert.equal(state.front,notes[2].id)
  assert.deepEqual(state.notes.filter(isVisible).map(n=>n.id),[notes[1].id,notes[2].id])
  assert.equal(state.notes[0].archived,true)
  assert.equal(state.notes[0].text,'记录')
  assert.equal(state.notes[3].hidden,'right')
  assert.deepEqual(prepareStudio(state),state)
  assert.equal(prepareStudio({notes,settings:{leftTabs:false}}).front,notes[0].id)
})

test('旧版同时标为侧边和收起时仍保留为书签，可以直接放回桌面',()=>{
  const {archived,...base}=newNote('grid')
  const old={...base,hidden:'right',wallOnly:true}
  const state=prepareStudio({notes:[old],front:old.id})
  assert.equal(state.front,null)
  assert.equal(isVisible(state.notes[0]),false)
  assert.deepEqual(state.notes,[{...base,hidden:'right',archived:false}])
  const restored=normalizeDesktop({...state,notes:changeNote(state.notes,old.id,{hidden:null})})
  assert.equal(restored.front,old.id)
  assert.deepEqual(restored.notes,[{...base,archived:false}])
})

test('两款小豆泥贴纸分开放置，收起、重启和取回后保留调整结果',()=>{
  const heart=placeSticker('bean',[])
  const wave=placeSticker('bean-wave',[heart])
  assert.notEqual(heart.id,wave.id)
  assert.notDeepEqual([heart.x,heart.y],[wave.x,wave.y])
  const stickers=[heart,{...wave,size:96,angle:-19,x:25}]
  const note=newNote('grid',{stickers,hidden:'left'})
  const saved=prepareStudio(JSON.parse(JSON.stringify({...initial(),notes:[note],front:null})))
  const restored=normalizeDesktop({...saved,notes:changeNote(saved.notes,note.id,{hidden:null})})
  assert.deepEqual(restored.notes[0].stickers,stickers)
  assert.equal(restored.settings.character,'orange')
})

test('大贴纸拖到纸边仍能操作，小贴纸保留原来的移动范围',()=>{
  assert.equal(stickerPosition(50,10,200,116),55)
  assert.equal(stickerPosition(50,300,200,116),75)
  assert.equal(stickerPosition(50,-300,200,116),25)
  assert.equal(stickerPosition(50,-300,200,22),4)
})

test('贴纸沿对角线缩放，兼容小窗比例，越过中心不会反弹',()=>{
  const item=sticker('jelly-ruff',50,40,80,0)
  for(const scale of [1,0.68]){
    const resize=(dx,dy)=>stickerTransform(item,'size',40*scale,40*scale,dx*scale,dy*scale,scale)
    assert.deepEqual(resize(12,12),{size:104})
    assert.deepEqual(resize(10,-10),{size:80})
    assert.deepEqual(resize(-90,-90),{size:32})
    assert.deepEqual(resize(90,90),{size:175})
  }
  assert.deepEqual(stickerTransform(item,'size',0,40,0,10,1),{size:94})
})

test('贴纸绕中心向两边旋转，经过半圈时保持方向，指针位于中心时忽略角度',()=>{
  const item=sticker('heart',30,40,76,10)
  const turn=(dx,dy)=>stickerTransform(item,'angle',30,-30,dx,dy,0.68)
  assert.deepEqual(turn(0,60),{angle:100})
  assert.deepEqual(turn(-60,0),{angle:-80})
  assert.deepEqual(turn(-60,60),{angle:-170})
  assert.deepEqual(turn(-30,30),{})
  assert.deepEqual(turn(0,0),{angle:10})
})

test('七种纸面均能编辑、收起、恢复，保留贴纸和固定状态',()=>{
  for (const style of Object.keys(papers)) {
    const decor=sticker('heart', 32, 41, 75, -12)
    const n=newNote(style,{locked:true,stickers:[decor]})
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
test('左侧索引标签默认开启，兼容旧设置，并按标签颜色或纸张样式解析颜色',()=>{
  const fresh=prepareStudio(null)
  assert.equal(fresh.settings.leftTabs,true)
  const {leftTabs,...legacy}=fresh.settings
  assert.equal(prepareStudio({...fresh,settings:legacy}).settings.leftTabs,true)
  assert.equal(prepareStudio({...fresh,settings:{...fresh.settings,leftTabs:false}}).settings.leftTabs,false)
  assert.equal(tabColorFor({style:'butter'}),'sun')
  assert.equal(tabColorFor({style:'paw'}),'blush')
  assert.equal(tabColorFor({style:'butter',tabColor:'mint'}),'mint')
  assert.equal(tabColorFor({style:'grid',tabColor:'unknown'}),'sage')
  assert.equal(Object.keys(tabColors).length,8)
})

test('开启左侧索引标签时保持单窗口多页切换，关闭后恢复多窗口模式',()=>{
  const a=newNote('butter',{title:'第一页'})
  const b=newNote('paw',{title:'第二页',desktop:true})
  const c=newNote('grid',{title:'第三页',hidden:'right'})
  const single=prepareStudio({notes:[a,b,c],front:a.id})
  assert.equal(single.front,a.id)
  assert.deepEqual(single.notes.map(n=>[n.desktop,n.archived,n.hidden]),[
    [false,false,null],[false,true,null],[false,false,'right']
  ])
  const added=newNote('ruled',{title:'新增页'})
  const switched=normalizeDesktop({...single,notes:[...single.notes,added],front:added.id})
  assert.equal(switched.front,added.id)
  assert.deepEqual(switched.notes.filter(isVisible).map(n=>n.id),[added.id])
  assert.deepEqual(switched.notes.map(n=>n.desktop),[false,false,false,false])
  assert.equal(switched.notes[0].archived,true)
  const multi=normalizeDesktop({...switched,settings:{...switched.settings,leftTabs:false}})
  assert.deepEqual(multi.notes.filter(isVisible).map(n=>n.id),[added.id])
  const extra=newNote('ticket',{title:'独立窗口'})
  const spawned=normalizeDesktop({...multi,notes:[...multi.notes,extra]})
  assert.equal(spawned.front,added.id)
  assert.equal(spawned.notes.at(-1).desktop,true)
  const collapsed=normalizeDesktop({...spawned,settings:{...spawned.settings,leftTabs:true}})
  assert.equal(collapsed.front,added.id)
  assert.deepEqual(collapsed.notes.filter(isVisible).map(n=>n.id),[added.id])
  assert.equal(collapsed.notes.at(-1).desktop,false)
  assert.equal(collapsed.notes.at(-1).archived,true)
})

test('旧版多页便签导入副本时保留标题和换行',()=>{
  const source={notes:[{pages:[{title:'随记',text:'A\nB'},{title:'待办',text:'☑ 看书'}]},{text:'便签'}]}
  const backup=structuredClone(source)
  const notes=legacyNotes(source)
  assert.deepEqual(notes.map(n=>[n.title,n.text]),[['随记','A\nB'],['待办','☑ 看书'],['','便签']])
  assert.deepEqual(source,backup)
})
