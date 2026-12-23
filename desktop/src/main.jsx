import React, {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUUpLeft, BookOpenText, CalendarDots, GearSix,
  Images, MagnifyingGlass, Minus, Note, Plus, SidebarSimple, SortAscending, Square, Trash, X} from '@phosphor-icons/react'
import {CatReminder, Sticker} from './Doodles'
import {Paper,Icon,Swatch,host} from './Paper'
import {arrange,changeNote,clamp,face,H,prepareStudio,normalizeDesktop,legacyNotes,newNote,papers,preview,W} from './model'
const Planner=React.lazy(()=>import('./Planner'))
import {pollReminders} from './plannerModel'
const Notebook=React.lazy(()=>import('./Notebook'))
import './app.css'
import {Mini,BrowserDesk,PanelBar,SmallButton} from './Mini'
import Bookmarks from './Bookmarks'
import Settings from './Settings'
import UpdateDialog from './UpdateDialog'

function Drawer({notes,settings,patch,close,side,auto}) {
  const [open,setOpen]=useState()
  const current=notes.find(n=>n.id===open)
  const timer=useRef()
  const outside=useRef(false)
  useEffect(()=>()=>clearTimeout(timer.current),[])
  function startDrag(e,n) {
    outside.current=false
    if(n.locked||e.button!==0)return
    const el=e.currentTarget
    const rect=el.closest('aside').getBoundingClientRect()
    el.setPointerCapture(e.pointerId)
    el.onpointermove=p=>{
      const beyond=p.clientX<rect.left||p.clientX>rect.right
      el.classList.toggle('pulling',beyond)
    }
    el.onpointercancel=el.onpointerup=p=>{
      el.onpointerup=el.onpointercancel=el.onpointermove=null
      el.classList.remove('pulling')
      if(p.type==='pointercancel'||(p.clientX>=rect.left&&p.clientX<=rect.right))return
      outside.current=true
      const box=document.querySelector('.canvas')?.getBoundingClientRect()
      if(!box?.width)return
      const x=clamp((p.clientX-box.left)*W/box.width-n.w/2,0,W-n.w)
      const y=clamp((p.clientY-box.top)*H/box.height-n.h/2,30,H-n.h)
      patch(n.id,{x,y,hidden:null})
      close()
    }
  }
  return <aside className={'frost drawer '+side}
    onMouseEnter={()=>clearTimeout(timer.current)}
    onMouseLeave={e=>{
      const el=e.currentTarget
      if(auto)timer.current=setTimeout(()=>{if(!el.querySelector('input:focus,textarea:focus,select:focus,.pulling')&&!document.querySelector('.paper-pop'))close()},550)
    }}>
    <div className="pop-title"><strong>侧边收纳 · {notes.length}</strong><Icon name="关闭" icon={X} onClick={close}/></div>
    {!notes.length&&<p>将便签拖到屏幕左侧或右侧，即可收起。</p>}
    {notes.map(n=><div key={n.id} className="drawer-item">
      <button className="summary" title={n.locked?'点击查看':'点击查看，拖出取回'} onPointerDown={e=>startDrag(e,n)} onClick={()=>{if(!outside.current)setOpen(open===n.id?null:n.id)}}>
        <i className={'swatch '+n.style}><span className="surface"/>{n.stickers[0]&&<Sticker type={n.stickers[0].type}/>}</i>
        <span>{preview(n)}</span>
      </button>
      <button className="soft" onClick={()=>patch(n.id,{hidden:null})}>{n.wallOnly?'放回墙上':'放回桌面'}</button>
    </div>)}
    {current&&<div className="peek"><Paper note={current} compact patch={p=>patch(current.id,p)} settings={settings}
      restore={()=>patch(current.id,{hidden:null})}/></div>}
  </aside>
}

function Wall({notes,settings,patch,create,open,focus,bring,level,tidy,drawer}) {
  const area=useRef()
  const [scale,zoom]=useState(1)
  const [small,narrow]=useState(false)
  const [edge,hint]=useState()
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      if(width&&height){
        narrow(width<790||height<440)
        zoom(Math.min(width/W,height/H))
      }
    })
    observer.observe(area.current)
    return ()=>observer.disconnect()
  },[])
  const visible=notes.filter(n=>!n.deleted&&!n.hidden)
  return <>
    <div ref={area} className="wall-space" onDoubleClick={e=>{if(!e.target.closest('.sheet'))create()}}>
      <div className={small?'stack':'canvas'} style={small?{}:{width:W,height:H,transform:'translate(-50%,-50%) scale('+scale+')'}}>
        {visible.map((n,i)=><div key={n.id} className="slot" style={{zIndex:level[n.id]||i+1}}>
          <Paper note={n} compact={small} settings={settings} patch={p=>patch(n.id,p)} focus={focus===n.id}
            raise={()=>bring(n.id)} edgeHint={hint} scale={small?1:scale}/>
        </div>)}
        {!visible.length&&<button className="frost new-first" onClick={()=>create()}><Plus size={22}/> 写张便签</button>}
      </div>
    </div>
    {edge&&<div className={'hotspot reveal '+edge}>松开收起</div>}
    <footer className="frost dock">
      <div className="swatches">
        {Object.keys(papers).map(kind=><Swatch key={kind} kind={kind} label="新建 · " onClick={()=>create(kind)}/>)}
      </div><i className="line"/>
      <Icon name="整理便签" icon={SortAscending} onClick={tidy}/>
      <Icon name="侧边收纳" icon={SidebarSimple} onClick={()=>drawer('all')}/>
      <Icon name="切换壁纸" icon={Images} onClick={()=>open('walls')}/>
      <Icon name="回收站" icon={Trash} onClick={()=>open('trash')}/>
    </footer>
  </>
}
const walls={cream:'暖白',lake:'湖畔', ridge:'雪山', linen:'亚麻', foam:'薄荷' }
function Wallpapers({value,choose}) {
  return <div className="walls">{Object.entries(walls).map(([id,title])=>
    <button key={id} onClick={()=>choose(id)} className={'bg '+id+(id===value?' chosen':'')}><span>{title}</span></button>)}</div>
}
function FindNotes({trash,notes,restore,show}) {
  const [query,search]=useState('')
  const results=notes.filter(n=>n.deleted===trash&&(n.title+'\n'+n.text).toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    <input autoFocus placeholder="搜索标题和正文" className="query" value={query} onChange={e=>search(e.target.value)}/>
    <div className="results">
      {!results.length&&<p>{trash&&!query?'回收站是空的':'没有找到相关便签'}</p>}
      {results.map(n=><button key={n.id} className="summary" onClick={()=>trash?restore(n):show(n)}>
        <i className={'swatch '+n.style}><span className="surface"/></i>
        <span>{preview(n)}<small>{n.text}</small></span>
        {trash?<><ArrowUUpLeft/>恢复</>:n.hidden?'已收起':n.wallOnly?'便签墙':'桌面'}
      </button>)}
    </div>
  </>
}
const nav=[[Note,'便签墙'],[CalendarDots,'每日计划'],[BookOpenText,'笔记']]
const labels={settings:'设置',search:'查找便签',trash:'回收站',walls:'切换壁纸'}
function App({data}) {
  const [state,commit]=useState(()=>prepareStudio(data))
  function setState(fn){commit(previous=>normalizeDesktop(fn(previous)))}
  const {settings,notes}=state
  const [tab,setTab]=useState(0), [panel,open]=useState(!host&&location.hash==='#settings'?'settings':null),[focus,setFocus]=useState(null),[side,drawer]=useState()
  const [task,locate]=useState(), [cat,remind]=useState(),[error,failed]=useState(false),[toast,flash]=useState(null)
  const [level,order]=useState({})
  const [small,compact]=useState(true)
  const [visited,visit]=useState({})
  const visible=notes.filter(n=>!n.hidden&&!n.deleted&&!n.wallOnly)
  const front=visible.find(n=>n.id===state.front)
  const folded=!front&&notes.some(n=>n.hidden&&!n.deleted)
  const mode=!small?'wall':tab||panel||side?'panel':'mini'
  function go(next) {
    setTab(next)
    if(next)visit(v=>v[next]?v:{...v,[next]:true})
  }
  function shrink(){
    compact(true);go(0);drawer(null);open(null);setFocus(null)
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
    if(p.wallOnly!=null&&p.hidden===undefined)info(p.wallOnly?'已收回便签墙':'已放到桌面')
  }
  function restoreBookmark(id) {
    patch(id,{hidden:null,wallOnly:false})
    bring(id)
    setFocus(id)
  }
  function reveal(n) {
    go(0);close();drawer(null)
    patch(n.id,{hidden:null,deleted:false,...(small?{wallOnly:false}:{})})
    bring(n.id)
    if(host&&small&&n.desktop)host.window({focusNote:n.id})
    setFocus(n.id)
  }
  function create(kind,desktop=false) {
    const s=current.current
    const n=newNote(kind||s.settings.paper,s.notes.filter(n=>!n.deleted).length,{wallOnly:!small&&!desktop})
    change(all=>[...all,n])
    if(!desktop){go(0);close();drawer(null)}
    bring(n.id)
    setFocus(n.id)
  }
  async function legacy() {
    try{
      const source=await host.importLegacy()
      if(!source)return
      const copies=legacyNotes(source)
      if(!copies.length)return info('未找到旧版便签')
      change(all=>[...all,...copies.map(n=>({...n,wallOnly:true}))])
      close();go(0);compact(false);info('已导入 '+copies.length+' 张便签，原文件已保留')
    }catch{info('无法读取旧版数据，请检查文件格式')}
  }
  function openTask(id) {
    if(id!=='demo'){go(1);locate(id);close();drawer(null)}
    remind(null)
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
  useEffect(()=>{
    const off=host?.subscribe(a=>{
      if(a.type==='new-note')create(null,a.desktop)
      if(a.type==='edge')drawer(a.side)
      if(a.type==='restore-note')restoreBookmark(a.id)
      if(a.type==='navigate'){
        close();drawer(null)
        if(a.panel)open(a.panel)
        if(a.drawer)drawer(a.drawer)
        if(a.tab)go(a.tab)
        if(a.wall){go(0);compact(false)}
      }
      if(a.type==='focus-task')openTask(a.id)
      if(a.type==='patch-note')patch(a.id,a.patch,a)
      if(a.type==='save-error')failed(true)
      if(a.type==='save-ok')failed(false)
    })
    function poll(){
      const s=current.current
      const {value,due}=pollReminders(s.planner,new Date())
      if(s.planner!==value)update({planner:value})
      if(due.length) {
        if(host)host.remind(due)
        else remind({items:due,animate:s.settings.animate})
      }
    }
    poll()
    const t=setInterval(poll,2500)
    function key(e) {
      if(document.querySelector('.update-dialog[open]'))return
      if(e.key==='Escape'&&!document.querySelector('dialog[open]')){close();drawer(null);remind(null)}
      if(e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='n'){e.preventDefault();create()}
      if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();open('search')}
    }
    const hash=()=>{if(!host&&location.hash==='#settings')open('settings')}
    window.addEventListener('hashchange',hash)
    window.addEventListener('keydown',key)
    return ()=>{off?.();clearInterval(t);window.removeEventListener('keydown',key);window.removeEventListener('hashchange',hash)}
  },[])
  const filtered=notes.filter(n=>!n.deleted&&n.hidden&&(side==='all'||side===n.hidden))
  const controls={create,patch,settings,go,open,drawer,focus,wall:()=>compact(false)}
  return <main className={'app mode-'+mode+(host?' is-host':' in-browser')} style={{'--note-font':face(settings.font),'--note-size':(small?Math.max(15,settings.size-6):settings.size)+'px'}}>
    {small&&<div className="mini-stage" hidden={!!tab||!!panel||!!side}>
      {host||!visible.length?<Mini {...controls} note={front}/>:
        <BrowserDesk {...controls} notes={visible} level={level} bring={bring}/>}
    </div>}
    {!host&&!tab&&!panel&&!side&&['left','right'].map(edge=><Bookmarks key={edge} side={edge}
      notes={notes.filter(n=>!n.deleted&&n.hidden===edge)} onOpen={note=>restoreBookmark(note.id)}/>)}
    {!small&&<>
    <div className={'wallpaper bg '+settings.wall}/>
    <header className="topbar frost">
      <div className="brand" onDoubleClick={()=>host?.window('maximize')}><img src="./mark.svg" alt=""/>StickyNote</div>
      <nav>{nav.map(([Glyph,label],i)=><button key={i} className={i===tab?'current':''} onClick={()=>{go(i);drawer(null)}}>
        <Glyph size={19} weight={i===tab?'fill':'regular'}/>{label}</button>)}</nav>
      <div className="right">
        <SmallButton shrink={shrink}/>
        <Icon icon={MagnifyingGlass} name="查找便签" onClick={()=>open('search')}/>
        <Icon icon={GearSix} name="设置" onClick={()=>open('settings')}/>
        <button className="primary add" onClick={()=>create()}><Plus size={18} weight="bold"/><span>新建便签</span></button>
        {host&&<div className="window-buttons">
          <Icon icon={Minus} name="最小化" onClick={()=>host.window('minimize')}/>
          <Icon icon={Square} name="最大化或还原" onClick={()=>host.window('maximize')}/>
          <Icon icon={X} name="关闭到托盘" onClick={()=>host.window('close')}/>
        </div>}
      </div>
    </header>
    <section className="view board" hidden={tab!==0}>
      <Wall {...{notes,settings,patch,create,open,focus,bring,level,drawer}} tidy={()=>{
        const before=new Map(notes.map(n=>[n.id,{x:n.x,y:n.y,angle:n.angle}]))
        change(arrange)
        info('已整理可移动的便签',()=>change(all=>all.map(n=>({...n,...before.get(n.id)}))))
      }}/>
    </section>
    </>}
    <div className={small?'mini-panel frost':'full-panel'} hidden={!tab||!!(small&&(panel||side))}>
      {small&&<PanelBar go={go} tab={tab} back={shrink}/>}
      <section className={small?'mini-panel-content':'view'} hidden={tab!==1}>
        {visited[1]&&<React.Suspense fallback={null}><Planner value={state.planner} onChange={planner=>update({planner})} focusTaskId={task} onFocusHandled={()=>locate(null)}/></React.Suspense>}
      </section>
      <section className={small?'mini-panel-content':'view'} hidden={tab!==2}>
        {visited[2]&&<React.Suspense fallback={null}><Notebook books={state.books} onChange={books=>update({books})}/></React.Suspense>}
      </section>
    </div>
    {side&&<><div className="dismiss" onClick={()=>drawer(null)}/><Drawer notes={filtered} settings={settings} side={side==='left'?'left':'right'} auto={side!=='all'} patch={(id,p)=>{
      patch(id,p.hidden===null&&small?{...p,wallOnly:false}:p)
      if(p.hidden===null) {bring(id);if(small||filtered.length===1)drawer(null)}
    }} close={()=>drawer(null)}/></>}
    {panel&&<div className="overlay" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
      <section role="dialog" aria-label={labels[panel]} className={panel==='settings'?'dialog pref-dialog':'dialog frost'}>
        {panel!=='settings'&&<div className="pop-title"><h2>{labels[panel]}</h2><Icon icon={X} name="关闭" onClick={close}/></div>}
        {panel==='settings'&&<Settings small={small} settings={settings} close={close} apply={settings=>{update({settings});close()}} legacy={legacy}
          demo={animate=>remind({items:[{id:'demo',title:'小猫提醒预览',time:new Date().toTimeString().slice(0,5),minutes:0}],animate})}/>}
        {panel==='walls'&&<Wallpapers value={settings.wall} choose={wall=>{update({settings:{...settings,wall}});close()}}/>}
        {['search','trash'].includes(panel)&&<FindNotes notes={notes} trash={panel==='trash'} show={reveal} restore={reveal}/>}
      </section>
    </div>}
    {cat&&<div className="cat"><CatReminder {...cat} onClose={()=>remind(null)} onOpen={openTask}/></div>}
    {host?.update&&<UpdateDialog/>}
    {error?<div className="toast">保存失败，内容暂留在窗口中 <button onClick={()=>save(state)}>重试</button></div>:
      toast&&<div className="toast">{toast}{history.current&&<button onClick={()=>{history.current();flash(null)}}>撤销</button>}</div>}
  </main>
}

function Child({data}) {
  const [value,sync]=useState(data)
  const pending=useRef([]), serial=useRef(0), source=useRef(crypto.randomUUID())
  const {settings,note,notes,due}=value
  useEffect(()=>host.subscribe(a=>{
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
  if(host.role==='reminder')return <CatReminder items={due} animate={settings.animate} onClose={close} onOpen={id=>host.send({type:'focus-task',id}).then(close)}/>
  if(host.role==='bookmarks')return <Bookmarks notes={notes} side={host.id}
    onExpand={expand=>host.bookmark({expand})} onOpen={n=>host.bookmark({open:n.id})}/>
  const navigate=options=>host.send({type:'navigate',...options})
  return <Mini note={note} patch={patch} settings={settings} focus={note.id}
    create={()=>host.send({type:'new-note',desktop:true})} go={tab=>navigate({tab})}
    open={panel=>navigate({panel})} drawer={drawer=>navigate({drawer})} wall={()=>navigate({wall:true})}/>
}
const root=createRoot(document.getElementById('root'))
async function start(){
  const data=host?await host.load():JSON.parse(localStorage.getItem('sticky-v1'))
  if(host&&host.role!=='main')root.render(<Child data={data}/>)
  else root.render(<App data={data}/>)
}
start().catch(()=>root.render(<p className="frost">无法打开本机数据，原文件已保留。<button onClick={()=>location.reload()}>重试</button></p>))
