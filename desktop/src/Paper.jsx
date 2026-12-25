import React, {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {ArrowCounterClockwise, ArrowsOutSimple, Check, ListChecks,
  LockKey, Minus, Monitor, Palette, Plus, Smiley, Snowflake, Trash, X, TextT} from '@phosphor-icons/react'
import {Sticker} from './Doodles'
import StickerLayers from './StickerLayers'
import LineReminder, {LineAlarm} from './LineReminder'
import {editListRow,editPlainText,toggleLineCheck} from './lineReminders'
import {stickerGroups} from './stickers'
import Snow from './Snow'
import StickerSnow from './StickerSnow'
import FontPicker from './FontPicker'
import {clamp,face,papers,placeSticker,stickerAngle,stickerMin,stickerMax,
  stickerPosition,stickerSize,stickerTransform,toggleList} from './model'
import './paper.css'
import {connectDesktop} from './native'
import {holdPaper,stickerPlacement,stickerWindow} from './paperPicker'

export let host
export async function initHost() { host=await connectDesktop() }
export function Icon({name,icon:Glyph,active=false,weight,...props}) {
  return <button type="button" className={'ico'+(active?' on':'')} title={name} aria-label={name} {...props}>
    <Glyph size={20} weight={weight||(active?'fill':'regular')}/>
  </button>
}

export function Decoration({kind}) {
  return <span className="fastener" aria-hidden>
    <i/><b/>{kind==='paw' && <><span/><em/></>}
  </span>
}
export function Swatch({kind,onClick,selected=false}) {
  return <button className={'swatch '+kind+(selected?' chosen':'')} onClick={onClick}
    aria-label={papers[kind]} aria-pressed={selected} title={papers[kind]}>
    <span className="surface"/><Decoration kind={kind}/>
  </button>
}
function drag(e,move,end) {
  e.preventDefault()
  const {currentTarget:target,pointerId,clientX:x,clientY:y}=e
  target.setPointerCapture(pointerId)
  const update=p=>{if(p.pointerId===pointerId)move(p.clientX-x,p.clientY-y)}
  const stop=p=>{
    if(p.pointerId!==pointerId)return
    target.removeEventListener('pointermove',update)
    target.removeEventListener('pointerup',stop)
    target.removeEventListener('lostpointercapture',stop)
    target.removeEventListener('pointercancel',stop)
    end?.(p)
  }
  target.addEventListener('pointermove',update)
  target.addEventListener('pointerup',stop)
  target.addEventListener('lostpointercapture',stop)
  target.addEventListener('pointercancel',stop)
}
async function pickPhoto() {
  if(host) return host.pickImage()
  const input=document.createElement('input')
  input.type='file'
  input.accept='image/png,image/jpeg,image/webp'
  return new Promise((resolve,reject)=>{
    input.oncancel=()=>resolve(null)
    input.onchange=()=>{
      const file=input.files[0]
      if(!file) return resolve(null)
      if(file.size>3*1024*1024) return reject(Error('图片过大，请选择 3 MB 以内的图片'))
      const reader=new FileReader()
      reader.onload=()=>resolve(reader.result)
      reader.onerror=reject
      reader.readAsDataURL(file)
    }
    input.click()
  })
}
export async function addPhoto(patch) {
  try{
    const image=await pickPhoto()
    if(image)patch({image})
  }catch(e){window.alert(e.message)}
}
const imageMin=20
const imageMax=100
function Photo({note,patch,replace}) {
  const [ratio,setRatio]=useState(1)
  const [draft,setDraft]=useState(null)
  const width=draft??clamp(note.imageWidth??85,imageMin,imageMax)
  function change(value) {
    patch({imageWidth:clamp(Math.round(value),imageMin,imageMax)})
  }
  function resize(e) {
    if(e.button!==0)return
    const handle=e.currentTarget
    handle.focus({preventScroll:true})
    // The picture stays centred at the top. Its right edge travels half
    // the change in width, while its lower edge travels the full height.
    const picture=handle.parentElement
    const x=picture.offsetWidth/2, y=picture.offsetHeight
    if(!x&&!y)return
    let next=width
    drag(e,(dx,dy)=>{
      next=clamp(Math.round(width*(1+(dx*x+dy*y)/(x*x+y*y))),imageMin,imageMax)
      setDraft(next)
    },event=>{
      setDraft(null)
      if(event.type==='pointerup'&&next!==width)change(next)
    })
  }
  function keyboard(e) {
    const step=e.shiftKey?10:5
    const sizes={ArrowLeft:width-step,ArrowDown:width-step,ArrowUp:width+step,ArrowRight:width+step,Home:imageMin,End:imageMax}
    if(!Object.hasOwn(sizes,e.key))return
    e.preventDefault()
    e.stopPropagation()
    change(sizes[e.key])
  }
  return <div className={'photo'+(draft!==null?' sizing':'')} style={{'--ratio':ratio,'--zoom':width/100}}>
    <button className="photo-replace" onClick={replace} title="点击更换照片，拖动右下角调整大小">
      <img src={note.image} draggable="false" alt="便签照片" onLoad={e=>{
        const {naturalWidth,naturalHeight}=e.currentTarget
        if(naturalHeight)setRatio(naturalWidth/naturalHeight)
      }}/>
    </button>
    <button type="button" className="photo-size" role="slider" aria-label="调整图片大小"
      aria-valuemin={imageMin} aria-valuemax={imageMax} aria-valuenow={width} aria-valuetext={width+'%'}
      title="拖动或按方向键调整图片大小" onPointerDown={resize} onKeyDown={keyboard}>
      <ArrowsOutSimple size={15} weight="bold"/>
    </button>
    <output aria-hidden>{width}%</output>
  </div>
}

function Decal({sticker,active,select,adjust,remove,scale,surfaces,openLayers}) {
  const [draft,preview]=useState(null)
  const {id,type,x,y,size,angle}={...sticker,...draft}
  const width=size*scale
  // Keep the controls in screen corners even when the artwork turns upside down.
  const radians=angle*Math.PI/180
  const extent=Math.abs(Math.cos(radians))+Math.abs(Math.sin(radians))
  const rotateStep=()=>adjust(id,{angle:stickerAngle(angle-15)})
  function layers(e) {
    e.preventDefault()
    e.stopPropagation()
    select(id)
    openLayers(e)
  }
  function start(mode,e) {
    if(e.button!==0||!e.isPrimary)return
    e.currentTarget.focus({preventScroll:true})
    select(id)
    const rect=e.currentTarget.closest('.sheet').getBoundingClientRect()
    const vx=e.clientX-rect.left-rect.width*x/100
    const vy=e.clientY-rect.top-rect.height*y/100
    let change
    drag(e,(dx,dy)=>{
      if(mode==='angle'&&!change&&Math.hypot(dx,dy)<3)return
      const next=mode==='move'
        ? {x:stickerPosition(x,dx,rect.width,width),y:stickerPosition(y,dy,rect.height,width)}
        : stickerTransform(sticker,mode,vx,vy,dx,dy,scale*extent)
      if(!Object.keys(next).length)return
      change=next
      preview(next)
    },event=>{
      preview(null)
      if(event.type!=='pointerup')return
      if(change)adjust(id,change)
      else if(mode==='angle')rotateStep()
    })
  }
  function handle(mode) {
    const resize=mode==='size'
    const label=resize?'缩放贴纸':'旋转贴纸'
    const Icon=resize?ArrowsOutSimple:ArrowCounterClockwise
    const value=resize?size:stickerAngle(angle)
    const min=resize?stickerMin:-180,max=resize?stickerMax:179
    function keyboard(e) {
      const step=e.shiftKey?(resize?10:15):1
      const values={ArrowLeft:value-step,ArrowDown:value-step,ArrowUp:value+step,ArrowRight:value+step,Home:min,End:max}
      if(!Object.hasOwn(values,e.key))return
      e.preventDefault()
      e.stopPropagation()
      adjust(id,{[mode]:(resize?stickerSize:stickerAngle)(values[e.key])})
    }
    return <button type="button" role="slider" aria-label={label}
      title={resize?'拖动或按方向键缩放贴纸':'拖动或按方向键旋转贴纸，单击逆时针旋转 15°'}
      className={'decal-handle decal-'+mode} aria-valuemin={min}
      aria-valuemax={max} aria-valuenow={value} aria-valuetext={resize?Math.round(width)+' 像素':value+'°'}
      onClick={e=>{if(!resize&&e.detail===0)rotateStep()}}
      onPointerDown={e=>start(mode,e)} onKeyDown={keyboard} onContextMenu={layers}>
      <Icon size={14} weight="bold" style={resize?{transform:'scaleX(-1)'}:undefined}/>
    </button>
  }
  return <>
    <button type="button" className={'decal'+(active?' editing':'')} data-type={type} aria-label="调整贴纸"
      style={{left:x+'%',top:y+'%',width,transform:'translate(-50%,-50%) rotate('+angle+'deg)'}}
      onPointerDown={e=>start('move',e)} onClick={()=>select(id)} onContextMenu={layers} aria-haspopup="menu">
      <Sticker type={type}/>
      {surfaces&&<StickerSnow surfaces={surfaces} type={type} angle={angle}/>}
    </button>
    {active&&<div className="decal-frame" style={{'--x':x+'%','--y':y+'%','--half':width*extent/2+3+'px'}}>
      {handle('angle')}{handle('size')}
      <button type="button" className="decal-handle decal-delete"
        title="删除贴纸" aria-label="删除贴纸" onClick={()=>remove(id)}>
        <Trash size={14} weight="bold"/>
      </button>
    </div>}
  </>
}

function List({note,patch,openReminder}) {
  const list=useRef()
  const nextFocus=useRef()
  const lines=note.text.split('\n')
  // Move the caret before the next keystroke, even when splitting a wrapped item.
  useLayoutEffect(()=>{
    if(!nextFocus.current)return
    const {index,offset}=nextFocus.current
    nextFocus.current=null
    const field=list.current.querySelectorAll('textarea')[index]
    field.setSelectionRange(offset,offset)
    field.focus()
  },[note.text])
  function change(i,value,caret,insertedBefore=false) {
    const parts=value?.split('\n')||[]
    if(parts.length!==1){
      const index=Math.max(i+parts.length-1,0)
      const offset=parts.length?caret-value.lastIndexOf('\n')-1:(i?lines[index].length:0)
      nextFocus.current={index,offset}
    }
    patch(editListRow(note,i,parts,insertedBefore))
  }
  function insert(e,i,text) {
    e.preventDefault()
    const {selectionStart,selectionEnd}=e.currentTarget
    change(i,lines[i].slice(0,selectionStart)+text+lines[i].slice(selectionEnd),selectionStart+text.length,
      selectionStart===0 && selectionEnd===0 && !!lines[i])
  }
  return <div ref={list} className="paper-list">
    {lines.map((t,i)=><div key={i} className={note.checks[i]?'crossed':''}
      onContextMenu={e=>openReminder(e,i)}>
      <button role="checkbox" aria-label={t||'勾选'} aria-checked={!!note.checks[i]}
        onClick={()=>patch(toggleLineCheck(note,i))}>
        {note.checks[i]&&<Check size={25} weight="bold"/>}
      </button>
      <textarea rows={1} aria-label={'清单第 '+(i+1)+' 行'} value={t} placeholder="写点什么…"
        title="右键设置提醒" aria-haspopup="dialog"
        onChange={e=>change(i,e.target.value,e.target.selectionStart)}
        onPaste={e=>{
          const text=e.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n')
          if(text.includes('\n'))insert(e,i,text)
        }}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing) return
          if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){
            openReminder(e,i)
          }else if(e.key==='Enter'){
            insert(e,i,'\n')
          }else if(e.key==='Backspace' && !t && lines.length>1){
            e.preventDefault()
            change(i,null)
          }
        }}/>
      {note.lineReminders?.[i]&&<LineAlarm alarm={note.lineReminders[i]} done={note.checks[i]}
        open={e=>openReminder(e,i)}/>}
    </div>)}
  </div>
}
function StickerPicker({group,choose,add}) {
  return <>
    <div className="sticker-groups" role="group" aria-label="贴纸分类">
      {stickerGroups.map(g=><button key={g.id} type="button" data-group={g.id} aria-pressed={group===g}
        title={g.id==='mood'?'通用表情':g.label} onClick={()=>choose(g)}>{g.label}</button>)}
    </div>
    <div key={group.id} className="choose-sticker" data-group={group.id}>
      {group.items.map(item=><button key={item.id} type="button" title={item.label} aria-label={item.label}
        onClick={()=>add(item.id)}>
        <Sticker type={item.id}/>
        {group.id!=='mood'&&<span>{item.name}</span>}
      </button>)}
    </div>
  </>
}
function Popup({anchor,close,children}) {
  const el=useRef()
  const [placement,place]=useState(null)
  const card=anchor.trigger?.closest('.mini-window')
  const picker=['style','font','stickers'].includes(anchor.type)
  useLayoutEffect(()=>{
    if(anchor.type==='line'){
      const panel=el.current
      const position=()=>{
        const {width,height}=panel.getBoundingClientRect()
        const r=anchor.trigger.getBoundingClientRect()
        const y=anchor.y||r.bottom
        const below=Math.min(y+12,r.bottom+5)
        const above=Math.max(y-12,r.top-5)-height
        panel.style.left=clamp((anchor.x||r.left)-width/2,10,innerWidth-width-10)+'px'
        panel.style.top=clamp(below+height<=innerHeight-10?below:above,10,innerHeight-height-10)+'px'
      }
      position()
      const observer=new ResizeObserver(position)
      observer.observe(panel)
      window.addEventListener('resize',position)
      panel.querySelector('.line-reminder').focus({preventScroll:true})
      return ()=>{
        observer.disconnect()
        window.removeEventListener('resize',position)
      }
    }
    if(!picker)return
    const native=host&&card
    const paper=native?holdPaper(card,host):null
    let noteHeight=paper?.bounds.height
    const stickers=anchor.type==='stickers'
    let panelHeight=0,frame
    const unsubscribe=native?host.subscribe(event=>{if(event.type==='popover-close')close()}):null
    let cancelled=false
    const position=()=>{
      if(cancelled||!el.current||!anchor.trigger?.isConnected)return
      const panel=el.current.getBoundingClientRect()
      const tools=anchor.trigger.closest('.tools')||anchor.trigger
      if(stickers&&card){
        if(native){
          paper.align(frame)
          // Wait for the new viewport before revealing the grid over the desktop.
          if(!frame||Math.abs(innerWidth-frame.windowWidth)>1||Math.abs(innerHeight-frame.windowHeight)>1)return
        }
        place(stickerPlacement(card,tools.getBoundingClientRect(),panel,frame?.side))
        return
      }
      if(native){
        // WebView2 can report the old viewport for a frame after popover().
        // Only compress the paper if the display itself has too little space.
        const available=screen.availHeight||innerHeight
        const minimum=clamp(available-150,1,252)
        card.style.setProperty('--note-window-height',clamp(available-panelHeight-12,minimum,noteHeight)+'px')
      }
      else if(card){
        card.style.maxHeight=Math.max(120,innerHeight-Math.min(panelHeight+22,252))+'px'
        card.style.removeProperty('--popover-lift')
        const toolbar=tools.getBoundingClientRect()
        const room=window.innerHeight-toolbar.bottom-18
        const lift=Math.min(Math.max(0,panelHeight-room),Math.max(0,card.getBoundingClientRect().top-10))
        card.style.setProperty('--popover-lift',-lift+'px')
      }
      const toolbar=tools.getBoundingClientRect()
      const top=toolbar.bottom+8
      place({left:clamp(toolbar.left+(toolbar.width-panel.width)/2,10,Math.max(10,window.innerWidth-panel.width-10)),
        top,maxHeight:Math.max(0,window.innerHeight-top-10)})
    }
    const fitPanel=()=>{
      const panel=el.current
      if(cancelled||!panel)return
      // Include rows clipped by the previous window size and allow for DPI rounding.
      const height=stickers?stickerWindow.stickerHeight:panel.scrollHeight+panel.offsetHeight-panel.clientHeight+2
      if(height===panelHeight)return
      panelHeight=height
      if(!native)return position()
      host.popover(stickers?stickerWindow:panelHeight+12).then(result=>{
        if(cancelled)return
        if(!Number.isFinite(result?.height)){close();return}
        noteHeight=result.height
        frame=result
        if(!stickers)paper.align(frame)
        position()
      }).catch(()=>{if(!cancelled)close()})
    }
    fitPanel()
    // The inline font list expands and collapses while the same panel stays open.
    const content=el.current.querySelector('.note-typography,.choose-paper')
    const observer=content&&new ResizeObserver(fitPanel)
    observer?.observe(content)
    window.addEventListener('resize',position)
    return ()=>{
      cancelled=true
      observer?.disconnect()
      unsubscribe?.()
      window.removeEventListener('resize',position)
      card?.style.removeProperty('--popover-lift')
      if(!stickers&&!native)card?.style.removeProperty('max-height')
      paper?.close()
    }
  },[anchor,close,picker,card])
  useEffect(()=>{
    // Switching tools must finish the click before the paper returns to its
    // original position, especially when the note sits at the bottom edge.
    const tools=anchor.trigger?.closest('.tools')
    const dismiss=e=>{if(!el.current?.contains(e.target)&&!tools?.contains(e.target))close()}
    const key=e=>{if(e.key==='Escape') close()}
    window.addEventListener('pointerdown',dismiss)
    window.addEventListener('keydown',key)
    return ()=>{
      window.removeEventListener('pointerdown',dismiss)
      window.removeEventListener('keydown',key)
    }
  },[anchor,close])
  const style=picker?(placement||{left:10,top:0,visibility:'hidden',maxHeight:'none'}):undefined
  return createPortal(<div ref={el} className="paper-pop frost" data-popup={anchor.type} style={style}
    onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>e.stopPropagation()}>{children}</div>,document.body)
}
export function Paper({note:n,patch,settings,focus,restore,mini,children}) {
  const [surfaces]=useState(()=>new Map())
  const [popup,show]=useState(null)
  const [active,select]=useState(null)
  const [group,choose]=useState(stickerGroups[0])
  const sheet=useRef()
  const focusText=()=>sheet.current.querySelector('.paper-body,.paper-list textarea')?.focus()
  const kind=n.style
  const selected=n.stickers.find(s=>s.id===active)
  const locked=n.locked
  const toggleLock=()=>patch({locked:!locked})
  const close=useCallback(()=>show(null),[])
  const menu=type=>e=>{e.preventDefault();show({x:e.clientX,y:e.clientY,type,trigger:e.currentTarget})}
  function openReminder(e,index) {
    e.preventDefault()
    e.stopPropagation()
    const trigger=sheet.current.querySelectorAll('.paper-list textarea')[index]
    show({type:'line',trigger,index,x:e.clientX,y:e.clientY})
  }
  useEffect(()=>{
    if(!focus)return
    const index=focus.line && n.lineReminders?.findIndex(a=>a?.id===focus.line)
    const field=sheet.current.querySelectorAll('.paper-list textarea')[index]
    if(!field)return focusText()
    close()
    field.focus({preventScroll:true})
    field.scrollIntoView({block:'center'})
    field.animate?.([{backgroundColor:'#fff18bcc'},{backgroundColor:'transparent'}],1300)
  },[focus])
  const holdDock=!!popup && n.hidden==='top'
  useEffect(()=>{
    if(!holdDock)return
    host?.window({holdDock:true})
    mini?.hold?.(true)
    return ()=>{
      host?.window({holdDock:false})
      mini?.hold?.(false)
    }
  },[holdDock])
  useEffect(()=>{
    if(!active) return
    const clear=e=>{
      if(sheet.current?.contains(e.target)&&e.target.closest('.sticker-edit,.decal,.decal-handle'))return
      select(null)
    }
    window.addEventListener('pointerdown',clear)
    return ()=>window.removeEventListener('pointerdown',clear)
  },[active])
  function adjust(id,p) {
    patch({stickers:n.stickers.map(s=>s.id===id?{...s,...p}:s)})
  }
  function removeSticker(id) {
    patch({stickers:n.stickers.filter(s=>s.id!==id)})
    select(null)
  }
  function action(p) {patch(p);close()}
  const defaultSize=Math.max(15,settings.size-6)
  const size=clamp(n.fontSize??defaultSize,12,48)
  const setSize=value=>patch({fontSize:clamp(value,12,48)})
  const style={'--hand':face(n.font||settings.font),'--size':size+'px','--alpha':settings.opacity/100}
  return <article ref={sheet} style={style} className={['sheet',kind,'compact',n.image?'with-image':'',!locked?'unlocked':'',popup?'opened':''].join(' ')}
    onContextMenu={e=>{if(!e.target.closest('input,textarea'))e.preventDefault()}}>
    <div className="surface"/><div className="paper-layer"/>
    {n.snow===true&&<Snow surfaces={surfaces} hasStickers={n.stickers.length>0}/>}
    <button className="lock" title={locked?'解除固定':'固定位置'} aria-label={locked?'解除固定':'固定位置'} onClick={toggleLock}>
      <Decoration kind={kind}/>{locked&&<LockKey className="locked-symbol" size={16} weight="fill"/>}
    </button>
    {children}
    {kind==='paw'&&<div className="pawprint"><i/><b/><em/></div>}
    <div className={'writing'+(!n.title?' untitled':'')}>
      {n.image&&<Photo note={n} patch={patch} replace={()=>addPhoto(patch)}/>}
      {(!n.image||n.title)&&<div className="paper-heading">
        <textarea rows={1} aria-label="便签标题" value={n.title} placeholder="标题"
          onChange={e=>patch({title:e.target.value.replace(/[\r\n]+/g,' ')})}
          onKeyDown={e=>{
            if(e.key!=='Enter'||e.nativeEvent.isComposing)return
            e.preventDefault()
            focusText()
          }}/>
        {n.title&&<span aria-hidden>{n.title}</span>}
      </div>}
      {n.checks?<List note={n} patch={patch} openReminder={openReminder}/>:
        <textarea className="paper-body" rows={1} aria-label="便签正文" spellCheck={false} value={n.text}
          placeholder="写点什么…" onChange={e=>patch(editPlainText(n,e.target.value))}/>}
    </div>
    {n.stickers.map(s=><Decal key={s.id} sticker={s} active={active===s.id} surfaces={n.snow===true?surfaces:null}
      select={select} adjust={adjust} remove={removeSticker} openLayers={menu('layers')} scale={mini ? 0.68 : 1}/>)}
    {selected&&<div className="sticker-edit frost">
      <Icon name="缩小" icon={Minus} onClick={()=>adjust(active,{size:stickerSize(selected.size-10)})}/>
      <Icon name="放大" icon={Plus} onClick={()=>adjust(active,{size:stickerSize(selected.size+10)})}/>
      <Icon name="完成" icon={Check} onClick={()=>select(null)}/>
    </div>}
    {mini&&<button type="button" className="ico snow-toggle" aria-label="飘雪" aria-pressed={n.snow===true}
      title={n.snow?'关闭飘雪并清除积雪':'开启飘雪和积雪'} onClick={()=>action({snow:n.snow!==true})}>
      <Snowflake weight="bold" aria-hidden/>
    </button>}
    {!selected&&<div className="tools frost">
      <Icon name="样式" icon={Palette} onClick={menu('style')}/>
      <button className="ico note-type" title="字体和字号" aria-label="字体和字号" aria-expanded={popup?.type==='font'}
        onClick={menu('font')}><TextT size={17}/><span>{size}</span></button>
      <Icon name="贴纸" icon={Smiley} onClick={menu('stickers')}/>
      <Icon name="清单模式" icon={ListChecks} active={!!n.checks} onClick={()=>patch(toggleList(n))}/>
      {restore&&<Icon icon={Monitor} name="取回" onClick={restore}/>}
    </div>}
    {popup?.type==='line' ? n.checks&&<Popup anchor={popup} close={close}>
      <LineReminder key={popup.index} note={n} index={popup.index}
        apply={p=>{action(p);popup.trigger.focus({preventScroll:true})}}
        close={()=>{close();popup.trigger.focus({preventScroll:true})}}/>
    </Popup> : popup?.type==='layers' ? selected&&<StickerLayers anchor={popup} close={close} stickers={n.stickers}
      selected={selected} change={stickers=>action({stickers})}/> : popup&&<Popup key={popup.type} anchor={popup} close={close}>
      <div className="pop-title"><strong>{{style:'便签样式',stickers:'贴纸',font:'字体和字号'}[popup.type]}</strong>
        <Icon icon={X} name="关闭" onClick={close}/></div>
      {popup.type==='style'&&<div className="choose-paper">
        {Object.entries(papers).map(([k,v])=><label key={k}>
          <Swatch kind={k} selected={kind===k} onClick={()=>patch({style:k})}/><small>{v}</small>
        </label>)}
      </div>}
      {popup.type==='stickers'&&<StickerPicker group={group} choose={choose} add={type=>{
        const a=placeSticker(type,n.stickers)
        action({stickers:[...n.stickers,a]});select(a.id)
      }}/>}
      {popup.type==='font'&&<div className="note-typography">
        <FontPicker value={n.font||''} defaultFont={settings.font} change={font=>patch({font})}/>
        <button disabled={n.fontSize==null} onClick={()=>patch({fontSize:null})}>跟随默认字号</button>
        <div className="note-font-size">
          <Icon name="减小字号" icon={Minus} disabled={size<=12} onClick={()=>setSize(size-1)}/>
          <input type="range" aria-label="便签字号" min={12} max={48} value={size} aria-valuetext={size+' px'}
            style={{'--fill':(size-12)/36*100+'%'}}
            onChange={e=>setSize(e.target.valueAsNumber)}/>
          <Icon name="增大字号" icon={Plus} disabled={size>=48} onClick={()=>setSize(size+1)}/>
          <output>{size} px</output>
        </div>
      </div>}
    </Popup>}
  </article>
}
