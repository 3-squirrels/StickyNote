import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Decoration,host} from './Paper'
import {clamp,face,fonts,papers,preview} from './model'
import {bookmarkPositions,moveBookmark} from './bookmarkPositions'
import './bookmarks.css'

export default function Bookmarks({notes,side,onOpen,onExpand,onMove,position,onPosition}) {
  const [active,peek]=useState(null)
  const [offset,place]=useState(null)
  const [,refresh]=useState(0)
  const timer=useRef()
  const root=useRef()
  const drag=useRef(null)
  const suppressClick=useRef(false)
  const measurePreview=host?.platform==='win32' && host.role==='bookmarks'
  useLayoutEffect(()=>{
    if(!measurePreview||active===null)return
    const tab=root.current?.querySelector('.bookmark-tab[data-peek]')
    if(!tab)return
    // Match the native region to the tab, including font changes after load.
    let width=0
    const measure=()=>{
      const next=Math.ceil(tab.getBoundingClientRect().width)
      if(next && next!==width){
        width=next
        onExpand?.(true,width)
      }
    }
    measure()
    const observer=new ResizeObserver(measure)
    observer.observe(tab)
    return ()=>observer.disconnect()
  },[active,measurePreview,onExpand])
  function enter(id) {
    if(drag.current)return
    clearTimeout(timer.current)
    peek(id)
    if(!measurePreview && active===null)onExpand?.(true)
  }
  function collapse() {
    clearTimeout(timer.current)
    peek(null)
    onExpand?.(false)
  }
  function leave() {
    if(active===null||drag.current)return
    // Resizing a right-anchored native window can briefly move the pointer out.
    clearTimeout(timer.current)
    timer.current=setTimeout(collapse,150)
  }
  const positions=onMove?null:bookmarkPositions(notes,position,innerHeight)
  function start(e,id) {
    if(e.button!==0||!e.isPrimary||drag.current)return
    const point=p=>p.screenX||p.screenY?{x:p.screenX,y:p.screenY}
      :{x:window.screenX+p.clientX,y:window.screenY+p.clientY}
    const initial=point(e)
    const target=e.currentTarget
    const rail=root.current
    const scroll=rail.scrollTop
    clearTimeout(timer.current)
    suppressClick.current=false
    drag.current={moved:false}
    target.setPointerCapture(e.pointerId)
    onMove?.({action:'start',id,top:target.getBoundingClientRect().top,...initial})
    const nextTop=p=>clamp(positions[id]+p.clientY-e.clientY+rail.scrollTop-scroll,
      0,Math.max(0,rail.scrollHeight-target.offsetHeight))
    target.onpointermove=p=>{
      // Sliding horizontally over the preview is still a click.
      if(Math.abs(point(p).y-initial.y)>6)drag.current.moved=true
      if(!drag.current.moved)return
      suppressClick.current=true
      if(onMove)onMove({action:'change',id,...point(p)})
      else place({id,top:nextTop(p)})
    }
    target.onpointerup=target.onpointercancel=target.onlostpointercapture=p=>{
      target.onpointermove=target.onpointerup=target.onpointercancel=target.onlostpointercapture=null
      const cancel=p.type!=='pointerup'
      const moved=drag.current.moved
      drag.current=null
      if(onMove)onMove({action:cancel||!moved?'cancel':'end',id,...point(p)})
      else if(moved&&!cancel)onPosition?.(moveBookmark(positions,id,nextTop(p),innerHeight))
      place(null)
      if(moved)collapse()
    }
  }
  useEffect(()=>()=>clearTimeout(timer.current),[])
  useEffect(()=>{
    const resized=()=>refresh(n=>n+1)
    window.addEventListener('resize',resized)
    return ()=>window.removeEventListener('resize',resized)
  },[])
  useEffect(()=>{
    if(active!==null&&!notes.some(n=>n.id===active))collapse()
  },[active,notes])
  if(!notes.length)return null
  return <div className="bookmarks-root" data-side={side} role="group"
    ref={root} data-independent={positions?'':undefined}
    aria-label={side==='left'?'左侧收起的便签':'右侧收起的便签'} onPointerLeave={leave}>
    {notes.map(note=>{
      const label=preview(note)
      const kind=Object.hasOwn(papers,note.style)?note.style:'butter'
      const font=Object.hasOwn(fonts,note.font)?face(note.font):undefined
      const moving=offset?.id===note.id
      return <button key={note.id} type="button" className="bookmark-tab"
        style={positions?{top:moving?offset.top:positions[note.id],zIndex:moving?1:undefined}:undefined}
        data-paper={kind} data-peek={active===note.id?'':undefined}
        aria-label={'打开便签 · '+label}
        aria-description="单击取回，上下拖动调整位置"
        title={host?.platform==='win32'?undefined:'单击取回，上下拖动调整位置'}
        onPointerDown={e=>start(e,note.id)}
        onPointerEnter={()=>enter(note.id)}
        onFocus={e=>{if(e.target.matches(':focus-visible'))enter(note.id)}}
        onBlur={leave}
        onClick={e=>{
          if(suppressClick.current&&e.detail!==0){suppressClick.current=false;return}
          onOpen(note);collapse()
        }}>
        <span className="bookmark-slip">
          <span className={'bookmark-stock '+kind} aria-hidden="true">
            <span className="surface"/><span className="paper-layer"/>
            <Decoration kind={kind}/>
          </span>
          <span className="bookmark-caption" style={{fontFamily:font}}>{label}</span>
        </span>
      </button>
    })}
  </div>
}
