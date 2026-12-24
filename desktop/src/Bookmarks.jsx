import React,{useEffect,useRef,useState} from 'react'
import {Decoration} from './Paper'
import {clamp,face,fonts,papers,preview} from './model'
import './bookmarks.css'

export default function Bookmarks({notes,side,onOpen,onExpand,onMove,position,onPosition}) {
  const [active,peek]=useState(null)
  const [offset,place]=useState(null)
  const [,refresh]=useState(0)
  const timer=useRef()
  const root=useRef()
  const drag=useRef(null)
  const suppressClick=useRef(false)
  function enter(id) {
    if(drag.current)return
    clearTimeout(timer.current)
    peek(id)
    if(active===null)onExpand?.(true)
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
  function start(e) {
    if(e.button!==0||!e.isPrimary)return
    const point=p=>p.screenX||p.screenY?{x:p.screenX,y:p.screenY}
      :{x:window.screenX+p.clientX,y:window.screenY+p.clientY}
    const initial=point(e)
    const top=root.current.getBoundingClientRect().top
    const target=e.currentTarget
    clearTimeout(timer.current)
    suppressClick.current=false
    drag.current={top,moved:false}
    target.setPointerCapture(e.pointerId)
    onMove?.({action:'start',...initial})
    const nextTop=p=>clamp(top+p.clientY-e.clientY,0,Math.max(0,innerHeight-root.current.offsetHeight))
    target.onpointermove=p=>{
      // Only the vertical axis moves the rail. Sliding over the preview is still a click.
      if(Math.abs(point(p).y-initial.y)>6)drag.current.moved=true
      if(!drag.current.moved)return
      suppressClick.current=true
      if(onMove)onMove({action:'change',...point(p)})
      else place(nextTop(p))
    }
    target.onpointerup=target.onpointercancel=target.onlostpointercapture=p=>{
      target.onpointermove=target.onpointerup=target.onpointercancel=target.onlostpointercapture=null
      const cancel=p.type!=='pointerup'
      const moved=drag.current.moved
      drag.current=null
      if(onMove)onMove({action:cancel||!moved?'cancel':'end',...point(p)})
      else if(moved&&!cancel)onPosition?.(nextTop(p))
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
  const top=offset??position
  const height=Math.min(innerHeight*.9,notes.length*40+8)
  return <div className="bookmarks-root" data-side={side} role="group"
    ref={root} style={Number.isFinite(top)?{top:clamp(top,0,Math.max(0,innerHeight-height)),transform:'none'}:undefined}
    aria-label={side==='left'?'左侧收起的便签':'右侧收起的便签'} onPointerLeave={leave}>
    {notes.map(note=>{
      const label=preview(note)
      const kind=Object.hasOwn(papers,note.style)?note.style:'butter'
      const font=Object.hasOwn(fonts,note.font)?face(note.font):undefined
      return <button key={note.id} type="button" className="bookmark-tab"
        data-paper={kind} data-peek={active===note.id?'':undefined}
        aria-label={'打开便签 · '+label}
        title="单击取回，上下拖动调整位置"
        onPointerDown={start}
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
