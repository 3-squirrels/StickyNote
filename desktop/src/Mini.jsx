import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft, BookOpenText, CalendarDots, CaretLeft, CaretRight, DotsThree, GearSix,
  MagnifyingGlass, Note, Plus, SidebarSimple, SquaresFour, Trash, X} from '@phosphor-icons/react'
import {Paper,Icon,host} from './Paper'
import {clamp} from './model'
import './mini.css'

function Today({show}) {
  const [date,setDate]=useState(()=>new Date())
  useEffect(()=>{
    const timer=setInterval(()=>setDate(new Date()),60000)
    return ()=>clearInterval(timer)
  },[])
  return <button className="mini-date" title="每日计划" onClick={show}>
    <CalendarDots size={15} weight="bold"/>
    {date.getMonth()+1}月{date.getDate()}日  周{'日一二三四五六'[date.getDay()]}
  </button>
}

function MiniMenu({close,go,open,drawer,wall}) {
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
    [CalendarDots,'每日计划',()=>go(1)],[BookOpenText,'笔记',()=>go(2)],
    [MagnifyingGlass,'查找便签',()=>open('search')],[SidebarSimple,'侧边收纳',()=>drawer('all')],
    [SquaresFour,'便签墙',wall],[Trash,'回收站',()=>open('trash')],[GearSix,'设置',()=>open('settings')]
  ]
  return <div className="mini-menu frost menu-list" ref={el}>
    {options.map(([Glyph,label,run])=><button key={label} onClick={()=>{close();run()}}><Glyph/>{label}</button>)}
  </div>
}

function moveCard(e,locked,save,hide) {
  if(host||locked||e.button!==0||e.target.closest('textarea,input,button,select,.tools,.mini-menu'))return
  e.preventDefault()
  const box=e.currentTarget.getBoundingClientRect()
  const dx=e.clientX-box.left,dy=e.clientY-box.top
  function move(p) {
    save({left:clamp(p.clientX-dx,-12,Math.max(0,innerWidth-box.width+12)),
      top:clamp(p.clientY-dy,-10,Math.max(0,innerHeight-box.height+12))})
  }
  function end(p) {
    window.removeEventListener('pointermove',move)
    window.removeEventListener('pointerup',end)
    window.removeEventListener('pointercancel',end)
    if(p.type==='pointerup'&&(p.clientX<=10||p.clientX>=innerWidth-10)) {
      hide(p.clientX<=10?'left':'right')
      save(null)
    }
  }
  window.addEventListener('pointermove',move)
  window.addEventListener('pointerup',end)
  window.addEventListener('pointercancel',end)
}

export function Mini({note,visible,choose,create,patch,settings,go,open,drawer,wall,focus}) {
  const [menu,show]=useState(false)
  const [pos,move]=useState(null)
  const [direction,turn]=useState(0)
  const index=visible.indexOf(note)
  const total=visible.length
  function flip(d) {
    if(total>1) {
      turn(d)
      choose(visible[(index+d+total)%total])
    }
  }
  useEffect(()=>{
    const reset=()=>move(null)
    const key=e=>{
      if(e.altKey&&e.key==='ArrowRight')flip(1)
      if(e.altKey&&e.key==='ArrowLeft')flip(-1)
    }
    window.addEventListener('resize',reset)
    window.addEventListener('keydown',key)
    return ()=>{window.removeEventListener('resize',reset);window.removeEventListener('keydown',key)}
  })
  const tail=visible[(index+1)%total]
  const menuButton=<Icon icon={DotsThree} name="打开菜单" onClick={()=>show(true)}/>
  return <div className={'mini-window'+(host?' native':'')+(menu?' has-menu':'')}
    style={pos||undefined} data-turn={direction} onAnimationEnd={e=>{if(e.animationName==='turn-sheet')turn(0)}}
    onPointerDown={e=>moveCard(e,note?.locked,move,hidden=>note&&patch(note.id,{hidden}))}>
    {note?<>
      {total>1&&<div className={'mini-stack '+tail.style} aria-hidden><div className="surface"/></div>}
      <Paper key={note.id} note={note} patch={p=>patch(note.id,p)} settings={settings}
        compact focus={focus===note.id} mini={{open,go}}>
        <div className="mini-top">
          <Today show={()=>go(1)}/>
          <Icon icon={Plus} name="新建便签" onClick={()=>create()}/>
          {menuButton}
          {host&&<Icon icon={X} name="关闭窗口" onClick={()=>host.window('close')}/>}
        </div>
        <div className="mini-bottom">
          {total>1&&<>
            <Icon name="上一张" icon={CaretLeft} onClick={()=>flip(-1)}/>
            <button title="查找便签" className="page-num" onClick={()=>open('search')}>{index+1} / {total}</button>
            <Icon name="下一张" icon={CaretRight} onClick={()=>flip(1)}/>
          </>}
        </div>
      </Paper>
    </>:<div className="mini-empty frost">
      <button className="primary" onClick={()=>create()}><Plus size={17}/>写张便签</button>
      <button className="soft" onClick={()=>drawer('all')}>侧边收纳</button>
      {menuButton}
      {host&&<Icon icon={X} name="关闭窗口" onClick={()=>host.window('close')}/>}
    </div>}
    {menu&&<MiniMenu {...{go,open,wall,drawer}} close={()=>show(false)}/>}
  </div>
}

export function PanelBar({go,tab,back}) {
  return <div className="panel-bar">
    <button className="mini-back" onClick={back}><ArrowLeft size={16}/>便签</button>
    {[[CalendarDots,'每日计划'],[BookOpenText,'笔记']].map(([Glyph,label],i)=>
      <button key={label} className={tab===i+1?'active':''} onClick={()=>go(i+1)}>
        <Glyph size={16}/>{label}
      </button>)}
    <Icon name="收回小便签" icon={X} onClick={back}/>
  </div>
}
export function SmallButton({shrink}) {
  return <button className="soft shrink" onClick={shrink} title="收回小便签"><Note size={16}/>小便签</button>
}
