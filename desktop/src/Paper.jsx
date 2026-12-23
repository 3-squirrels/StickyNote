import React, {useEffect, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {BookOpenText, GearSix, SlidersHorizontal, ArrowCounterClockwise, ArrowsOutSimple, Check, DotsThree, ImageSquare, ListChecks,
  LockKey, Minus, Monitor, Palette, Plus, PushPin, SidebarSimple, Smiley, Trash, X, TextT} from '@phosphor-icons/react'
import {Sticker,stickers} from './Doodles'
import {clamp,face,papers,fonts,sticker,toggleList,W,H} from './model'
import './paper.css'

export const host=window.stickyHost
export function Icon({name,icon:Glyph,active=false,...props}) {
  return <button type="button" className={'ico'+(active?' on':'')} title={name} aria-label={name} {...props}>
    <Glyph size={20} weight={active?'fill':'regular'}/>
  </button>
}

export function Decoration({kind}) {
  return <span className="fastener" aria-hidden>
    <i/><b/>{kind==='paw' && <><span/><em/></>}
  </span>
}
export function Swatch({kind,onClick,selected=false,label=''}) {
  return <button className={'swatch '+kind+(selected?' chosen':'')} onClick={onClick}
    aria-label={label+papers[kind]} title={label+papers[kind]}>
    <span className="surface"/><Decoration kind={kind}/>
  </button>
}
function drag(e,scale,move,end) {
  e.preventDefault()
  const {clientX:x,clientY:y}=e
  const update=p=>move((p.clientX-x)/scale,(p.clientY-y)/scale,p)
  const stop=p=>{
    window.removeEventListener('pointermove',update)
    window.removeEventListener('pointerup',stop)
    window.removeEventListener('pointercancel',stop)
    end?.(p)
  }
  window.addEventListener('pointermove',update)
  window.addEventListener('pointerup',stop)
  window.addEventListener('pointercancel',stop)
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
function List({note,patch}) {
  const list=useRef()
  const lines=note.text.split('\n')
  function change(i,value) {
    const checks=lines.map((_,j)=>!!note.checks[j])
    const parts=value?.replace(/\r/g,'').split('\n')||[]
    const next=lines.slice()
    next.splice(i,1,...parts)
    checks.splice(i,1,...parts.map((_,k)=>k===0 && !!note.checks[i]))
    patch({text:next.join('\n'),checks})
    if(parts.length!==1) requestAnimationFrame(()=>{
      list.current?.querySelectorAll('input')[Math.max(i+parts.length-1,0)]?.focus()
    })
  }
  return <div ref={list} className="paper-list">
    {lines.map((t,i)=><div key={i} className={note.checks[i]?'crossed':''}>
      <button role="checkbox" aria-label={t||'勾选'} aria-checked={!!note.checks[i]}
        onClick={()=>patch({checks:lines.map((_,j)=>j===i?!note.checks[j]:!!note.checks[j])})}>
        {note.checks[i]&&<Check size={25} weight="bold"/>}
      </button>
      <input aria-label={'清单第 '+(i+1)+' 行'} value={t} placeholder="写点什么…" onChange={e=>change(i,e.target.value)}
        onPaste={e=>{
          const s=e.clipboardData.getData('text/plain')
          if(s.includes('\n')){
            e.preventDefault()
            change(i,t.slice(0,e.target.selectionStart)+s+t.slice(e.target.selectionEnd))
          }
        }}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing) return
          if(e.key==='Enter'){
            e.preventDefault()
            change(i,t.slice(0,e.target.selectionStart)+'\n'+t.slice(e.target.selectionEnd))
          }else if(e.key==='Backspace' && !t && lines.length>1){
            e.preventDefault()
            change(i,null)
          }
        }}/>
    </div>)}
  </div>
}
function Popup({anchor,close,children}) {
  const el=useRef()
  useEffect(()=>{
    const dismiss=e=>{if(!el.current?.contains(e.target)) close()}
    const key=e=>{if(e.key==='Escape') close()}
    window.addEventListener('pointerdown',dismiss)
    window.addEventListener('keydown',key)
    return ()=>{
      window.removeEventListener('pointerdown',dismiss)
      window.removeEventListener('keydown',key)
    }
  })
  const style={left:clamp(anchor.x-146,10,Math.max(10,window.innerWidth-302)),top:clamp(anchor.y+10,10,Math.max(10,window.innerHeight-375))}
  return createPortal(<div ref={el} className="paper-pop frost" style={style} onPointerDown={e=>e.stopPropagation()}>{children}</div>,document.body)
}
export function Paper({note:n,patch,settings,scale=1,raise,native=false,compact=false,focus,edgeHint,restore,mini,children}) {
  const [popup,show]=useState(null)
  const [active,select]=useState(null)
  const [paper,previewPaper]=useState(null)
  const [pos,move]=useState(null)
  const sheet=useRef()
  const title=useRef()
  const kind=paper||n.style
  const free=!native&&!compact
  const selected=n.stickers.find(s=>s.id===active)
  const locked=n.locked
  const toggleLock=()=>patch({locked:!locked})
  const close=()=>{show(null);previewPaper(null)}
  const menu=type=>e=>{e.preventDefault();show({x:e.clientX,y:e.clientY,type})}
  useEffect(()=>{
    if(focus) (sheet.current.querySelector('textarea,.paper-list input')||title.current)?.focus()
  },[focus])
  useEffect(()=>{
    if(!active) return
    const clear=e=>{if(!sheet.current?.querySelector('.sticker-edit')?.contains(e.target))select(null)}
    window.addEventListener('pointerdown',clear)
    return ()=>window.removeEventListener('pointerdown',clear)
  },[active])
  async function photo() {
    close()
    try{
      const image=await pickPhoto()
      if(image) patch({image})
    }catch(e){window.alert(e.message)}
  }
  function adjust(id,p) {
    patch({stickers:n.stickers.map(s=>s.id===id?{...s,...p}:s)})
  }
  function begin(e) {
    if(!free||locked||e.button!==0||e.target.closest('button, input, textarea, .sticker-edit, .handle')) return
    let next=null, side=null
    drag(e,scale,(dx,dy,p)=>{
      next={x:clamp(n.x+dx,0,W-n.w),y:clamp(n.y+dy,26,H-n.h)}
      side=p.clientX<24?'left':p.clientX>innerWidth-24?'right':null
      edgeHint(side)
      move(next)
    },()=>{
      move(null)
      edgeHint(null)
      if(next)patch(side?{hidden:side}:next)
    })
  }
  function resize(e) {
    let next
    drag(e,scale,(dx,dy)=>{
      next={w:clamp(n.w+dx,245,W-n.x),h:clamp(n.h+dy,175,H-n.y)}
      move(next)
    },()=>{if(next)patch(next);move(null)})
  }
  function moveSticker(s,e) {
    select(s.id)
    const {offsetWidth:w,offsetHeight:h}=sheet.current
    const a=(free?n.angle:0)*Math.PI/180
    drag(e,scale,(dx,dy)=>adjust(s.id,{
      x:clamp(s.x+(dx*Math.cos(a)+dy*Math.sin(a))*100/w,4,96),
      y:clamp(s.y+(dy*Math.cos(a)-dx*Math.sin(a))*100/h,4,96)
    }))
  }
  function action(p) {patch(p);close()}
  const {x,y,w,h}={...n,...pos}
  const size=(mini||native||compact)?Math.max(15,settings.size-6):settings.size
  const style={ '--hand':face(n.font||settings.font),'--size':size+'px','--alpha':settings.opacity/100,
    ...(free?{left:x,top:y,width:w,height:h,transform:'rotate('+n.angle+'deg)'}:{}) }
  return <article ref={sheet} style={style} className={['sheet',kind,native?'standalone':'',compact?'compact':'',pos?'moving':'',n.image?'with-image':'',!locked?'unlocked':'',popup?'opened':''].join(' ')}
    onPointerDownCapture={raise} onPointerDown={begin}
    onContextMenu={e=>{if(!e.target.closest('input,textarea'))menu('more')(e)}}>
    <div className="surface"/><div className="paper-layer"/>
    <button className="lock" title={locked?'解除固定':'固定位置'} aria-label={locked?'解除固定':'固定位置'} onClick={toggleLock}>
      <Decoration kind={kind}/>{locked&&<LockKey className="locked-symbol" size={16} weight="fill"/>}
    </button>
    {children}
    {kind==='paw'&&<div className="pawprint"><i/><b/><em/></div>}
    <div className={'writing'+(!n.title?' untitled':'')}>
      {n.image&&<button className="photo" onClick={photo} title="更换照片"><img src={n.image} draggable="false" alt="便签照片"/></button>}
      {(!n.image||n.title)&&<div className="paper-heading">
        <input aria-label="便签标题" ref={title} value={n.title} placeholder="标题" onChange={e=>patch({title:e.target.value})}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)sheet.current.querySelector('textarea,.paper-list input')?.focus()}}/>
        {n.title&&<span aria-hidden>{n.title}</span>}
      </div>}
      {n.checks?<List note={n} patch={patch}/>:
        <textarea aria-label="便签正文" spellCheck={false} value={n.text}
          placeholder="写点什么…" onChange={e=>patch({text:e.target.value})}/>}
    </div>
    {n.stickers.map(s=><button key={s.id} className={'decal'+(active===s.id?' editing':'')} aria-label="调整贴纸"
      style={{left:s.x+'%',top:s.y+'%',width:mini||native?s.size*.68:s.size,transform:'translate(-50%,-50%) rotate('+s.angle+'deg)'}}
      onPointerDown={e=>moveSticker(s,e)} onClick={()=>select(s.id)}><Sticker type={s.type}/></button>)}
    {selected&&<div className="sticker-edit frost">
      <Icon name="缩小" icon={Minus} onClick={()=>adjust(active,{size:Math.max(32,selected.size-10)})}/>
      <Icon name="放大" icon={Plus} onClick={()=>adjust(active,{size:Math.min(175,selected.size+10)})}/>
      <Icon name="旋转" icon={ArrowCounterClockwise} onClick={()=>adjust(active,{angle:selected.angle-15})}/>
      <Icon name="移除贴纸" icon={Trash} onClick={()=>{patch({stickers:n.stickers.filter(s=>s.id!==active)});select(null)}}/>
      <Icon name="完成" icon={Check} onClick={()=>select(null)}/>
    </div>}
    {!selected&&<div className="tools frost">
      <Icon name="样式" icon={Palette} onClick={menu('style')}/>
      <Icon name="贴纸" icon={Smiley} onClick={menu('stickers')}/>
      <Icon name="清单模式" icon={ListChecks} active={!!n.checks} onClick={()=>patch(toggleList(n))}/>
      {mini&&<>
        <Icon name="笔记" icon={BookOpenText} onClick={()=>mini.go(2)}/>
        <Icon name="设置" icon={GearSix} onClick={()=>mini.open('settings')}/>
      </>}
      {mini?null:restore?<Icon icon={Monitor} name="取回" onClick={restore}/>:host&&<Icon name={n.desktop?'收回便签墙':'放到电脑桌面'} icon={Monitor} active={n.desktop} onClick={()=>patch({desktop:!n.desktop})}/>}
      <Icon name="更多操作" icon={mini?SlidersHorizontal:DotsThree} onClick={menu('more')}/>
    </div>}
    {free&&!locked&&<button className="handle" aria-label="调整大小" onPointerDown={resize}><ArrowsOutSimple size={17}/></button>}
    {popup&&<Popup anchor={popup} close={close}>
      <div className="pop-title"><strong>{{style:'便签样式',stickers:'贴纸',more:'便签操作',font:'单张字体'}[popup.type]}</strong><Icon icon={X} name="关闭" onClick={close}/></div>
      {popup.type==='style'&&<>
        <div className="choose-paper">{Object.entries(papers).map(([k,v])=><div key={k}>
          <Swatch kind={k} selected={kind===k} onClick={()=>previewPaper(k)}/><small>{v}</small></div>)}</div>
        <div className="actions"><button className="soft" onClick={close}>取消</button><button className="primary" onClick={()=>action({style:kind})}>应用</button></div>
      </>}
      {popup.type==='stickers'&&<div className="choose-sticker">
        {stickers.map(s=><button key={s.id} title={s.label} onClick={()=>{
          const a=sticker(s.id,65,65)
          action({stickers:[...n.stickers,a]});select(a.id)
        }}><Sticker type={s.id}/></button>)}
      </div>}
      {popup.type==='font'&&<select aria-label="单张字体" value={n.font||''} onChange={e=>action({font:e.target.value||null})}>
        <option value="">跟随设置</option>{Object.entries(fonts).map(([k,label])=><option key={k} value={k}>{label}</option>)}
      </select>}
      {popup.type==='more'&&<div className="menu-list">
        <button onClick={()=>action({locked:!locked})}><LockKey/>{locked?'解除固定':'固定位置'}</button>
        {mini&&host&&<button onClick={()=>action({desktop:!n.desktop})}><Monitor/>{n.desktop?'收回独立便签':'在独立窗口打开'}</button>}
        {host&&<button onClick={()=>action(mini?{top:!n.top}:{top:!n.top,desktop:true})}><PushPin/>{n.top?'取消桌面置顶':'在电脑桌面置顶'}</button>}
        {!n.hidden&&<button onClick={()=>action({hidden:n.x>W/2?'right':'left'})}><SidebarSimple/>藏到侧边</button>}
        <button onClick={photo}><ImageSquare/>{n.image?'更换照片':'添加照片'}</button>
        {n.image&&<button onClick={()=>action({image:null})}><X/>移除照片</button>}
        <button onClick={menu('font')}><TextT/>单张字体</button>
        <button className="danger" onClick={()=>action({deleted:true,hidden:null})}><Trash/>移到回收站</button>
      </div>}
    </Popup>}
  </article>
}
