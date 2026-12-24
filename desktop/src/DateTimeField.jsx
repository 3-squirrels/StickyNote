import React, {useEffect, useId, useLayoutEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {CalendarBlank, CaretLeft, CaretRight, Clock, X} from '@phosphor-icons/react'
import {dateKey, localDay} from './plannerModel'
import './dateTimeField.css'

const pad = n => String(n).padStart(2, '0')
const inside = (n, min, max) => Math.max(min, Math.min(n, max))

function Calendar({value, min = '1000-01-01', choose, close}) {
  const today = dateKey()
  const [month, setMonth] = useState(() => (value || today).slice(0,7))
  const first = month + '-01'
  const start = (localDay(first).getDay()+6)%7
  const [year, m] = month.split('-').map(Number)
  const move = delta => setMonth(dateKey(new Date(year,m-1+delta,1)).slice(0,7))
  return <>
    <div className="dt-heading">
      <button type="button" aria-label="上个月" onClick={()=>move(-1)} disabled={month<=min.slice(0,7)}><CaretLeft/></button>
      <strong>{year}年{m}月</strong>
      <button type="button" aria-label="下个月" onClick={()=>move(1)} disabled={month==='9999-12'}><CaretRight/></button>
      <button type="button" className="dt-today" onClick={()=>choose(today)}>今天</button>
      <button type="button" aria-label="关闭日期选择" onClick={close}><X/></button>
    </div>
    <div className="dt-month">
      {[...'一二三四五六日'].map(day=><span key={day}>{day}</span>)}
      {Array.from({length:42},(_,i)=>{
        const d=localDay(first,i-start)
        const key=dateKey(d)
        return <button type="button" key={key} aria-label={key}
          aria-pressed={key===value} aria-current={key===today?'date':undefined}
          className={d.getMonth()===m-1?'':'dt-outside'} disabled={key<min||d.getFullYear()>9999}
          onClick={()=>choose(key)}>{d.getDate()}</button>
      })}
    </div>
  </>
}

const rowHeight=28
function Wheel({label, count, initial, next}) {
  const id=useId(), list=useRef(), digits=useRef('')
  const [selected,select]=useState(initial)
  function jump(value) {
    const n=inside(value,0,count-1)
    list.current.scrollTop=n*rowHeight
    select(n)
  }
  // The parent dialog must be visible before scrolling to the current time.
  useEffect(()=>{jump(initial)},[])
  function key(e) {
    const steps={ArrowDown:1,ArrowUp:-1,PageDown:5,PageUp:-5,Home:-count,End:count}
    if(Object.hasOwn(steps,e.key)){
      digits.current=''
      jump(selected+steps[e.key])
    }else if(/^\d$/.test(e.key)){
      const pair=digits.current+e.key
      const n=Number(pair)<count?Number(pair):Number(e.key)
      jump(n)
      digits.current=pair.length===1&&n*10<count?pair:''
      if(!digits.current&&next)list.current.nextElementSibling.focus()
    }else if(e.key==='ArrowRight'&&next)list.current.nextElementSibling.focus()
    else if(e.key==='ArrowLeft'&&!next)list.current.previousElementSibling.focus()
    else return
    e.preventDefault()
  }
  return <div className="dt-wheel" ref={list} role="listbox" aria-label={label}
    aria-activedescendant={id+selected} tabIndex={0} onKeyDown={key} onBlur={()=>{digits.current=''}}
    onScroll={e=>select(inside(Math.round(e.currentTarget.scrollTop/rowHeight),0,count-1))}>
    {Array.from({length:count},(_,i)=><div key={i} id={id+i} role="option"
      aria-selected={i===selected} onClick={()=>jump(i)}>{pad(i)}</div>)}
  </div>
}

function Time({value, choose, clearable}) {
  const [hour,minute]=(value||new Date().toTimeString().slice(0,5)).split(':').map(Number)
  const wheels=useRef()
  const finish=()=>choose(Array.from(wheels.current.children,el=>
    pad(Math.round(el.scrollTop/rowHeight))).join(':'))
  return <div onKeyDown={e=>{
    if(e.key==='Enter'&&e.target.getAttribute('role')==='listbox'){e.preventDefault();finish()}
  }}>
    <div className="dt-heading">
      <Clock/><strong>选择时间</strong>
      {clearable&&value&&<button type="button" onClick={()=>choose('')}>清除</button>}
      <button type="button" className="dt-done" onClick={finish}>完成</button>
    </div>
    <div className="dt-wheels" ref={wheels} style={{'--tick':rowHeight+'px'}}>
      <Wheel label="小时" count={24} initial={hour} next/>
      <Wheel label="分钟" count={60} initial={minute}/>
    </div>
  </div>
}

// Use the top layer for both native mini windows and the planner's modal
// editor. Keep the popup inside the WebView even at the smallest note size.
export default function DateTimeField({type, label, value, onChange, disabled, id, min, clearable, className=''}) {
  const [open,setOpen]=useState(false)
  const trigger=useRef(), popup=useRef()
  const date=type==='date'
  const Glyph=date?CalendarBlank:Clock
  function close(){setOpen(false)}
  function choose(next){onChange(next);close()}
  useLayoutEffect(()=>{
    if(!open)return
    const panel=popup.current
    panel.showModal()
    const position=()=>{
      const field=trigger.current.getBoundingClientRect()
      const {width,height}=panel.getBoundingClientRect()
      const y=field.bottom+height+13<=innerHeight ? field.bottom+5 :
        field.top>=height+13 ? field.top-height-5 : (innerHeight-height)/2
      panel.style.top=inside(y,8,innerHeight-height-8)+'px'
      panel.style.left=inside(date?field.left:field.right-width,8,innerWidth-width-8)+'px'
    }
    position()
    window.addEventListener('resize',position)
    return ()=>{
      window.removeEventListener('resize',position)
      panel.close()
    }
  },[open,date])
  return <>
    <button ref={trigger} type="button" id={id} className={'dt-field '+className} value={value||''}
      aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled}
      onClick={()=>setOpen(true)}>
      <Glyph size={15}/>{value?(date?value.replaceAll('-','/'):value):'选择时间'}
    </button>
    {open&&createPortal(<dialog ref={popup} aria-label={date?'选择日期':'选择时间'}
      className={'dt-picker frost '+(date?'dt-calendar':'dt-clock')}
      onPointerDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}
      onKeyDown={e=>{
        e.stopPropagation()
        if(e.key==='Escape'){e.preventDefault();close()}
      }}
      onClick={e=>{
        e.stopPropagation()
        if(e.target!==popup.current)return
        const r=e.target.getBoundingClientRect()
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
      }}>
      {date?<Calendar value={value} min={min} choose={choose} close={close}/>:
        <Time value={value} choose={choose} clearable={clearable}/>}
    </dialog>,document.body)}
  </>
}
