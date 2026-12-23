import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {CaretDown,Check} from '@phosphor-icons/react'
import {face,fonts} from './model'

const choices=[['','跟随设置'],...Object.entries(fonts)]
const rowHeight=35,frame=6

export function FontSample({name,font,selected}) {
  return <>
    <span>{name}</span>
    <span aria-hidden style={{fontFamily:face(font)}}>风和日暖</span>
    {selected&&<Check size={15} weight="bold"/>}
  </>
}

export default function FontPicker({value,defaultFont,change}) {
  const id=useId()
  const trigger=useRef(null)
  const menu=useRef(null)
  const [position,place]=useState(null)
  const [cursor,point]=useState(0)
  const open=!!position
  const close=()=>place(null)
  function positionMenu() {
    // The popup scrolls in a small note. Place the list outside its clipping area.
    const rect=trigger.current.getBoundingClientRect()
    const above=rect.top,below=window.innerHeight-rect.bottom
    const width=trigger.current.parentElement.clientWidth
    const edge=above>=below?{bottom:window.innerHeight-rect.top+5}:{top:rect.bottom+5}
    // Keep an 8px window margin and a 5px gap. Only show whole rows.
    const room=Math.max(above,below)-13-frame*2
    const rows=Math.max(1,Math.min(6,Math.floor(room/rowHeight)))
    place({...edge,left:rect.left,width,maxHeight:rows*rowHeight+frame*2})
  }
  function show() {
    point(Math.max(0,choices.findIndex(([key])=>key===value)))
    positionMenu()
  }
  function choose(key) {
    close()
    change(key||null)
  }
  useLayoutEffect(()=>{
    if(!open)return
    window.addEventListener('resize',positionMenu)
    window.addEventListener('blur',close)
    return ()=>{
      window.removeEventListener('resize',positionMenu)
      window.removeEventListener('blur',close)
    }
  },[open])
  useLayoutEffect(()=>{
    const list=menu.current
    if(!list)return
    const middle=Math.floor(list.clientHeight/rowHeight/2)
    list.scrollTop=(cursor-middle)*rowHeight
  },[cursor,position])
  function navigate(e) {
    if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      e.preventDefault()
      if(!open)show()
      else point(i=>Math.max(0,Math.min(choices.length-1,i+(e.key==='ArrowDown'?1:-1))))
    }else if(open&&['Escape','Home','End','Enter',' '].includes(e.key)){
      e.preventDefault()
      e.stopPropagation()
      if(e.key==='Escape')close()
      else if(e.key==='Home'||e.key==='End')point(e.key==='Home'?0:choices.length-1)
      else choose(choices[cursor][0])
    }
  }
  return <>
    <button type="button" ref={trigger} className="note-font-trigger" role="combobox" aria-label="单张字体"
      aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open?id+'-'+cursor:undefined}
      onBlur={close} onClick={open?close:show} onKeyDown={navigate}>
      {fonts[value]||'跟随设置'}<CaretDown size={14} weight="bold"/>
    </button>
    {open&&createPortal(<div id={id} ref={menu} role="listbox" aria-label="单张字体" className="type-choices note-font-menu"
      style={{...position,borderWidth:frame,'--row-height':rowHeight+'px'}} onMouseDown={e=>e.preventDefault()}>
      {choices.map(([key,name],i)=><button type="button" key={key} id={id+'-'+i} role="option" tabIndex={-1}
        aria-selected={value===key} data-active={cursor===i} onClick={()=>choose(key)}>
        <FontSample name={name} font={key||defaultFont} selected={value===key}/>
      </button>)}
    </div>,document.body)}
  </>
}
