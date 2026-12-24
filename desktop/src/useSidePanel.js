import {useLayoutEffect} from 'react'

// The menu is positioned inside the sheet. Paper pickers use a fixed body portal.
// Neither temporary desktop expansion nor browser offsets change stored bounds.
export function useSidePanel({trigger, panel, host, close, width, height}) {
  useLayoutEffect(()=>{
    const card=trigger?.closest('.mini-window')
    const sheet=trigger?.closest('.sheet')
    const pop=panel.current
    if(!card||!sheet||!pop)return
    const inside=pop.parentElement===sheet
    let disposed=false, frame
    const set=(key,n)=>card.style.setProperty('--side-'+key,n+'px')
    const freeze=({width,height})=>{set('width',width);set('height',height)}
    const position=()=>{
      if(disposed||!trigger.isConnected||(host&&!frame))return
      const x=frame?.left||0
      set('x',x)
      set('y',frame?.top||0)
      const paper=sheet.getBoundingClientRect()
      // Keep a strip of paper and its menu trigger reachable in narrow previews.
      pop.style.maxWidth=Math.max(154,innerWidth-92)+'px'
      const top=Math.max(8,Math.min(paper.top,innerHeight-200))
      pop.style.maxHeight=Math.max(0,innerHeight-8-top)+'px'
      const panelWidth=pop.getBoundingClientRect().width
      const left=frame?frame.side==='left':paper.right+panelWidth+16>innerWidth&&paper.left>=panelWidth+16
      const start=left?paper.left-panelWidth-8:paper.right+8
      const shift=left?Math.max(0,8-start):Math.min(0,innerWidth-8-panelWidth-start)
      set('x',x+shift)
      pop.style.left=(inside?start-paper.left:start+shift)+'px'
      pop.style.top=(inside?top-paper.top:top)+'px'
      pop.style.visibility='visible'
    }
    const observer=new ResizeObserver(position)
    observer.observe(sheet)
    observer.observe(pop)
    window.addEventListener('resize',position)
    window.addEventListener('blur',close)
    const unsubscribe=host?.subscribe(event=>{if(event.type==='popover-close')close()})
    if(host){
      freeze(card.getBoundingClientRect())
      pop.style.visibility='hidden'
      host.popover({sideWidth:width+6,minHeight:height}).then(result=>{
        if(disposed)return
        if(!result?.width||!result.height){close();return}
        frame=result
        freeze(frame)
        position()
        if(inside)pop.querySelector('button')?.focus({preventScroll:true})
      }).catch(()=>{if(!disposed)close()})
    }else position()
    return ()=>{
      disposed=true
      observer.disconnect()
      unsubscribe?.()
      window.removeEventListener('resize',position)
      window.removeEventListener('blur',close)
      for(const key of ['width','height','x','y'])card.style.removeProperty('--side-'+key)
      for(const key of ['left','top','max-width','max-height','visibility'])pop.style.removeProperty(key)
      host?.popover(0)
    }
  },[trigger,panel,host,close,width,height])
}
