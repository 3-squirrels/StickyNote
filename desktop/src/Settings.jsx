import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {ArrowCounterClockwise,ArrowsClockwise,CaretLeft,CaretRight,Check,CloudArrowDown,
  DotsThree,DropHalfBottom,Pause,Play,Plus,PushPin,Quotes,RocketLaunch,Tag,TextAa,TextT,Trash,X} from '@phosphor-icons/react'
import {CatReminder,ReminderAvatar,Sticker} from './Doodles'
import {Decoration,host,Icon} from './Paper'
import {FontSample} from './FontPicker'
import {cleanPhrases,defaults,face,fonts,papers,reminderCharacters} from './model'
import {DEFAULT_EVENT_MINUTES} from './plannerModel'
import './settings.css'

// Alternate colours so even a partly visible card is easy to recognise.
const stack=['grid','butter','paw','ruled','tape','glass','ticket']
const decals={butter:'smile',paw:'cat',grid:'flower',tape:'heart',ticket:'like',ruled:'star',glass:'sun'}

const placeholder='把喜欢的瞬间，\n写进今天。'
const slideTime=5000

function samePhrases(a=[],b=[]) {
  return a.length===b.length && a.every((text,i)=>text===b[i])
}

function fitPhrase(el,size) {
  // Respect a line break the author chose when it fits at a readable size.
  const twoLines=el.value.split('\n').length===2
  let best=14
  for(let px=size;px>=14;px--){
    el.style.fontSize=px+'px'
    if(el.scrollHeight>el.clientHeight+1)continue
    best=Math.max(best,px)
    if(!twoLines||el.scrollHeight<=px*1.38*2+1){best=px;break}
  }
  el.style.fontSize=best+'px'
  el.scrollTop=0
}

function PaperDeck({draft,set,size,disabled,phrase,selectPhrase,editPhrases}) {
  const start=useRef(null)
  const field=useRef(null)
  // Only explicit choices update the paper used for new notes.
  const [paper,preview]=useState(draft.paper)
  const [editing,focus]=useState(false)
  const [dragging,drag]=useState(false)
  const active=stack.indexOf(paper)
  const phrases=draft.phrases||[]
  const sample=phrases[phrase]??''
  const [defaultPlay]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const playing=draft.autoPreview??defaultPlay
  function choose(kind) {
    preview(kind)
    set({paper:kind})
  }
  function step(d,manual=true) {
    const kind=stack[(active+d+stack.length)%stack.length]
    if(manual)choose(kind)
    else preview(kind)
    if(phrases.length>1)selectPhrase((phrase+d+phrases.length)%phrases.length)
  }
  useEffect(()=>{
    if(!playing||disabled||editing||dragging)return
    const timer=setInterval(()=>{
      if(!document.hidden && document.activeElement!==field.current)step(1,false)
    },slideTime)
    return ()=>clearInterval(timer)
  },[playing,disabled,editing,dragging,active,phrase,phrases.length])
  useLayoutEffect(()=>{
    const el=field.current
    if(editing){el.style.fontSize=size+'px';return}
    const fit=()=>fitPhrase(el,size)
    fit()
    window.addEventListener('resize',fit)
    document.fonts.addEventListener('loadingdone',fit)
    return ()=>{
      window.removeEventListener('resize',fit)
      document.fonts.removeEventListener('loadingdone',fit)
    }
  },[editing,paper,sample,size,draft.font])
  function write(text) {
    const next=phrases.slice()
    next[phrase]=text
    set({phrases:next})
  }
  function finish() {
    focus(false)
    if(phrases.length&&!sample.trim()){
      set({phrases:cleanPhrases(phrases)})
      selectPhrase(Math.max(0,Math.min(phrase,phrases.length-2)))
    }
  }
  function stopDrag() {
    start.current=null
    drag(false)
  }
  function swipe(e) {
    if((e.target.closest('textarea')&&e.pointerType==='mouse')||e.button!==0)return
    const node=e.currentTarget
    start.current=e.clientX
    drag(true)
    node.setPointerCapture(e.pointerId)
  }
  function release(e) {
    if(start.current==null)return
    const delta=e.clientX-start.current
    stopDrag()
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
    <div className="deck-stage" onPointerDown={swipe} onPointerUp={release} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}>
      {stack.map((kind,i)=>{
        const delta=(i-active+stack.length)%stack.length
        const offset=delta>3?delta-stack.length:delta
        const front=offset===0
        return <div key={kind} className={'specimen '+kind} data-side={offset} aria-hidden={!front}
          style={{'--alpha':draft.opacity/100,'--line':size*1.38+'px'}}>
          <div className="surface"/><div className="paper-layer"/>
          <span className="sample-fixing"><Decoration kind={kind}/></span>
          {front&&<>
            <textarea ref={field} aria-label="试写" title={sample||'点击写下喜欢的话'} spellCheck={false} value={sample}
              style={{fontFamily:face(draft.font),fontSize:size}} placeholder={editing?'写下喜欢的话…':placeholder}
              onFocus={()=>focus(true)} onBlur={finish} onChange={e=>write(e.target.value)}/>
            <span className="specimen-sticker" aria-hidden><Sticker type={decals[kind]}/></span>
          </>}
        </div>
      })}
    </div>
    <div className="paper-steps">
      <button className="deck-action" onClick={editPhrases} aria-label="喜欢的话" title="管理喜欢的话">
        <Quotes size={15} weight="fill"/>喜欢的话
      </button>
      <Icon icon={CaretLeft} name="上一款便签纸" onClick={()=>step(-1)}/>
      <button className="paper-choice" aria-label={'设为默认便签纸 · '+papers[paper]} onClick={()=>choose(paper)} aria-pressed={paper===draft.paper}
        title={paper===draft.paper?'默认便签纸':'设为默认便签纸'}>
        <PushPin size={13} weight={paper===draft.paper?'fill':'regular'}/>{papers[paper]}
      </button>
      <Icon icon={CaretRight} name="下一款便签纸" onClick={()=>step(1)}/>
      <button className="deck-action" aria-label={playing?'暂停轮播':'开启轮播'}
        onClick={()=>set({autoPreview:!playing})}>
        {playing?<Pause size={13} weight="fill"/>:<Play size={13} weight="fill"/>}{playing?'暂停':'轮播'}
      </button>
    </div>
    <div className="paper-indicators">
      {stack.map(k=><button key={k} title={papers[k]} aria-label={papers[k]}
        aria-current={k===paper?'true':undefined} aria-pressed={k===draft.paper} onClick={()=>choose(k)}/>)}
    </div>
  </div>
}

function PhraseEditor({rows,update,current,done,cancel}) {
  const selected=useRef(current)
  const list=useRef(null)
  function add() {
    let next=rows.findIndex(text=>!text.trim())
    if(next<0){next=rows.length;update([...rows,''])}
    selected.current=next
    requestAnimationFrame(()=>list.current?.querySelectorAll('textarea')[next]?.focus())
  }
  function change(i,text) {
    selected.current=i
    update(rows.map((line,j)=>i===j?text:line))
  }
  function remove(i) {
    if(selected.current>i)selected.current--
    update(rows.length===1?['']:rows.filter((_,j)=>i!==j))
  }
  function finish() {
    const kept=cleanPhrases(rows)
    const before=cleanPhrases(rows.slice(0,selected.current)).length
    done(kept,Math.max(0,Math.min(before,kept.length-1)))
  }
  return <div className="type-menu phrase-menu" role="dialog" aria-label="喜欢的话">
    <div className="type-menu-head">
      <span><Quotes size={16} weight="fill"/>喜欢的话</span>
      <Icon name="取消编辑语句" icon={X} onClick={cancel}/>
    </div>
    <div className="phrase-list" ref={list}>
      {rows.map((text,i)=><div className="phrase-row" key={i}>
        <span>{i+1}</span>
        <textarea rows={2} aria-label={'第 '+(i+1)+' 句'} data-current={i===current?'':undefined}
          value={text} placeholder="写下喜欢的话…" onFocus={()=>{selected.current=i}}
          onChange={e=>change(i,e.target.value)}/>
        <Icon name={'删除第 '+(i+1)+' 句'} icon={Trash} onClick={()=>remove(i)}/>
      </div>)}
    </div>
    <div className="phrase-actions">
      <button onClick={add}><Plus size={15}/>添加一句</button>
      <button className="primary" onClick={finish}>完成</button>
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
        <FontSample name={name} font={key} selected={value===key}/>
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

export default function Settings({settings,apply,close,legacy,notify}) {
  const [draft,edit]=useState(settings)
  const [savedAutoStart,setSavedAutoStart]=useState(null)
  const [autoStart,setAutoStart]=useState(null)
  const [saving,setSaving]=useState(false)
  const [phrase,selectPhrase]=useState(0)
  const [rows,updateRows]=useState([])
  const [sub,show]=useState(null)
  const chooser=useRef(null)
  const mounted=useRef(true)
  useEffect(()=>()=>{mounted.current=false},[])
  useEffect(()=>{
    if(!host?.autostart)return
    let active=true
    host.autostart('status').then(enabled=>{
      if(!active)return
      const value=Boolean(enabled)
      setSavedAutoStart(value)
      setAutoStart(value)
    }).catch(()=>{
      if(!active)return
      setSavedAutoStart(false)
      setAutoStart(false)
    })
    return ()=>{active=false}
  },[])
  useEffect(()=>{
    if(!sub)return
    const active=document.activeElement
    const target=chooser.current?.querySelector('textarea[data-current],button[aria-pressed=true],.pref-more button')||chooser.current
    target?.focus({preventScroll:sub!=='phrases'})
    return ()=>active?.focus({preventScroll:true})
  },[sub])
  // Stored font sizes include the original 6 px offset.
  const offset=6
  const size=Math.max(15,draft.size-offset)
  function set(patch){edit(d=>({...d,...patch}))}
  function editPhrases(){
    updateRows(draft.phrases?.length?draft.phrases:[''])
    show('phrases')
  }
  function restore(){set({font:defaults.font,size:defaults.size});show(null)}
  function dismiss(){if(saving)return;if(sub)show(null);else close()}
  const autoStartChanged=autoStart!==null&&savedAutoStart!==null&&autoStart!==savedAutoStart
  const settingsChanged=Object.keys(draft).some(key=>key!=='phrases'&&draft[key]!==settings[key]) ||
    !samePhrases(draft.phrases,settings.phrases) ||
    (sub==='phrases'&&!samePhrases(cleanPhrases(rows),draft.phrases))
  const changed=autoStartChanged||settingsChanged
  async function save(){
    if(saving)return
    if(autoStartChanged&&host?.autostart){
      setSaving(true)
      try{
        const enabled=Boolean(await host.autostart(autoStart?'enable':'disable'))
        if(!mounted.current)return
        setSavedAutoStart(enabled)
        setAutoStart(enabled)
      }catch{
        if(!mounted.current)return
        setSaving(false)
        notify?.('无法更新开机自动启动设置，请稍后重试')
        return
      }
      setSaving(false)
    }
    if(!settingsChanged)return apply(settings)
    apply(draft.phrases?{...draft,phrases:cleanPhrases(draft.phrases)}:draft)
  }
  return <div className="preferences" data-changed={changed} onKeyDown={e=>{
    if(e.key==='Escape'&&sub){e.stopPropagation();show(null)}
  }}>
    <div className="pref-head" inert={sub?'':undefined}>
      <h2><span className="pref-bloom" aria-hidden><i/><i/><i/></span>便签设置</h2>
      <Icon icon={DotsThree} name="更多设置" aria-expanded={sub==='more'} onClick={()=>show('more')}/>
      <Icon icon={X} name="关闭" onClick={dismiss}/>
    </div>
    <PaperDeck {...{draft,set,size,phrase,selectPhrase,editPhrases}} disabled={!!sub}/>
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
          <span className="pref-label">提醒角色</span>
          <span className="pref-current">{reminderCharacters[draft.character]}<CaretRight size={13} weight="bold"/></span>
        </button>
        <button className="try-cat" aria-label="预览提醒" onClick={()=>show('preview')}><Play weight="fill" size={10}/>预览</button>
        <span className="pref-motion">动效</span>
        <button className="pref-switch" role="switch" aria-label="提醒动效" title="提醒动效" aria-checked={draft.animate}
          onClick={()=>set({animate:!draft.animate})}><i/></button>
      </div>
      <label className="pref-line pref-toggle">
        <Tag size={18}/><span>左侧索引标签</span>
        <button type="button" className="pref-switch" role="switch" aria-label="左侧索引标签" title="左侧索引标签"
          aria-checked={draft.leftTabs!==false}
          onClick={()=>set({leftTabs:draft.leftTabs===false})}><i/></button>
      </label>
      {host?.autostart&&<label className="pref-line pref-toggle">
        <RocketLaunch size={18}/><span>开机自动启动</span>
        <button type="button" className="pref-switch" role="switch" aria-label="开机自动启动" title="开机自动启动"
          aria-checked={!!autoStart} disabled={autoStart===null||saving}
          onClick={()=>setAutoStart(v=>!v)}><i/></button>
      </label>}
    </div>
    <div className="pref-foot" inert={sub?'':undefined}>
      <button onClick={close} disabled={saving}>取消</button>
      <button className="pref-save" onClick={save} disabled={saving}>保存设置</button>
    </div>
    {sub&&<div className="pref-cover" ref={chooser} tabIndex={-1} onPointerDown={e=>{if(e.target===e.currentTarget)show(null)}}>
      {sub==='phrases'?<PhraseEditor rows={rows} update={updateRows} current={phrase} cancel={()=>show(null)}
        done={(phrases,index)=>{set({phrases});selectPhrase(index);show(null)}}/>:
      sub==='preview'?<ReminderPreview draft={draft} close={()=>show(null)}/>:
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
