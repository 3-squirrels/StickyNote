import React,{useState} from 'react'
import {ArrowLeft,ArrowUUpLeft,MagnifyingGlass,PencilSimple,X} from '@phosphor-icons/react'
import {Decoration,Icon,Paper} from './Paper'
import {MiniMenu} from './Mini'
import {preview} from './model'

const locations={all:'全部',desktop:'桌面',side:'侧边',archived:'已收起'}
const empty={
  all:'还没有便签',desktop:'桌面上没有便签',archived:'还没有收起的便签',
  side:'将便签拖到屏幕左侧、右侧或顶部即可收纳',trash:'回收站是空的'
}
const group=n=>n.hidden?'side':n.archived?'archived':'desktop'

export default function NoteList({panel,notes,settings,patch,show,close}) {
  const [query,search]=useState('')
  const [filter,choose]=useState(panel==='side'?'side':'all')
  const [editing,edit]=useState(null)
  const trash=panel==='trash'
  const term=query.trim().toLowerCase()
  const items=notes.filter(n=>!!n.deleted===trash)
  const current=items.find(n=>n.id===editing && group(n)!=='desktop')

  if(current)return <>
    <div className="pop-title">
      <button className="list-back" onClick={()=>edit(null)}><ArrowLeft size={16}/>返回列表</button>
      <MiniMenu key={current.id} note={current} patch={p=>patch(current.id,p)}/>
      <Icon icon={X} name="关闭" onClick={close}/>
    </div>
    <div className="peek"><Paper note={current} settings={settings}
      patch={p=>patch(current.id,p)} restore={()=>show(current)}/></div>
  </>

  const matches=items.filter(n=>(filter==='all'||filter===group(n))&&
    (!term||n.title.toLowerCase().includes(term)||n.text.toLowerCase().includes(term)))
  return <>
    <div className="pop-title">
      <h2>{trash?'回收站':'全部便签'}<small>{items.length}</small></h2>
      <Icon icon={X} name="关闭" onClick={close}/>
    </div>
    <label className="note-search"><MagnifyingGlass size={16}/>
      <input autoFocus type="search" placeholder="搜索标题和正文" aria-label="搜索便签" value={query} onChange={e=>search(e.target.value)}/>
    </label>
    {!trash&&<div className="note-filters" role="group" aria-label="便签位置">
      {Object.entries(locations).map(([id,label])=>
        <button key={id} aria-pressed={filter===id} onClick={()=>choose(id)}>{label}</button>)}
    </div>}
    <div className="results">
      {!matches.length&&<p>{term?'没有找到相关便签':empty[trash?'trash':filter]}</p>}
      {matches.map(n=>{
        const label={left:'左侧',right:'右侧',top:'顶部'}[n.hidden]||locations[group(n)]
        const title=preview(n)
        const body=n.text.trim().slice(n.title.trim()?0:title.length).trim()
        const away=group(n)!=='desktop'
        return <div className="note-row" key={n.id}>
          <button className="summary" title={trash?'恢复到桌面':away?'放回桌面':'定位便签'} onClick={()=>show(n)}>
            <i className={'swatch '+n.style} aria-hidden="true">
              <span className="surface"/>{n.image?<img src={n.image} alt="" loading="lazy"/>:<Decoration kind={n.style}/>}
            </i>
            <span className="note-excerpt">{title}{body&&<small>{body}</small>}</span>
            {trash?<><ArrowUUpLeft size={15}/>恢复</>:label}
          </button>
          {!trash&&away&&<Icon icon={PencilSimple} name={'预览并编辑 · '+title} onClick={()=>edit(n.id)}/>}
        </div>
      })}
    </div>
  </>
}
