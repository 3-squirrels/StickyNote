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
import {Mini,BrowserDesk,BrowserTopDock,TopEdge,PanelBar} from './Mini'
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
  function go(next) {
    setTab(next)
    if(next)visit(v=>v[next]?v:{...v,[next]:true})
  }
  useLayoutEffect(()=>{
    host?.layout?.({mode,id:front?.id,locked:!!front?.locked,top:!!front?.top,folded})
  },[mode,front?.id,front?.locked,front?.top,folded])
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
  function patch(id,p,origin) {
    setState(s=>{
      const notes=changeNote(s.notes,id,p)
      if(!origin?.seq)return {...s,notes}
      // Acknowledgements live only for this session. Child editors reapply
      // their unacknowledged changes when receiving an older snapshot.
      const {source,seq}=origin
      const acks={...s.acks,[id]:{...s.acks?.[id],[source]:seq}}
      return {...s,notes,acks}
    })
    if(p.deleted)info('便签已移到回收站',()=>patch(id,{deleted:false}))
    if(p.locked!=null)info(p.locked?'已固定位置':'已解除固定')
    if(p.archived)info('已收起，可在「全部便签」中找回',()=>patch(id,{archived:false}))
  }
  function restoreBookmark(id) {
    // The first restored note shares the main window with the planner and settings.
    if(!current.current.front){go(0);close()}
    patch(id,{hidden:null,archived:false})
    bring(id)
    setFocus({noteId:id})
  }
  function reveal(n,line) {
    go(0);close()
    if(n.deleted||n.hidden||n.archived)patch(n.id,{hidden:null,deleted:false,archived:false})
    bring(n.id)
    setFocus({noteId:n.id,line})
  }
  function create(desktop=false) {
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
  const controls={create,patch,settings,go,open,focus}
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
        {panel==='settings'?<Settings settings={settings} close={close} apply={settings=>{update({settings});close()}} legacy={legacy}/>:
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
  const {settings,note,notes,due}=value
  useEffect(()=>host.subscribe(a=>{
    if(a.type==='top-edge')setEdge(a.edge)
    if(a.type==='focus-line')setFocus({noteId:host.id,line:a.id})
    if(a.type!=='sync')return
    const next=a.data
    pending.current=pending.current.filter(p=>p.seq>(next.acks?.[p.id]?.[source.current]||0))
    sync(pending.current.reduce((s,p)=>patched(s,p.id,p.patch),next))
  }),[])
  const close=()=>host.window('close')
  function patched(s,id,p) {
    return s.note?{...s,note:{...s.note,...p}}:{...s,notes:changeNote(s.notes,id,p)}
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
  if(edge)return <TopEdge note={note} edge={edge}/>
  const navigate=options=>host.send({type:'navigate',...options})
  return <Mini note={note} patch={patch} settings={settings} focus={focus}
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
