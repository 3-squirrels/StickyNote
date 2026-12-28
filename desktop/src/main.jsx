import './webview.js'
import React, {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {CatReminder} from './Doodles'
import {host,initHost} from './Paper'
import {changeNote,face,isVisible,prepareStudio,normalizeDesktop,legacyNotes,newNote} from './model'
import NoteList from './NoteList'
const Planner=React.lazy(()=>import('./Planner'))
import {pollReminders} from './plannerModel'
import {pollLineReminders,toggleLineCheck} from './lineReminders'
const Notebook=React.lazy(()=>import('./Notebook'))
import './app.css'
import {Mini,BrowserDesk,BrowserTopDock,DockMini,PanelBar} from './Mini'
import Bookmarks from './Bookmarks'
import Settings from './Settings'
import UpdateDialog from './UpdateDialog'

const labels={settings:'设置',search:'全部便签',side:'侧边收纳',trash:'回收站'}

function App({data}) {
  const [state,commit]=useState(()=>prepareStudio(data))
  function setState(fn){commit(previous=>normalizeDesktop(fn(previous)))}
  const {settings,notes}=state
  const [tab,setTab]=useState(0), [panel,open]=useState(!host&&location.hash==='#settings'?'settings':null),[focus,setFocus]=useState(null)
  const [focusItem,locate]=useState(), [cat,remind]=useState(),[error,failed]=useState(false),[toast,flash]=useState(null)
  const [level,order]=useState({})
  const [visited,visit]=useState({})
  const visible=notes.filter(isVisible)
  const front=visible.find(n=>n.id===state.front)
  const folded=!front&&!error&&!toast
  const mode=tab||panel?'panel':'mini'
  const showLeftTabs=settings.leftTabs!==false
  function go(next) {
    setTab(next)
    if(next)visit(v=>v[next]?v:{...v,[next]:true})
  }
  useLayoutEffect(()=>{
    host?.layout?.({mode,id:front?.id,locked:!!front?.locked,top:!!front?.top,folded,leftTabs:showLeftTabs})
  },[mode,front?.id,front?.locked,front?.top,folded,showLeftTabs])
  const top=useRef(100000)
  const history=useRef(), status=useRef(),revision=useRef(0)
  const current=useRef(state)
  current.current=state
  const close=()=>{
    open(null)
    if(!host&&location.hash==='#settings')window.history.replaceState(null,'',location.pathname+location.search)
  }
  function info(text,undo=null) {
    clearTimeout(status.current)
    history.current=undo
    flash(text)
    status.current=setTimeout(()=>flash(null),4200)
  }
  function bring(id){order(o=>({...o,[id]:++top.current}))}
  function update(p){setState(s=>({...s,...p}))}
  function change(fn){setState(s=>({...s,notes:fn(s.notes)}))}
  function topActive(s) {
    if(s.front)return null
    return s.notes.find(n=>!n.deleted&&!n.sample&&!n.archived&&n.hidden==='top')||null
  }
  function activeRect(s) {
    if(host)return null
    const active=s.notes.find(n=>n.id===s.front)||topActive(s)
    return active?.browserRect||active?.autoRect||null
  }
  function clearTopDocked(notes,keepId) {
    return notes.map(n=>n.id!==keepId&&n.hidden==='top'?{...n,hidden:null,archived:true}:n)
  }
  function patch(id,p,origin) {
    const single=current.current.settings.leftTabs!==false
    const wasFront=current.current.front===id
    const wasTop=!wasFront&&topActive(current.current)?.id===id
    setState(s=>{
      let notes=changeNote(s.notes,id,p)
      let front=s.front
      const deletingActive=p.deleted&&s.settings?.leftTabs!==false&&(s.front===id||(!s.front&&topActive(s)?.id===id))
      if(deletingActive){
        const stayTop=!s.front&&topActive(s)?.id===id
        const pool=s.notes.filter(n=>!n.deleted&&!n.sample&&(!n.hidden||(stayTop&&n.id===id)))
        const idx=pool.findIndex(n=>n.id===id)
        const fallback=idx>=0?(pool[idx+1]||pool[idx-1]):null
        if(fallback){
          const rect=activeRect(s)
          notes=changeNote(notes,fallback.id,{
            archived:false,
            hidden:stayTop?'top':null,
            ...(rect?{browserRect:rect}:{})
          })
          if(!stayTop)front=fallback.id
        }
      }
      if(!origin?.seq)return {...s,notes,front}
      // Acknowledgements live only for this session. Child editors reapply
      // their unacknowledged changes when receiving an older snapshot.
      const {source,seq}=origin
      const acks={...s.acks,[id]:{...s.acks?.[id],[source]:seq}}
      return {...s,notes,front,acks}
    })
    if(p.deleted){
      info('便签已移到回收站',()=>{
        if(single&&(wasFront||wasTop)){
          setState(s=>{
            const rect=activeRect(s)
            const inTop=wasTop&&!s.front
            const base=clearTopDocked(s.notes,id)
            return {
              ...s,
              notes:changeNote(base,id,{deleted:false,archived:false,hidden:inTop?'top':null,...(rect?{browserRect:rect}:{})}),
              front:inTop?null:id
            }
          })
          go(0);close()
          bring(id)
          setFocus({noteId:id})
        }else if(single){
          patch(id,{deleted:false,archived:true})
        }else{
          patch(id,{deleted:false})
        }
      })
    }
    if(p.locked!=null)info(p.locked?'已固定位置':'已解除固定')
    if(p.archived){
      info('已收起，可在「全部便签」中找回',()=>{
        if(single){
          setState(s=>{
            const rect=activeRect(s)
            return {...s,notes:changeNote(s.notes,id,{archived:false,hidden:null,...(rect?{browserRect:rect}:{})}),front:id}
          })
          go(0);close()
          bring(id)
          setFocus({noteId:id})
        }else{
          patch(id,{archived:false})
        }
      })
    }
  }
  function switchTo(id,line) {
    const target=current.current.notes.find(n=>n.id===id&&!n.deleted)
    if(!target)return
    if(target.id===current.current.front&&isVisible(target)){
      go(0);close()
      host?.window('show')
      bring(target.id)
      setFocus({noteId:target.id,line})
      return
    }
    const dockedTop=topActive(current.current)
    if(dockedTop){
      go(0);close()
      if(dockedTop.id===id){
        setFocus({noteId:id,line})
        return
      }
      setState(s=>{
        const rect=activeRect(s)
        const base=clearTopDocked(s.notes,id)
        const notes=changeNote(base,id,{hidden:'top',deleted:false,archived:false,...(rect?{browserRect:rect}:{})})
        return {...s,notes,front:null}
      })
      bring(id)
      setFocus({noteId:id,line})
      return
    }
    go(0);close()
    setState(s=>{
      const rect=activeRect(s)
      const base=clearTopDocked(s.notes,id)
      const notes=changeNote(base,id,{hidden:null,deleted:false,archived:false,...(rect?{browserRect:rect}:{})})
      return {...s,notes,front:id}
    })
    bring(id)
    setFocus({noteId:id,line})
  }
  function restoreBookmark(id) {
    if(current.current.settings.leftTabs!==false){
      switchTo(id)
      return
    }
    // The first restored note shares the main window with the planner and settings.
    if(!current.current.front){go(0);close()}
    patch(id,{hidden:null,archived:false})
    bring(id)
    setFocus({noteId:id})
  }
  function reveal(n,line) {
    if(current.current.settings.leftTabs!==false){
      go(0);close()
      const dockedTop=topActive(current.current)
      setState(s=>{
        const rect=activeRect(s)
        const inTop=!!topActive(s)
        const base=clearTopDocked(s.notes,n.id)
        const notes=changeNote(base,n.id,{hidden:inTop?'top':null,deleted:false,archived:false,...(rect?{browserRect:rect}:{})})
        return {...s,notes,front:inTop?null:n.id}
      })
      if(!dockedTop && n.id===current.current.front && isVisible(n)) host?.window('show')
      bring(n.id)
      setFocus({noteId:n.id,line})
      return
    }
    go(0);close()
    if(n.deleted||n.hidden||n.archived)patch(n.id,{hidden:null,deleted:false,archived:false})
    bring(n.id)
    setFocus({noteId:n.id,line})
  }
  function focusNote(id) {
    if(current.current.settings.leftTabs!==false){
      switchTo(id)
      return
    }
    const target=current.current.notes.find(n=>n.id===id&&!n.deleted)
    if(!target)return
    if(target.id===current.current.front&&isVisible(target)){
      go(0);close()
      host?.window('show')
      bring(target.id)
      setFocus({noteId:target.id})
      return
    }
    if(isVisible(target)){
      bring(target.id)
      setFocus({noteId:target.id})
      return
    }
    reveal(target)
  }
  function create(desktop=false) {
    if(current.current.settings.leftTabs!==false){
      const inTop=!!topActive(current.current)
      const n=newNote(current.current.settings.paper,inTop?{hidden:'top'}:{})
      setState(s=>{
        const stayTop=!!topActive(s)
        const rect=activeRect(s)
        const created={...n,hidden:stayTop?'top':null,...(rect?{browserRect:rect}:{})}
        return {...s,notes:[...clearTopDocked(s.notes,n.id),created],front:stayTop?null:n.id}
      })
      go(0);close()
      bring(n.id)
      setFocus({noteId:n.id})
      return
    }
    const n=newNote(current.current.settings.paper)
    change(all=>[...all,n])
    if(!desktop){go(0);close()}
    bring(n.id)
    setFocus({noteId:n.id})
  }
  async function legacy() {
    try{
      const source=await host.importLegacy()
      if(!source)return
      const copies=legacyNotes(source)
      if(!copies.length)return info('未找到旧版便签')
      change(all=>[...all,...copies.map(n=>({...n,archived:true}))])
      close();go(0);open('search');info('已导入 '+copies.length+' 张便签，原文件已保留')
    }catch{info('无法读取旧版数据，请检查文件格式')}
  }
  function openReminder({id,kind}) {
    remind(null)
    if(kind==='line'){
      const note=current.current.notes.find(n=>!n.deleted && n.checks && n.lineReminders?.some(a=>a?.id===id))
      if(note)reveal(note,id)
      else info('这条清单提醒已移除')
      return
    }
    go(1);locate({id,kind});close()
  }
  function toggleLine(item) {
    change(notes=>notes.map(n=>{
      if(n.id!==item.noteId||!n.checks)return n
      const i=n.lineReminders?.findIndex(a=>a?.id===item.id)
      return i>=0?{...n,...toggleLineCheck(n,i)}:n
    }))
  }
  async function save(s) {
    const seq=++revision.current
    let ok=false
    try{
      if(host)ok=await host.save(s)
      else{localStorage.setItem('sticky-v1',JSON.stringify(s));ok=true}
    }catch{ok=false}
    if(seq===revision.current&&(!host||!ok))failed(!ok)
  }
  useEffect(()=>{save(state)},[state])
  // Queue focus after save so a restored desktop note already has a window.
  useEffect(()=>{
    if(host && focus && focus.noteId!==current.current.front)
      host.window({focusNote:focus.noteId,focusLine:focus.line})
  },[focus])
  useEffect(()=>{
    const off=host?.subscribe(a=>{
      if(a.type==='new-note')create(a.desktop)
      if(a.type==='restore-note')restoreBookmark(a.id)
      if(a.type==='navigate'){
        close()
        if(labels[a.panel])open(a.panel)
        if(a.tab===1||a.tab===2)go(a.tab)
      }
      if(a.type==='focus-item')openReminder(a)
      if(a.type==='focus-note')focusNote(a.id)
      if(a.type==='patch-tab')patch(a.id,a.patch)
      if(a.type==='poll-reminders')poll()
      if(a.type==='patch-note')patch(a.id,a.patch,a)
      if(a.type==='save-error')failed(true)
      if(a.type==='save-ok')failed(false)
    })
    function poll(){
      const s=current.current
      const now=new Date()
      const planner=pollReminders(s.planner,now)
      const rows=pollLineReminders(s.notes,now)
      if(s.planner!==planner.value||s.notes!==rows.value){
        setState(latest=>({...latest,
          planner:latest.planner===s.planner?planner.value:pollReminders(latest.planner,now).value,
          notes:latest.notes===s.notes?rows.value:pollLineReminders(latest.notes,now).value}))
      }
      const due=[...planner.due,...rows.due]
      if(due.length) {
        if(host)host.remind(due)
        else remind({items:due,animate:s.settings.animate,character:s.settings.character})
      }
    }
    poll()
    const t=host?null:setInterval(poll,2500)
    function key(e) {
      if(document.querySelector('dialog[open]'))return
      if(e.key==='Escape'){close();remind(null)}
      if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='n'){e.preventDefault();create()}
      if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();open('search')}
    }
    const hash=()=>{if(!host&&location.hash==='#settings')open('settings')}
    window.addEventListener('hashchange',hash)
    window.addEventListener('keydown',key)
    return ()=>{off?.();clearInterval(t);window.removeEventListener('keydown',key);window.removeEventListener('hashchange',hash)}
  },[])
  const tabNotes=notes.filter(n=>!n.deleted&&!n.sample)
  const controls={
    create,patch,settings,go,open,focus,
    tabs:tabNotes,
    onSelectTab:focusNote,
    onColorTab:(id,tabColor)=>patch(id,{tabColor}),
    onDeleteTab:id=>patch(id,{deleted:true,hidden:null})
  }
  return <main className={'app mode-'+mode+(host?' is-host':' in-browser')} style={{'--note-font':face(settings.font),'--note-size':Math.max(15,settings.size-6)+'px'}}>
    <div className="mini-stage" hidden={mode!=='mini'}
      onDoubleClick={!host&&!front?()=>create():undefined}>
      {host ? front&&<Mini {...controls} note={front}/> :
        <BrowserDesk {...controls} notes={visible} level={level} bring={bring}/>}
      {!host&&<BrowserTopDock {...controls} notes={notes.filter(n=>!n.deleted&&!n.archived&&n.hidden==='top')}/>}
    </div>
    {!host&&mode==='mini'&&['left','right'].map(edge=><Bookmarks key={edge} side={edge}
      position={state.bookmarkPositions?.[edge]}
      onPosition={position=>setState(s=>({...s,bookmarkPositions:{
        ...s.bookmarkPositions,[edge]:{...s.bookmarkPositions?.[edge],...position}
      }}))}
      notes={notes.filter(n=>!n.deleted&&n.hidden===edge)} onOpen={note=>restoreBookmark(note.id)}/>)}
    <div className="mini-panel frost" hidden={!tab||!!panel}>
      <PanelBar go={go} tab={tab} back={()=>go(0)}/>
      <section className="mini-panel-content" hidden={tab!==1}>
        {visited[1]&&<React.Suspense fallback={null}><Planner value={state.planner} onChange={planner=>update({planner})}
          active={tab===1&&!panel} notes={notes} onToggleLine={toggleLine} onOpenLine={openReminder}
          focusItem={focusItem} onFocusHandled={()=>locate(null)}/></React.Suspense>}
      </section>
      <section className="mini-panel-content" hidden={tab!==2}>
        {visited[2]&&<React.Suspense fallback={null}><Notebook books={state.books} onChange={books=>update({books})}/></React.Suspense>}
      </section>
    </div>
    {panel&&<div className="overlay" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
      <section role="dialog" aria-label={labels[panel]} className={panel==='settings'?'dialog pref-dialog':'dialog frost note-list'}>
        {panel==='settings'?<Settings settings={settings} close={close} apply={settings=>{update({settings});close()}} legacy={legacy} notify={info}/>:
          <NoteList key={panel} {...{panel,notes,settings,patch,close}} show={reveal}/>}
      </section>
    </div>}
    {cat&&<div className="cat"><CatReminder {...cat} onClose={()=>remind(null)} onOpen={openReminder}/></div>}
    {host?.update&&<UpdateDialog/>}
    {error?<div className="toast">保存失败，内容暂留在窗口中 <button onClick={()=>save(state)}>重试</button></div>:
      toast&&<div className="toast">{toast}{history.current&&<button onClick={()=>{history.current();flash(null)}}>撤销</button>}</div>}
  </main>
}

function Child({data}) {
  const [value,sync]=useState(data)
  const [edge,setEdge]=useState(data.edge)
  const [focus,setFocus]=useState({noteId:data.note?.id,line:data.focusLine})
  const pending=useRef([]), serial=useRef(0), source=useRef(crypto.randomUUID())
  const noteIdRef=useRef(data.note?.id)
  const {settings,note,notes,due,tabs}=value
  noteIdRef.current=note?.id
  useEffect(()=>host.subscribe(a=>{
    if(a.type==='top-edge')setEdge(a.edge)
    if(a.type==='focus-line')setFocus({noteId:noteIdRef.current||host.id,line:a.id})
    if(a.type!=='sync')return
    const next=a.data
    const prevId=noteIdRef.current
    pending.current=pending.current.filter(p=>p.seq>(next.acks?.[p.id]?.[source.current]||0))
    sync(pending.current.reduce((s,p)=>patched(s,p.id,p.patch),next))
    if(next.note?.id&&next.note.id!==prevId){
      noteIdRef.current=next.note.id
      setFocus({noteId:next.note.id,line:next.focusLine})
    }
  }),[])
  const close=()=>host.window('close')
  function patched(s,id,p) {
    return s.note?(s.note.id===id?{...s,note:{...s.note,...p}}:s):{...s,notes:changeNote(s.notes,id,p)}
  }
  function patch(id,p) {
    const event={type:'patch-note',id,patch:p,seq:++serial.current,source:source.current}
    pending.current.push(event)
    sync(s=>patched(s,id,p))
    host.send(event)
  }
  if(host.role==='reminder')return <CatReminder items={due} animate={settings.animate} character={settings.character} onClose={close} onOpen={({id,kind})=>host.send({type:'focus-item',id,kind}).then(close)}/>
  if(host.role==='bookmarks')return <Bookmarks notes={notes} side={host.id}
    onMove={move=>host.bookmark({move})}
    onExpand={(expand,width)=>host.bookmark({expand,width})} onOpen={n=>host.bookmark({open:n.id})}/>
  const navigate=options=>host.send({type:'navigate',...options})
  return <DockMini note={note} edge={edge} shown={!edge} patch={patch} settings={settings} focus={focus}
    tabs={tabs}
    onSelectTab={id=>host.send({type:'focus-note',id})}
    onColorTab={(id,tabColor)=>id===note.id?patch(id,{tabColor}):host.send({type:'patch-tab',id,patch:{tabColor}})}
    onDeleteTab={id=>id===note.id?patch(id,{deleted:true,hidden:null}):host.send({type:'patch-tab',id,patch:{deleted:true,hidden:null}})}
    create={()=>host.send({type:'new-note',desktop:true})} go={tab=>navigate({tab})}
    open={panel=>navigate({panel})}/>
}
const root=createRoot(document.getElementById('root'))
async function start(){
  await initHost()
  if(host?.platform==='win32' && host.role==='bookmarks')document.title=''
  const data=host?await host.load():JSON.parse(localStorage.getItem('sticky-v1'))
  if(host&&host.role!=='main')root.render(<Child data={data}/>)
  else root.render(<App data={data}/>)
}
start().catch(()=>root.render(<p className="frost">无法打开本机数据，原文件已保留。<button onClick={()=>location.reload()}>重试</button></p>))
