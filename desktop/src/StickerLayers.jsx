import React, {useLayoutEffect, useRef} from 'react'
import {createPortal} from 'react-dom'
import {ArrowUp, ArrowDown, ArrowLineUp, ArrowLineDown} from '@phosphor-icons/react'
import {clamp, moveSticker} from './model'

export default function StickerLayers({anchor, stickers, selected, change, close}) {
  const menu=useRef(null)
  const index=stickers.indexOf(selected)
  const items=[
    [ArrowUp, '上移一层', index+1],
    [ArrowDown, '下移一层', index-1],
    [ArrowLineUp, '置于顶层', stickers.length-1],
    [ArrowLineDown, '置于底层', 0],
  ]
  useLayoutEffect(()=>{
    const el=menu.current
    const position=()=>{
      const {width,height}=el.getBoundingClientRect()
      const {x,y}=anchor
      const left=x+width+12<=innerWidth ? x+4 : x-width-4
      const top=y+height+12<=innerHeight ? y+4 : y-height-4
      el.style.left=clamp(left,8,innerWidth-width-8)+'px'
      el.style.top=clamp(top,8,innerHeight-height-8)+'px'
    }
    position()
    const first=el.querySelector('button:enabled')
    const target=first || el
    target.focus({preventScroll:true})
    window.addEventListener('resize',position)
    window.addEventListener('pointerdown',close)
    window.addEventListener('blur',close)
    return ()=>{
      window.removeEventListener('resize',position)
      window.removeEventListener('pointerdown',close)
      window.removeEventListener('blur',close)
    }
  },[anchor,close])

  function key(e) {
    if(e.key==='Escape'||e.key==='Tab'){
      e.stopPropagation()
      if(e.key==='Escape')e.preventDefault()
      close()
      anchor.trigger.focus({preventScroll:true})
      return
    }
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
    e.preventDefault()
    const options=[...menu.current.querySelectorAll('button:enabled')]
    if(!options.length)return
    const next=options.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)
    const pos=e.key==='Home'?0:e.key==='End'?options.length-1:(next+options.length)%options.length
    options[pos].focus()
  }

  return createPortal(<div ref={menu} className="paper-pop frost menu-list" data-popup="layers"
    role="menu" aria-label="贴纸层级" tabIndex={-1} onKeyDown={key} onPointerDown={e=>e.stopPropagation()}
    onContextMenu={e=>{e.preventDefault();e.stopPropagation()}}>
    {items.map(([Icon,name,to])=><button key={name} type="button" role="menuitem" tabIndex={-1}
      disabled={to===index || !stickers[to]} onClick={()=>{
        change(moveSticker(stickers,index,to))
        anchor.trigger.focus({preventScroll:true})
      }}>
      <Icon aria-hidden/>{name}
    </button>)}
  </div>,document.body)
}
