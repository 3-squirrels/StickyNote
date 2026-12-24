import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft, BookOpenText, CalendarDots, DotsSix, DotsThree, ArrowsOutSimple, GearSix,
  Archive, MagnifyingGlass, Plus, PushPin, SidebarSimple, Trash, X} from '@phosphor-icons/react'
import {Paper,Icon,host} from './Paper'
import {clamp} from './model'
import {edgeHeight,topEdges} from './topEdges.mjs'
import './mini.css'

function Today({show}) {
  const [date,setDate]=useState(()=>new Date())
  useEffect(()=>{
    const timer=setInterval(()=>setDate(new Date()),60000)
    return ()=>clearInterval(timer)
  },[])
  const day = date.getMonth()+1+'月'+date.getDate()+'日'
  const weekday = '周'+'日一二三四五六'[date.getDay()]
  return <div className="mini-date-slot">
    <button className="mini-date" title="每日计划" aria-label={day+' '+weekday+' 每日计划'} onClick={show}>
      <CalendarDots size={15} weight="bold"/>
      {day}<span>{weekday}</span>
    </button>
  </div>
}

function MiniMenu({close,go,open,archive}) {
  const el=useRef()
  useEffect(()=>{
    const outside=e=>{if(!el.current?.contains(e.target))close()}
    const escape=e=>{if(e.key==='Escape')close()}
    window.addEventListener('pointerdown',outside)
    window.addEventListener('keydown',escape)
    return ()=>{
      window.removeEventListener('pointerdown',outside)
      window.removeEventListener('keydown',escape)
    }
  },[close])
  const options=[
    [MagnifyingGlass,'全部便签',()=>open('search')],
    [CalendarDots,'每日计划',()=>go(1)],[BookOpenText,'笔记',()=>go(2)],
    [Archive,'收起这张',archive],
    [Trash,'回收站',()=>open('trash')],[GearSix,'设置',()=>open('settings')]
  ]
  return <div className="mini-menu frost menu-list" ref={el}>
    {options.map(([Glyph,label,run])=><button key={label} onClick={()=>{close();run()}}><Glyph/>{label}</button>)}
  </div>
}

const dimensions={width:328,height:324}
function fitCard(rect) {
  const width=clamp(rect.width,Math.min(288,innerWidth),innerWidth)
  const height=clamp(rect.height,Math.min(252,innerHeight),innerHeight)
  return {width,height,left:clamp(rect.left,0,innerWidth-width),top:clamp(rect.top,0,innerHeight-height)}
}

// In the browser all notes share a viewport. In Tauri each has a native window.
export function BrowserDesk({notes,level,bring,...props}) {
  const slots=useRef(null)
  const [,refresh]=useState(0)
  useEffect(()=>{
    const resized=()=>refresh(r=>r+1)
    window.addEventListener('resize',resized)
    return ()=>window.removeEventListener('resize',resized)
  },[])
  const positions=new Map()
  const placed=[]
  const arriving=note=>slots.current&&!slots.current.has(note.id)
  // Respect manually placed windows on load. Only returning notes yield their spot.
  for(const note of notes){
    if(note.browserRect&&!arriving(note))positions.set(note.id,fitCard(note.browserRect))
  }
  const occupied=rect=>[...positions.values()].some(r=>Math.abs(r.left-rect.left)<32&&Math.abs(r.top-rect.top)<32)
  for(const note of [...notes.filter(n=>!arriving(n)),...notes.filter(arriving)]){
    if(positions.has(note.id))continue
    const saved=note.browserRect||note.autoRect
    if(saved&&!occupied(fitCard(saved))){
      positions.set(note.id,fitCard(saved))
      continue
    }
    const cached=slots.current?.get(note.id)
    if(cached&&!occupied(fitCard(cached)))positions.set(note.id,fitCard(cached))
  }
  for(const note of notes){
    if(!positions.has(note.id)){
      const arranged=[...positions.values()]
      const {width,height}=note.browserRect||note.autoRect||dimensions
      const center={left:(innerWidth-width)/2,top:(innerHeight-height)/2,width,height}
      const candidates=[center]
      for(const r of arranged) {
        candidates.push({width,height,left:r.left+r.width,top:r.top},{width,height,left:r.left-width,top:r.top},
          {width,height,left:r.left,top:r.top+r.height},{width,height,left:r.left,top:r.top-height})
      }
      for(const left of [0,innerWidth-width])for(const top of [0,innerHeight-height])candidates.push({width,height,left,top})
      const overlap=r=>arranged.reduce((total,b)=>total+
        Math.max(0,Math.min(r.left+r.width,b.left+b.width)-Math.max(r.left,b.left))*
        Math.max(0,Math.min(r.top+r.height,b.top+b.height)-Math.max(r.top,b.top)),0)
      const options=candidates.map(fitCard).sort((a,b)=>overlap(a)-overlap(b))
      const rect=options.find(r=>!occupied(r))||options[0]
      if(!note.autoRect||arriving(note))placed.push([note.id,note.browserRect?{browserRect:rect}:{autoRect:rect}])
      positions.set(note.id,rect)
    }
  }
  useEffect(()=>{
    slots.current=positions
    for(const [id,patch] of placed)props.patch(id,patch)
  })
  return notes.map((note,i)=>
    <Mini {...props} key={note.id} note={note} bounds={positions.get(note.id)}
      zIndex={(note.top?1000000:0)+(level[note.id]||i+1)} raise={()=>bring(note.id)}/>)
}

export function BrowserTopDock({notes,...props}) {
  const [,refresh]=useState(0)
  useEffect(()=>{
    const resized=()=>refresh(n=>n+1)
    window.addEventListener('resize',resized)
    return ()=>window.removeEventListener('resize',resized)
  },[])
  const cards=notes.map(note=>({note,bounds:fitCard({...dimensions,left:(innerWidth-dimensions.width)/2,
    ...(note.browserRect||note.autoRect),top:0})}))
  const edges=topEdges(cards.map(({note,bounds})=>({id:note.id,x:bounds.left,width:bounds.width})))
  return cards.map(({note,bounds})=><TopNote key={note.id} note={note} bounds={bounds}
    edge={edges.get(note.id)} {...props}/>)
}

export function TopEdge({note,edge,origin=0,shown=false,enter}) {
  return <button className="top-dock-trigger" aria-label={'展开顶部便签 · '+(note.title||'空白便签')}
    aria-expanded={shown} style={{left:origin+edge.left,width:edge.width,height:edgeHeight}} onClick={enter}>
    <span aria-hidden="true" className={'top-edge-paper '+note.style}>
      <span className="surface"/><span className="paper-layer"/>
    </span>
  </button>
}

function TopNote({note,bounds,edge,...props}) {
  const [shown,reveal]=useState(false)
  const moving=useRef(false),timer=useRef()
  const enter=()=>{clearTimeout(timer.current);reveal(true)}
  const leave=()=>{
    clearTimeout(timer.current)
    if(!moving.current)timer.current=setTimeout(()=>reveal(false),180)
  }
  useEffect(()=>()=>clearTimeout(timer.current),[])
  return <div onPointerEnter={enter} onPointerLeave={leave} onFocus={enter} onBlur={e=>{
    if(!e.currentTarget.contains(e.relatedTarget))leave()
  }}>
    <TopEdge note={note} edge={edge} origin={bounds.left} shown={shown} enter={enter}/>
    {shown&&<Mini {...props} note={note} bounds={bounds} zIndex={2000000}
      onMoving={value=>{moving.current=value;if(value)clearTimeout(timer.current)}}/>}
  </div>
}

export function Mini({note,create,patch,settings,go,open,focus,bounds,zIndex,raise,onMoving}) {
  const [menu,show]=useState(false)
  const [pos,move]=useState(null)
  function start(e) {
    const target=e.target
    const resize=target.closest('.mini-resize')
    if(note.locked||e.button!==0||!e.isPrimary||!e.currentTarget.contains(target))return
    if(!resize&&target.closest('button:not(.mini-grab),textarea,input,select,a,.tools,.sticker-edit,.mini-menu,.photo,.paper-pop'))return
    // Leave a scrollbar drag to the paper, without disabling drags on blank space.
    if(target.matches('.writing')&&e.clientX-target.getBoundingClientRect().left>=target.clientWidth)return
    e.preventDefault()
    const el=e.currentTarget
    const x=e.clientX,y=e.clientY
    onMoving?.(true)
    const send=(action,p)=>{
      // Some pointer sources report (0, 0) for every screen coordinate.
      const point=p.screenX||p.screenY?{x:p.screenX,y:p.screenY}
        :{x:window.screenX+p.clientX,y:window.screenY+p.clientY}
      host.gesture({action,...point})
    }
    if(host)send(resize?'resize':'move',e)
    el.setPointerCapture(e.pointerId)
    el.classList.add('dragging')
    const rect=p=>{
      const dx=p.clientX-x,dy=p.clientY-y
      return fitCard(resize?{...bounds,width:bounds.width+dx,height:bounds.height+dy}
        :{...bounds,left:bounds.left+dx,top:bounds.top+dy})
    }
    el.onpointermove=p=>host?send('change',p):move(rect(p))
    el.onlostpointercapture=el.onpointercancel=el.onpointerup=p=>{
      el.onpointermove=el.onlostpointercapture=el.onpointercancel=el.onpointerup=null
      el.classList.remove('dragging')
      const cancel=p.type!=='pointerup'
      onMoving?.(false)
      if(host){send(cancel?'cancel':'end',p);return}
      move(null)
      if(cancel||(!resize&&p.clientX===x&&p.clientY===y))return
      const result=rect(p)
      const hidden=resize?note.hidden:
        result.left<=8?'left':result.left+result.width>=innerWidth-8?'right':result.top<=8?'top':null
      // Side bookmarks return to the desk position before docking. The top dock follows x.
      const sideDock=!resize&&(hidden==='left'||hidden==='right')
      patch(note.id,{hidden,browserRect:sideDock?bounds:result})
    }
  }
  return <div className={'mini-window'+(host?' native':'')+(menu?' has-menu':'')}
    style={host?undefined:{...(pos||bounds),zIndex}} onPointerDownCapture={raise} onPointerDown={start}>
    <Paper key={note.id} note={note} patch={p=>patch(note.id,p)} settings={settings}
      focus={focus===note.id} mini={{open,go}}>
      <div className="mini-top">
        <Today show={()=>go(1)}/>
        <div className="note-window-actions" role="group" aria-label="便签窗口操作">
          <Icon name={note.top?'取消桌面置顶':'在电脑桌面置顶'} icon={PushPin}
            weight="regular" active={!!note.top} aria-pressed={!!note.top} onClick={()=>patch(note.id,{top:!note.top})}/>
          <Icon name="收至右侧" icon={SidebarSimple} data-dock="right"
            onClick={()=>patch(note.id,{hidden:'right',archived:false})}/>
          <Icon name={note.hidden==='top'?'取消顶部自动隐藏':'收至顶部并自动隐藏'} icon={SidebarSimple}
            weight="regular" data-dock="top"
            active={note.hidden==='top'} aria-pressed={note.hidden==='top'}
            onClick={()=>patch(note.id,{hidden:note.hidden==='top'?null:'top',archived:false})}/>
        </div>
        <Icon icon={Plus} name="新建便签" onClick={()=>create()}/>
        <Icon icon={DotsThree} name="打开菜单" onClick={()=>show(true)}/>
        {host&&<Icon icon={X} name={host.role==='note'?'收起便签':'关闭窗口'} onClick={()=>host.window('close')}/>}
      </div>
      {!note.locked&&<>
        <Icon icon={DotsSix} name="拖动便签" className="mini-grab"/>
        <Icon icon={ArrowsOutSimple} name="调整便签大小" className="mini-resize"/>
      </>}
    </Paper>
    {menu&&<MiniMenu {...{go,open}} archive={()=>patch(note.id,{archived:true})} close={()=>show(false)}/>}
  </div>
}

export function PanelBar({go,tab,back}) {
  return <div className="panel-bar">
    <button className="mini-back" onClick={back}><ArrowLeft size={16}/>便签</button>
    {[[CalendarDots,'每日计划'],[BookOpenText,'笔记']].map(([Glyph,label],i)=>
      <button key={label} aria-pressed={tab===i+1} className={tab===i+1?'active':''} onClick={()=>go(i+1)}>
        <Glyph size={16}/>{label}
      </button>)}
  </div>
}
