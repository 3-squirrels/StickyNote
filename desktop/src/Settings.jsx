import React,{useEffect,useRef,useState} from 'react'
import {ArrowCounterClockwise,ArrowsClockwise,CaretLeft,CaretRight,Check,CloudArrowDown,
  DotsThree,DropHalfBottom,Play,TextAa,TextT,X} from '@phosphor-icons/react'
import {CatReminder,ReminderAvatar,Sticker} from './Doodles'
import {Decoration,host,Icon} from './Paper'
import {defaults,face,fonts,papers,reminderCharacters} from './model'
import {DEFAULT_EVENT_MINUTES} from './plannerModel'
import './settings.css'

// Alternate colours so even a partly visible card is easy to recognise.
const stack=['grid','butter','paw','ruled','tape','glass','ticket']
const decals={butter:'smile',paw:'cat',grid:'flower',tape:'heart',ticket:'like',ruled:'star',glass:'sun'}

function PaperDeck({draft,set,sample,write,size,disabled}) {
  const start=useRef(null)
  const active=stack.indexOf(draft.paper)
  function step(d) {
    set({paper:stack[(active+d+stack.length)%stack.length]})
  }
  function swipe(e) {
    if((e.target.closest('textarea')&&e.pointerType==='mouse')||e.button!==0)return
    const node=e.currentTarget
    start.current=e.clientX
    node.setPointerCapture(e.pointerId)
  }
  function release(e) {
    if(start.current==null)return
    const delta=e.clientX-start.current
    start.current=null
    if(Math.abs(delta)>24)step(delta<0?1:-1)
    else {
      const {left,width}=e.currentTarget.getBoundingClientRect()
      const offset=(e.clientX-left)/width
      if(offset<.2||offset>.8)step(offset<.2?-1:1)
    }
  }
  return <div className="paper-deck" role="group" aria-label="默认便签纸" inert={disabled?'':undefined}
    onKeyDown={e=>{
      if(e.target.tagName==='TEXTAREA')return
      if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
        e.preventDefault()
        step(e.key==='ArrowRight'?1:-1)
      }
    }}>
    <div className="deck-stage" onPointerDown={swipe} onPointerUp={release} onPointerCancel={()=>{start.current=null}}>
      {stack.map((kind,i)=>{
        const delta=(i-active+stack.length)%stack.length
        const offset=delta>3?delta-stack.length:delta
        const front=offset===0
        return <div key={kind} className={'specimen '+kind} data-side={offset} aria-hidden={!front}
          style={{'--alpha':draft.opacity/100,'--line':size*1.38+'px'}}>
          <div className="surface"/><div className="paper-layer"/>
          <span className="sample-fixing"><Decoration kind={kind}/></span>
          {front&&<>
            <textarea aria-label="试写" title="点击试写" spellCheck={false} value={sample}
              style={{fontFamily:face(draft.font),fontSize:size}} placeholder="写点什么…"
              onChange={e=>write(e.target.value)}/>
            <span className="specimen-sticker" aria-hidden><Sticker type={decals[kind]}/></span>
          </>}
        </div>
      })}
    </div>
    <div className="paper-steps">
      <Icon icon={CaretLeft} name="上一款便签纸" onClick={()=>step(-1)}/>
      <span aria-live="polite">{papers[draft.paper]}</span>
      <Icon icon={CaretRight} name="下一款便签纸" onClick={()=>step(1)}/>
    </div>
    <div className="paper-indicators">
      {stack.map(k=><button key={k} title={papers[k]} aria-label={papers[k]}
        aria-pressed={k===draft.paper} onClick={()=>set({paper:k})}/>)}
    </div>
  </div>
}

function Adjustment({label,icon:Glyph,min,max,value,unit,change}) {
  return <label className="pref-line">
    <Glyph size={18}/><span>{label}</span>
    <input type="range" min={min} max={max} value={value} aria-label={label} aria-valuetext={value+unit}
      onChange={e=>change(Number(e.target.value))}
      style={{'--fill':(value-min)/(max-min)*100+'%'}}/>
    <output>{value}{unit}</output>
  </label>
}

function FontList({value,change,reset}) {
  const selected=useRef(null)
  useEffect(()=>{selected.current?.scrollIntoView({block:'nearest'})},[])
  return <div className="type-menu">
    <div className="type-menu-head"><span>手写字体</span><button onClick={reset}>恢复默认字体</button></div>
    <div className="type-choices">
      {Object.entries(fonts).map(([key,name])=><button key={key} ref={value===key?selected:null}
        aria-pressed={value===key} onClick={()=>change(key)}>
        <span>{name}</span>
        <span aria-hidden style={{fontFamily:face(key)}}>风和日暖</span>
        {value===key&&<Check size={15} weight="bold"/>}
      </button>)}
    </div>
  </div>
}

function ReminderPreview({draft,close}) {
  const [item]=useState(()=>({
    id:'preview',kind:'event',title:'日程提醒预览',minutes:DEFAULT_EVENT_MINUTES,
    time:new Date(Date.now()+DEFAULT_EVENT_MINUTES*60000).toTimeString().slice(0,5)
  }))
  return <CatReminder items={[item]} preview animate={draft.animate} character={draft.character}
    onClose={close} onOpen={close}/>
}

export default function Settings({settings,apply,close,legacy}) {
  const [draft,edit]=useState(settings)
  const [sample,write]=useState('把喜欢的瞬间，\n写进今天。')
  const [sub,show]=useState(null)
  const chooser=useRef(null)
  useEffect(()=>{
    if(!sub)return
    const active=document.activeElement
    const target=chooser.current?.querySelector('button[aria-pressed=true],.pref-more button')||chooser.current
    target?.focus({preventScroll:true})
    return ()=>active?.focus({preventScroll:true})
  },[sub])
  // Stored font sizes include the original 6 px offset.
  const offset=6
  const size=Math.max(15,draft.size-offset)
  function set(patch){edit(d=>({...d,...patch}))}
  function restore(){set({font:defaults.font,size:defaults.size});show(null)}
  function dismiss(){if(sub)show(null);else close()}
  const changed=Object.keys(draft).some(key=>draft[key]!==settings[key])
  return <div className="preferences" data-changed={changed} onKeyDown={e=>{
    if(e.key==='Escape'&&sub){e.stopPropagation();show(null)}
  }}>
    <div className="pref-head" inert={sub?'':undefined}>
      <h2><span className="pref-bloom" aria-hidden><i/><i/><i/></span>便签设置</h2>
      <Icon icon={DotsThree} name="更多设置" aria-expanded={sub==='more'} onClick={()=>show('more')}/>
      <Icon icon={X} name="关闭" onClick={dismiss}/>
    </div>
    <PaperDeck {...{draft,set,sample,write,size}} disabled={!!sub}/>
    <div className="pref-controls" inert={sub?'':undefined}>
      <button className="pref-line" aria-label="手写字体" aria-expanded={sub==='fonts'} onClick={()=>show('fonts')}>
        <TextAa size={19}/><span>手写字体</span>
        <span className="pref-current">{fonts[draft.font]}<CaretRight size={13} weight="bold"/></span>
      </button>
      <Adjustment label="字号" icon={TextT} min={15} max={26} value={size} unit=" px" change={v=>set({size:v+offset})}/>
      <Adjustment label="纸面不透明度" icon={DropHalfBottom} min={90} max={100} value={draft.opacity} unit="%" change={opacity=>set({opacity})}/>
      <div className="pref-line pref-reminder">
        <button className="pref-character" aria-label="提醒角色" aria-expanded={sub==='character'} onClick={()=>show('character')}>
          <span className="pref-cat"><ReminderAvatar character={draft.character}/></span>
          提醒角色
          <span className="pref-current">{reminderCharacters[draft.character]}<CaretRight size={13} weight="bold"/></span>
        </button>
        <button className="try-cat" aria-label="预览提醒" onClick={()=>show('preview')}><Play weight="fill" size={10}/>预览</button>
        <span className="pref-motion">动效</span>
        <button className="pref-switch" role="switch" aria-label="小猫提醒动效" title="小猫提醒动效" aria-checked={draft.animate}
          onClick={()=>set({animate:!draft.animate})}><i/></button>
      </div>
    </div>
    <div className="pref-foot" inert={sub?'':undefined}>
      <button onClick={close}>取消</button>
      <button className="pref-save" onClick={()=>apply(draft)}>保存设置</button>
    </div>
    {sub&&<div className="pref-cover" ref={chooser} tabIndex={-1} onPointerDown={e=>{if(e.target===e.currentTarget)show(null)}}>
      {sub==='preview'?<ReminderPreview draft={draft} close={()=>show(null)}/>:
      sub==='more'?<div className="pref-more menu-list">
        {host?.update&&<button onClick={()=>{show(null);host.update('check')}}><ArrowsClockwise/>检查更新</button>}
        <button onClick={restore}><ArrowCounterClockwise/>恢复默认字体</button>
        {host&&<button onClick={()=>{show(null);legacy()}}><CloudArrowDown/>导入旧版便签</button>}
      </div>:sub==='character'?<div className="type-menu">
        <div className="type-menu-head">提醒角色<Icon name="关闭角色选择" icon={X} onClick={()=>show(null)}/></div>
        <div className="character-options">
          {Object.entries(reminderCharacters).map(([id,name])=>
            <button key={id} aria-label={name} aria-pressed={draft.character===id}
              onClick={()=>{set({character:id});show(null)}}>
              <span><ReminderAvatar character={id}/></span>
              {name}
              {draft.character===id&&<Check size={15} weight="bold"/>}
            </button>)}
        </div>
      </div>:<FontList value={draft.font} change={font=>{set({font});show(null)}} reset={restore}/>}
    </div>}
  </div>
}
