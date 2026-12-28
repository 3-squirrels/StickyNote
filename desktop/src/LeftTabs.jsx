import React,{useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {CaretDown,CaretUp,Check,Palette,Plus,Trash,X} from '@phosphor-icons/react'
import {clamp,tabColorFor,tabColors} from './model'
import {host} from './Paper'
import './leftTabs.css'

function tabLabel(tab,index) {
  const title=(tab.title||'').trim()
  if(title)return title
  const line=(tab.text||'').trim().split('\n')[0]?.trim()
  return line||String(index+1)
}

function TabMenu({anchor,tab,label,onColor,onDelete,close}) {
  const el=useRef(null)
  const [pos,setPos]=useState(null)
  const current=tabColorFor(tab)
  const custom=Object.hasOwn(tabColors,tab.tabColor)

  useLayoutEffect(()=>{
    const node=el.current
    if(!node)return
    const place=()=>{
      const {width,height}=node.getBoundingClientRect()
      const left=clamp(anchor.right+6,8,Math.max(8,innerWidth-width-8))
      const top=clamp(anchor.top-6,8,Math.max(8,innerHeight-height-8))
      setPos({left,top})
    }
    place()
    const observer=new ResizeObserver(place)
    observer.observe(node)
    window.addEventListener('resize',place)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('resize',place)
    }
  },[anchor])

  useEffect(()=>{
    const outside=e=>{if(!el.current?.contains(e.target))close()}
    const key=e=>{if(e.key==='Escape'){e.stopPropagation();close()}}
    window.addEventListener('pointerdown',outside,true)
    window.addEventListener('keydown',key,true)
    window.addEventListener('blur',close)
    return ()=>{
      window.removeEventListener('pointerdown',outside,true)
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('blur',close)
    }
  },[close])

  return createPortal(<div ref={el} className="tab-menu frost" role="dialog" aria-label={'标签设置 · '+label}
    style={pos||{left:anchor.right+6,top:anchor.top,visibility:'hidden'}}
    onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.stopPropagation()}>
    <div className="tab-menu-head">
      <span title={label}>{label}</span>
      <button type="button" className="tab-menu-close" aria-label="关闭标签菜单" onClick={close}><X size={13}/></button>
    </div>
    <div className="tab-menu-section">标签颜色</div>
    <div className="tab-swatches" role="group" aria-label="选择标签颜色">
      {Object.entries(tabColors).map(([key,info])=>{
        const selected=custom&&tab.tabColor===key
        return <button key={key} type="button" className="tab-swatch"
          aria-label={info.label} title={info.label} aria-pressed={selected}
          style={{'--swatch-bg':info.bg,'--swatch-edge':info.edge,'--swatch-ink':info.ink}}
          onClick={()=>{onColor(tab.id,key);close()}}>
          {selected&&<Check size={12} weight="bold"/>}
        </button>
      })}
    </div>
    {custom&&<button type="button" className="tab-menu-action"
      onClick={()=>{onColor(tab.id,null);close()}}>恢复跟随纸张颜色</button>}
    <hr/>
    <button type="button" className="tab-menu-action danger"
      onClick={()=>{onDelete(tab.id);close()}}>
      <Trash size={14}/>删除这张便签
    </button>
  </div>,document.body)
}

export default function LeftTabs({tabs,activeId,onSelect,onColor,onDelete,onCreate,hold}) {
  const listRef=useRef(null)
  const dragRef=useRef(null)
  const leaveTimer=useRef(null)
  const suppressClick=useRef(false)
  const [hovered,setHovered]=useState(null)
  const [menu,setMenu]=useState(null)
  const [scrollState,setScrollState]=useState({up:false,down:false})

  const closeMenu=useCallback(()=>setMenu(null),[])
  const clearLeave=useCallback(()=>{
    clearTimeout(leaveTimer.current)
    leaveTimer.current=null
  },[])
  const scheduleLeave=useCallback(()=>{
    clearLeave()
    leaveTimer.current=setTimeout(()=>setHovered(null),130)
  },[clearLeave])

  useEffect(()=>clearLeave,[clearLeave])

  const measureScroll=useCallback(()=>{
    const el=listRef.current
    if(!el)return
    const up=el.scrollTop>2
    const down=el.scrollTop+el.clientHeight<el.scrollHeight-2
    setScrollState(prev=>prev.up===up&&prev.down===down?prev:{up,down})
  },[])

  const handleScroll=useCallback(()=>{
    measureScroll()
    const list=listRef.current
    if(!list)return
    const listRect=list.getBoundingClientRect()
    setHovered(prev=>{
      if(!prev)return null
      const item=list.querySelector(`[data-tab-id="${CSS.escape(prev.id)}"]`)
      if(!item)return null
      const r=item.getBoundingClientRect()
      if(r.bottom<=listRect.top+2||r.top>=listRect.bottom-2)return null
      return {id:prev.id,right:r.right,top:r.top,height:r.height}
    })
  },[measureScroll])

  useLayoutEffect(()=>{
    const el=listRef.current
    if(!el)return
    measureScroll()
    const observer=new ResizeObserver(measureScroll)
    observer.observe(el)
    return ()=>observer.disconnect()
  },[measureScroll,tabs.length])

  useEffect(()=>{
    const el=listRef.current
    if(!el||!activeId)return
    const current=el.querySelector('.note-tab[aria-current="true"]')
    current?.scrollIntoView({block:'nearest'})
    measureScroll()
  },[activeId,tabs.length,measureScroll])

  useEffect(()=>{
    if(!menu)return
    if(!tabs.some(t=>t.id===menu.id))setMenu(null)
  },[menu,tabs])

  useEffect(()=>{
    if(!menu)return
    host?.window({holdDock:true})
    hold?.(true)
    return ()=>{
      host?.window({holdDock:false})
      hold?.(false)
    }
  },[menu,hold])

  const openMenu=(tab,el)=>{
    const r=el.getBoundingClientRect()
    setMenu({id:tab.id,right:r.right,top:r.top})
  }

  function startScroll(e) {
    if(e.button!==0||!e.isPrimary||e.target.closest('.note-tab-quick'))return
    const list=listRef.current
    if(!list||list.scrollHeight<=list.clientHeight+1)return
    const startY=e.clientY
    const startTop=list.scrollTop
    dragRef.current={moved:false}
    suppressClick.current=false
    const move=p=>{
      const dy=p.clientY-startY
      if(!dragRef.current?.moved&&Math.abs(dy)>6){
        dragRef.current.moved=true
        suppressClick.current=true
        list.style.scrollBehavior='auto'
      }
      if(dragRef.current?.moved){
        list.scrollTop=startTop-dy
        measureScroll()
      }
    }
    const end=()=>{
      window.removeEventListener('pointermove',move)
      window.removeEventListener('pointerup',end)
      window.removeEventListener('pointercancel',end)
      list.style.removeProperty('scroll-behavior')
      dragRef.current=null
      if(suppressClick.current)setTimeout(()=>{suppressClick.current=false},0)
    }
    window.addEventListener('pointermove',move)
    window.addEventListener('pointerup',end)
    window.addEventListener('pointercancel',end)
  }

  function scrollByStep(delta) {
    const list=listRef.current
    if(!list)return
    const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    list.scrollBy({top:delta,behavior:reduced?'auto':'smooth'})
  }

  function hoverTab(tab,el) {
    clearLeave()
    if(menu)return
    const r=el.getBoundingClientRect()
    setHovered(prev=>prev&&prev.id===tab.id&&Math.abs(prev.top-r.top)<1&&Math.abs(prev.right-r.right)<1
      ?prev:{id:tab.id,right:r.right,top:r.top,height:r.height})
  }

  if(!tabs?.length)return null
  const menuIndex=menu?tabs.findIndex(t=>t.id===menu.id):-1
  const menuTab=menuIndex>=0?tabs[menuIndex]:null
  const hoveredIndex=hovered?tabs.findIndex(t=>t.id===hovered.id):-1
  const hoveredTab=hoveredIndex>=0?tabs[hoveredIndex]:null

  return <aside className="note-tabs" aria-label="便签索引标签"
    onPointerEnter={clearLeave}
    onPointerLeave={scheduleLeave}
    onPointerDown={e=>e.stopPropagation()}>
    {scrollState.up&&<button type="button" className="note-tabs-arrow up" aria-label="向上滑动标签"
      title="向上查看更多标签" onClick={()=>scrollByStep(-96)}><CaretUp size={12} weight="bold"/></button>}
    <div ref={listRef} className="note-tabs-list" role="tablist" aria-orientation="vertical"
      onScroll={handleScroll}
      onPointerDown={startScroll}>
      {tabs.map((tab,index)=>{
        const label=tabLabel(tab,index)
        const colorKey=tabColorFor(tab)
        const palette=tabColors[colorKey]
        const active=tab.id===activeId
        const away=!active&&Boolean(tab.hidden)
        return <div key={tab.id} className="note-tab-item" data-tab-id={tab.id}
          onPointerEnter={e=>hoverTab(tab,e.currentTarget)}
          onPointerMove={e=>hoverTab(tab,e.currentTarget)}>
          <button type="button" role="tab" className="note-tab"
            aria-selected={active} aria-current={active?'true':undefined}
            data-away={away?'true':undefined}
            data-color={colorKey}
            title={label+(away?'（已贴边，点击切回）':'')+' · 右键改色或删除'}
            style={{'--tab-bg':palette.bg,'--tab-edge':palette.edge,'--tab-ink':palette.ink}}
            onClick={e=>{
              if(suppressClick.current&&e.detail!==0)return
              onSelect(tab.id)
            }}
            onContextMenu={e=>{
              e.preventDefault()
              e.stopPropagation()
              clearLeave()
              setHovered(null)
              openMenu(tab,e.currentTarget)
            }}>
            <span className="note-tab-label">{label}</span>
          </button>
        </div>
      })}
    </div>
    <div className="note-tabs-foot">
      {scrollState.down&&<button type="button" className="note-tabs-arrow down" aria-label="向下滑动标签"
        title="向下查看更多标签" onClick={()=>scrollByStep(96)}><CaretDown size={12} weight="bold"/></button>}
      <button type="button" className="note-tab-add" aria-label="新建便签标签" title="新建便签"
        onClick={onCreate}><Plus size={13} weight="bold"/></button>
    </div>
    {hoveredTab&&!menu&&createPortal(<div className="note-tab-quick frost"
      style={{left:hovered.right-2,top:hovered.top+hovered.height/2}}
      onPointerEnter={clearLeave}
      onPointerLeave={scheduleLeave}
      onPointerDown={e=>e.stopPropagation()}>
      <button type="button" aria-label={'选择标签颜色 · '+tabLabel(hoveredTab,hoveredIndex)} title="选择标签颜色"
        onClick={()=>{
          const anchor=hovered
          clearLeave()
          setHovered(null)
          setMenu({id:hoveredTab.id,right:anchor.right,top:anchor.top})
        }}><Palette size={13}/></button>
      <button type="button" className="danger" aria-label={'删除便签 · '+tabLabel(hoveredTab,hoveredIndex)} title="删除这张便签"
        onClick={()=>{
          clearLeave()
          setHovered(null)
          onDelete(hoveredTab.id)
        }}><Trash size={13}/></button>
    </div>,document.body)}
    {menuTab&&<TabMenu anchor={menu} tab={menuTab} label={tabLabel(menuTab,menuIndex)}
      onColor={onColor} onDelete={onDelete} close={closeMenu}/>}
  </aside>
}
