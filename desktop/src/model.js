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
export const reminderCharacters = {orange:'橘子糖',bean:'小豆泥'}
export const defaults = {paper:'butter',font:'maoken',size:26,opacity:95,animate:true,character:'orange'}
export function cleanPhrases(lines) {
  return Array.isArray(lines) ? lines.filter(line=>typeof line==='string' && line.trim()) : []
}
export const uid = () => crypto.randomUUID()
export const preview = n => n.title.trim() || n.text.trim().split('\n')[0] || '空白便签'
export function sticker(type,x=84,y=82,size=76,angle=10) {
  return {id:uid(),type,x,y,size,angle}
}
export function placeSticker(type,placed) {
  const spots=[[65,65],[32,65],[65,34],[32,34]]
  const [x,y]=spots.find(([x,y])=>placed.every(s=>Math.hypot(x-s.x,y-s.y)>25)) || [50,50]
  return sticker(type,x,y,76,type==='bean-wave'?-4:10)
}
export const clamp = (n,min,max) => Math.min(Math.max(min,n),max)
export function newNote(style,props={}) {
  return {
    id:uid(),style,font:null,
    locked:false,top:false,hidden:null,deleted:false,desktop:false,archived:false,
    title:'',text:'',image:null,stickers:[],checks:null,...props
  }
}
export function initial() {
  const note=newNote(defaults.paper)
  return {version:1,settings:{...defaults},planner:emptyPlanner(),books:[],notes:[note],front:note.id}
}
export const isVisible = n => !n.deleted && !n.hidden && !n.archived

// The main mini window owns one note. Only the other active notes need a
// separate desktop window. Preserve identities on ordinary text edits.
export function normalizeDesktop(state) {
  const {notes}=state
  const primary=notes.find(n=>n.id===state.front && isVisible(n)) ||
    notes.find(n=>isVisible(n) && !n.desktop) || notes.find(isVisible)
  const front=primary?.id ?? null
  let next=notes
  notes.forEach((note,i)=>{
    if(note.deleted || note.hidden) return
    const desktop=!note.archived && note!==primary
    if(note.desktop===desktop) return
    if(next===notes) next=notes.slice()
    next[i]={...note,desktop}
  })
  return next===notes && state.front===front ? state : {...state,front,notes:next}
}

function migrateNote(note,front) {
  // Discard only obsolete canvas coordinates. Desktop bounds and sticker
  // coordinates live in their own fields and still belong to this note.
  if ('archived' in note && !['wallOnly','x','y','w','h','angle'].some(key=>key in note)) return note
  const {wallOnly,x,y,w,h,angle,...rest}=note
  // v0.4.0 had no wallOnly flag. Only the front note and separate
  // desktop windows were visible outside the old board.
  const onBoard=wallOnly ?? (x!=null && y!=null && !note.desktop && note!==front && !note.browserRect && !note.autoRect)
  return {...rest,archived:!note.hidden && (note.archived ?? (onBoard && !note.deleted))}
}

export function prepareStudio(data) {
  if(!data) return initial()
  // Previous releases cleared the sample flag on the first edit. Never
  // infer that a note is disposable from its text, image or position.
  const kept=data.notes.filter(n=>n.sample!==true)
  const shown=n=>isVisible(n)&&!n.wallOnly
  const front=kept.find(n=>n.id===data.front && shown(n)) || kept.find(shown)
  const notes=kept.map(n=>migrateNote(n,front))
  let settings=data.settings || {...defaults}
  if('phrases' in settings) {
    const phrases=cleanPhrases(settings.phrases)
    if(!Array.isArray(settings.phrases)||phrases.length!==settings.phrases.length) settings={...settings,phrases}
  }
  if(!Object.hasOwn(reminderCharacters,settings.character)) settings={...settings,character:defaults.character}
  if(Object.hasOwn(settings,'wall')) {
    const {wall,...current}=settings
    settings=current
  }
  if(!notes.length) notes.push(newNote(settings.paper || defaults.paper))
  const saved=notes.find(n=>n.id===data.front)
  const primary=saved?.desktop && notes.find(n=>isVisible(n) && !n.desktop)
  return normalizeDesktop({...data,settings,notes,front:primary?.id || data.front})
}
export function legacyNotes(source) {
  return (source.notes || []).flatMap(n=>n.pages?.length?n.pages:[n])
    .map(p=>newNote('butter',{title:String(p.title||''),text:String(p.text||'')}))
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
