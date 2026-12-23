import {emptyPlanner} from './plannerModel.js'

export const papers = {
  butter:'经典图钉', tape:'和纸胶带', ruled:'活页横线', grid:'方格手账',
  ticket:'票根清单', paw:'猫爪便签', glass:'雾面玻璃'
}
export const fonts = {
  yozai:'悠哉字体', xiaolai:'小赖字体', yshi:'写意体', maoken:'猫啃硬笔楷书',
  slide:'演示夏行楷', longcang:'龙藏体', huiting:'慧庭手写体', liujianmaocao:'流江毛笔草体',
  zhimangxing:'志莽行书', chill:'寒蝉书体春风', system:'系统字体'
}
export const face = id => id === 'system' ? 'var(--ui)' : id + ', "KaiTi", var(--ui)'
export const defaults = {paper:'butter',font:'maoken',size:26,opacity:95,animate:true,wall:'cream'}
export const uid = () => crypto.randomUUID()
export const preview = n => n.title.trim() || n.text.trim().split('\n')[0] || '空白便签'
export function sticker(type,x=84,y=82,size=76,angle=10) {
  return {id:uid(),type,x,y,size,angle}
}
export const W=1320, H=718
export const clamp = (n,min,max) => Math.min(Math.max(min,n),max)
// Fill the six open wall positions before staggering further rows.
function wallPosition(index,w,h) {
  const offset=(Math.floor(index/6)%4)*18
  return {
    x:clamp((index%3+.5)*W/3-w/2+offset,0,W-w),
    y:clamp((Math.floor(index/3)%2+.5)*H/2-h/2+offset,32,H-h)
  }
}
export function newNote(style,index=0,props={}) {
  const {w=326,h=279}=props
  return {
    id:uid(),style, ...wallPosition(index,w,h), w,h, angle:0, font:null,
    locked:false,top:false,hidden:null,deleted:false,desktop:false,
    title:'',text:'',image:null,stickers:[],checks:null,...props
  }
}
export function initial() {
  const note=newNote(defaults.paper)
  return {version:1,settings:{...defaults},planner:emptyPlanner(),books:[],notes:[note],front:note.id}
}
const visible = n => !n.deleted && !n.hidden && !n.wallOnly

// The main mini window owns one note. Only the other active notes need a
// separate desktop window. Preserve identities on ordinary text edits.
export function normalizeDesktop(state) {
  const {notes}=state
  const primary=notes.find(n=>n.id===state.front && visible(n)) ||
    notes.find(n=>visible(n) && !n.desktop) || notes.find(visible)
  const front=primary?.id ?? null
  let next=notes
  notes.forEach((note,i)=>{
    if(note.deleted || note.hidden) return
    const desktop=!note.wallOnly && note!==primary
    if(note.desktop===desktop) return
    if(next===notes) next=notes.slice()
    next[i]={...note,desktop}
  })
  return next===notes && state.front===front ? state : {...state,front,notes:next}
}

export function prepareStudio(data) {
  if(!data) return initial()
  // Previous releases cleared the sample flag on the first edit. Never
  // infer that a note is disposable from its text, image or position.
  const notes=data.notes.filter(n=>n.sample!==true)
  if(!notes.length) notes.push(newNote(data.settings.paper || defaults.paper))
  const saved=notes.find(n=>n.id===data.front)
  const primary=saved?.desktop && notes.find(n=>visible(n) && !n.desktop)
  return normalizeDesktop({...data,notes,front:primary?.id || data.front})
}
export function legacyNotes(source) {
  return (source.notes || []).flatMap(n=>n.pages?.length?n.pages:[n])
    .map((p,i)=>newNote('butter',i,{title:String(p.title||''),text:String(p.text||'')}))
}
export function changeNote(notes,id,patch) {
  return notes.map(n=>n.id===id?{...n,...patch,...(n.sample===true?{sample:false}:{})}:n)
}
export function toggleList(n) {
  const lines=n.text.split('\n')
  if(n.checks) {
    const text=lines.map((line,i)=>n.checks[i]?'☑ '+line:line).join('\n')
    return {text,checks:null}
  }
  const checks=lines.map(line=>/^☑\s?/.test(line))
  const text=lines.map(line=>line.replace(/^[☐☑]\s?/, '')).join('\n')
  return {text,checks}
}
export function arrange(notes) {
  let i=0
  return notes.map(n=>{
    if(n.locked||n.hidden||n.deleted) return n
    return {...n,angle:0,...wallPosition(i++,n.w,n.h)}
  })
}
