import {clamp} from './model'

// Reserve enough height for the title, category tabs and one sticker row.
export const stickerWindow={sideWidth:298,minHeight:208,stickerHeight:316}

// A WebView can deliver its resize before or after the native command resolves.
// Keep the paper at its original size until the actual viewport is restored.
const active=new WeakMap()
export function holdPaper(card,host){
  const previous=active.get(card)
  previous?.control.abort()
  const control=new AbortController()
  const {signal}=control
  const bounds=previous?.bounds||{width:card.offsetWidth,height:card.offsetHeight,x:screenX,y:screenY}
  active.set(card,{control,bounds})
  const {width,height}=bounds
  const set=(key,value)=>card.style.setProperty('--note-window-'+key,value)
  set('width',width+'px')
  set('height',height+'px')
  function align(frame){
    // A resize may arrive before the reply containing the final offsets.
    const left=frame?frame.left||0:Math.max(0,bounds.x-screenX)
    const top=frame?frame.top||0:Math.max(0,bounds.y-screenY)
    set('x',`clamp(0px, 100vw - ${width}px, ${left}px)`)
    set('y',`clamp(0px, 100vh - ${height}px, ${top}px)`)
  }
  function release(){
    if(signal.aborted)return
    control.abort()
    active.delete(card)
    for(const key of ['width','height','x','y'])card.style.removeProperty('--note-window-'+key)
  }
  function restore(){
    if(signal.aborted)return
    const resized=()=>Math.abs(innerWidth-width)<=1 && Math.abs(innerHeight-height)<=1
    if(resized()||!card.isConnected)return release()
    window.addEventListener('resize',()=>{if(resized())release()},{signal})
    // A display change or a drag can replace the original bounds altogether.
    const timeout=setTimeout(release,500)
    signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true})
  }
  return {align,bounds,close(){
    // Switching between tools transfers the same locked paper to the next
    // picker. Do not collapse and reopen the desktop window between them.
    queueMicrotask(()=>{if(!signal.aborted)host.popover(0).then(restore,release)})
  }}
}

export function stickerPlacement(card,toolbar,panel,side){
  const note=card.getBoundingClientRect()
  const paper=card.querySelector('.sheet').getBoundingClientRect()
  const right=innerWidth-note.right
  if(!side){
    if(innerHeight-note.bottom>=stickerWindow.minHeight)side='bottom'
    else if(Math.max(note.left,right)<stickerWindow.sideWidth && note.top>=stickerWindow.minHeight)side='top'
    else side=right>=stickerWindow.sideWidth||right>=note.left?'right':'left'
  }
  const fit=x=>clamp(x,10,Math.max(10,innerWidth-panel.width-10))
  const center=fit(toolbar.left+(toolbar.width-panel.width)/2)
  if(side==='top')return {left:center,bottom:innerHeight-note.top,maxHeight:note.top-10}
  if(side==='bottom'){
    const top=toolbar.bottom+8
    return {left:center,top,maxHeight:Math.max(0,innerHeight-top-10)}
  }
  const left=side==='left'?paper.left-panel.width-8:paper.right+8
  const top=clamp(paper.top,8,Math.max(8,innerHeight-panel.height-8))
  return {left:fit(left),top,maxHeight:Math.max(0,innerHeight-top-8)}
}
