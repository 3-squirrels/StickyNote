import React from 'react'
import {createRoot} from 'react-dom/client'
import {invoke,isTauri} from '@tauri-apps/api/core'
import {ArrowCircleDown, MagnifyingGlass, NotePencil, Power, Recycle, SidebarSimple} from '@phosphor-icons/react'
import './app.css'
import './tray.css'

const items=[
  ['open','打开主窗口'],
  ['new','新建桌面便签',NotePencil],
  ['search','全部便签',MagnifyingGlass],
  ['side','侧边收纳',SidebarSimple],
  ['trash','回收站',Recycle],
  ['updates','检查更新',ArrowCircleDown],
  ['quit','退出',Power],
]

function choose(action){
  if(isTauri())invoke('desktop',{method:'tray',input:action}).catch(console.error)
}

function navigate(e){
  const buttons=e.currentTarget.querySelectorAll('button')
  const index=Array.prototype.indexOf.call(buttons,e.target)
  let next
  switch(e.key){
    case 'Escape':case 'Tab':
      e.preventDefault()
      choose('dismiss')
      return
    case 'ArrowDown':next=(index+1)%buttons.length;break
    case 'ArrowUp':next=index<=0?buttons.length-1:index-1;break
    case 'Home':next=0;break
    case 'End':next=buttons.length-1;break
    default:return
  }
  e.preventDefault()
  buttons[next].focus()
}

function TrayMenu(){
  const menu=React.useRef(null)
  React.useLayoutEffect(()=>{
    function reset(){
      menu.current.scrollTop=0
      menu.current.focus({preventScroll:true})
    }
    if(document.hasFocus())reset()
    window.addEventListener('focus',reset)
    return ()=>window.removeEventListener('focus',reset)
  },[])
  return <div className="tray-stage" onContextMenu={e=>e.preventDefault()}
    onPointerDown={e=>{if(e.currentTarget===e.target)choose('dismiss')}}>
    <div ref={menu} className="tray-menu frost menu-list" role="menu" aria-label="便签菜单" tabIndex={-1}
      onKeyDown={navigate}>
      {items.map(([id,label,Icon])=><React.Fragment key={id}>
        {(id==='search'||id==='updates')&&<hr/>}
        <button role="menuitem" tabIndex={-1} data-action={id} onClick={()=>choose(id)}>
          {Icon?<Icon aria-hidden="true"/>:<img src="./sticky.png" alt=""/>}
          {label}
          {id==='new'&&window.stickyShortcut!==false&&<kbd>Ctrl+Alt+N</kbd>}
        </button>
      </React.Fragment>)}
    </div>
  </div>
}

createRoot(document.getElementById('root')).render(<TrayMenu/>)
