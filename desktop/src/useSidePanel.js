import {useLayoutEffect} from 'react'
import {holdPaper} from './paperPicker'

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
    const lock=host?holdPaper(card,host):null
    const position=()=>{
      if(disposed||!trigger.isConnected)return
      card.style.removeProperty('--side-x')
      if(lock&&!lock.align(frame))return
      const paper=sheet.getBoundingClientRect()
      // Keep a strip of paper and its menu trigger reachable in narrow previews.
      pop.style.maxWidth=Math.max(154,innerWidth-92)+'px'
      const top=Math.max(8,Math.min(paper.top,innerHeight-200))
      pop.style.maxHeight=Math.max(0,innerHeight-8-top)+'px'
      const panelWidth=pop.getBoundingClientRect().width
      const left=frame?frame.side==='left':paper.right+panelWidth+16>innerWidth&&paper.left>=panelWidth+16
      const start=left?paper.left-panelWidth-8:paper.right+8
      const shift=left?Math.max(0,8-start):Math.min(0,innerWidth-8-panelWidth-start)
      if(shift)card.style.setProperty('--side-x',((frame?.left||0)+shift)+'px')
      pop.style.left=(inside?start-paper.left:start+shift)+'px'
      pop.style.top=(inside?top-paper.top:top)+'px'
      const opening=pop.style.visibility==='hidden'
      pop.style.visibility='visible'
      if(inside&&opening)pop.querySelector('button')?.focus({preventScroll:true})
    }
    const observer=new ResizeObserver(position)
    observer.observe(sheet)
    observer.observe(pop)
    window.addEventListener('resize',position)
    window.addEventListener('blur',close)
    const unsubscribe=host?.subscribe(event=>{if(event.type==='popover-close')close()})
    if(host){
      pop.style.visibility='hidden'
      host.popover({sideWidth:width+6,minHeight:height}).then(result=>{
        if(disposed)return
        if(!result?.width||!result.height){close();return}
        frame=result
        position()
      }).catch(()=>{if(!disposed)close()})
    }else position()
    return ()=>{
      disposed=true
      observer.disconnect()
      unsubscribe?.()
      window.removeEventListener('resize',position)
      window.removeEventListener('blur',close)
      card.style.removeProperty('--side-x')
      for(const key of ['left','top','max-width','max-height','visibility'])pop.style.removeProperty(key)
      lock?.close()
    }
  },[trigger,panel,host,close,width,height])
}
