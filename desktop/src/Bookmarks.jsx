import React,{useEffect,useRef,useState} from 'react'
import {Decoration} from './Paper'
import {face,fonts,papers,preview} from './model'
import './bookmarks.css'

export default function Bookmarks({notes,side,onOpen,onExpand}) {
  const [active,peek]=useState(null)
  const timer=useRef()
  function enter(id) {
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
    if(active===null)return
    // Resizing a right-anchored native window can briefly move the pointer out.
    clearTimeout(timer.current)
    timer.current=setTimeout(collapse,150)
  }
  useEffect(()=>()=>clearTimeout(timer.current),[])
  useEffect(()=>{
    if(active!==null&&!notes.some(n=>n.id===active))collapse()
  },[active,notes])
  if(!notes.length)return null
  return <div className="bookmarks-root" data-side={side} role="group"
    aria-label={side==='left'?'左侧收起的便签':'右侧收起的便签'} onPointerLeave={leave}>
    {notes.map(note=>{
      const label=preview(note)
      const kind=Object.hasOwn(papers,note.style)?note.style:'butter'
      const font=Object.hasOwn(fonts,note.font)?face(note.font):undefined
      return <button key={note.id} type="button" className="bookmark-tab"
        data-paper={kind} data-peek={active===note.id?'':undefined}
        aria-label={'打开便签 · '+label}
        onPointerEnter={()=>enter(note.id)}
        onFocus={e=>{if(e.target.matches(':focus-visible'))enter(note.id)}}
        onBlur={leave}
        onClick={()=>{onOpen(note);collapse()}}>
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
