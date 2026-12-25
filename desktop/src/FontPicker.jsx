import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {CaretDown,Check} from '@phosphor-icons/react'
import {face,fonts} from './model'

const choices=[['','跟随设置'],...Object.entries(fonts)]
const rowHeight=35

export function FontSample({name,font,selected}) {
  return <>
    <span>{name}</span>
    <span aria-hidden style={{fontFamily:face(font)}}>风和日暖</span>
    {selected&&<Check size={15} weight="bold"/>}
  </>
}

export default function FontPicker({value,defaultFont,change}) {
  const id=useId()
  const menu=useRef(null)
  const [open,setOpen]=useState(false)
  const [cursor,point]=useState(0)
  const close=()=>setOpen(false)
  function show() {
    point(Math.max(0,choices.findIndex(([key])=>key===value)))
    setOpen(true)
  }
  function choose(key) {
    close()
    change(key||null)
  }
  useLayoutEffect(()=>{
    const list=menu.current
    if(!list)return
    const middle=Math.floor(list.clientHeight/rowHeight/2)
    list.scrollTop=(cursor-middle)*rowHeight
  },[cursor,open])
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
    <button type="button" className="note-font-trigger" role="combobox" aria-label="单张字体"
      aria-expanded={open} aria-controls={open?id:undefined} aria-activedescendant={open?id+'-'+cursor:undefined}
      onBlur={e=>{if(!e.relatedTarget?.closest('.tools,.note-typography'))close()}}
      onClick={open?close:show} onKeyDown={navigate}>
      {fonts[value]||'跟随设置'}<CaretDown size={14} weight="bold"/>
    </button>
    {open&&<div id={id} ref={menu} role="listbox" aria-label="单张字体" className="type-choices note-font-menu"
      style={{'--row-height':rowHeight+'px'}} onMouseDown={e=>e.preventDefault()}>
      {choices.map(([key,name],i)=><button type="button" key={key} id={id+'-'+i} role="option" tabIndex={-1}
        aria-selected={value===key} data-active={cursor===i} onClick={()=>choose(key)}>
        <FontSample name={name} font={key||defaultFont} selected={value===key}/>
      </button>)}
    </div>}
  </>
}
