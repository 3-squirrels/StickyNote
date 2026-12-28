import {emptyPlanner} from './plannerModel.js'
import {retainSent} from './lineReminders.js'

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
export const reminderCharacters = {
  orange:'橘子糖',bean:'小豆泥',jelly:'果冻',guo:'锅小酥',santa:'圣诞老人',
  bikini:'比奇堡家族',moon:'月光引航'
}
export const tabColors = {
  sun:{label:'暖黄',bg:'#ffe785',edge:'#dfa834',ink:'#4c3810'},
  coral:{label:'蜜桃',bg:'#ffc9b5',edge:'#de8366',ink:'#5a2718'},
  blush:{label:'樱粉',bg:'#ffd0de',edge:'#d97f9b',ink:'#592236'},
  mint:{label:'薄荷',bg:'#c5ead2',edge:'#6eb089',ink:'#1d4430'},
  sky:{label:'晴空',bg:'#c5e2fb',edge:'#6fa4d4',ink:'#1b3b57'},
  lilac:{label:'香芋',bg:'#ddd1fa',edge:'#9a84d1',ink:'#36275c'},
  sage:{label:'抹茶',bg:'#d9e7b2',edge:'#92a856',ink:'#374518'},
  sand:{label:'燕麦',bg:'#e8dfd3',edge:'#ae9f8c',ink:'#42382e'}
}
const paperTabColors = {
  butter:'sun',paw:'blush',grid:'sage',tape:'coral',ruled:'sky',ticket:'sand',glass:'lilac'
}
export const tabColorFor = note =>
  Object.hasOwn(tabColors,note?.tabColor) ? note.tabColor : (paperTabColors[note?.style] || 'sun')
export const defaults = {paper:'butter',font:'maoken',size:26,opacity:95,animate:true,character:'orange',leftTabs:true}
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
// Stickers paint in array order, from the back of the note to the front.
export function moveSticker(stickers,from,to) {
  if(from===to || !stickers[from] || !stickers[to])return stickers
  const next=stickers.slice()
  const [item]=next.splice(from,1)
  next.splice(to,0,item)
  return next
}
export const clamp = (n,min,max) => Math.min(Math.max(min,n),max)
export const stickerMin=32, stickerMax=175
export const stickerSize = size => clamp(Math.round(size),stickerMin,stickerMax)
export const stickerAngle = angle => ((Math.round(angle)%360+540)%360)-180

// Allow a little overhang while keeping large stickers within easy reach.
export function stickerPosition(percent,delta,length,width) {
  const inset=clamp((width/2-8)*100/length,4,50)
  return clamp(percent+delta*100/length,inset,100-inset)
}

// x,y point from the sticker centre to the initial press, in display pixels.
export function stickerTransform(sticker,mode,x,y,dx,dy,scale) {
  const radius=Math.hypot(x,y)
  if(radius<1)return {}
  if(mode==='size'){
    // Project onto the diagonal so dragging across the centre stops at the minimum.
    const distance=(x*dx+y*dy)/radius
    return {size:stickerSize(sticker.size+Math.SQRT2*distance/scale)}
  }
  if(Math.hypot(x+dx,y+dy)<3)return {}
  const turn=Math.atan2(x*dy-y*dx,x*(x+dx)+y*(y+dy))
  return {angle:stickerAngle(sticker.angle+turn*180/Math.PI)}
}
export function newNote(style,props={}) {
  return {
    id:uid(),style,font:null,
    locked:false,top:true,hidden:null,deleted:false,desktop:false,archived:false,snow:false,
    title:'',text:'',image:null,stickers:[],checks:null,...props
  }
}
export function initial() {
  const note=newNote(defaults.paper)
  return {version:1,settings:{...defaults},planner:emptyPlanner(),books:[],notes:[note],front:note.id}
}
export const isVisible = n => !n.deleted && !n.hidden && !n.archived

// The main mini window owns one note. In tabbed mode (leftTabs !== false),
// non-front notes stay archived behind the left tabs so creating or switching
// flips pages in place without opening extra desktop windows. When leftTabs is
// disabled, other active notes open as independent desktop windows.
export function normalizeDesktop(state) {
  const {notes}=state
  const single=state.settings?.leftTabs!==false
  const primary=notes.find(n=>n.id===state.front && isVisible(n)) ||
    notes.find(n=>isVisible(n) && !n.desktop) || notes.find(isVisible)
  const front=primary?.id ?? null
  let next=notes
  notes.forEach((note,i)=>{
    if(note.deleted || note.hidden) return
    if(single){
      const archived=note!==primary
      if(note.desktop===false && note.archived===archived) return
      if(next===notes) next=notes.slice()
      next[i]={...note,desktop:false,archived}
      return
    }
    const desktop=!note.archived && note!==primary
    if(note.desktop===desktop) return
    if(next===notes) next=notes.slice()
    next[i]={...note,desktop}
  })
  return next===notes && state.front===front ? state : {...state,front,notes:next}
}

function migrateNote(note,front) {
  if (note.top == null) note={...note,top:true}
  // Discard only obsolete canvas coordinates. Desktop bounds and sticker
  // coordinates live in their own fields and still belong to this note.
  if ('archived' in note && !['wallOnly','x','y','w','h','angle'].some(key=>key in note)) return note
  const {wallOnly,x,y,w,h,angle,...rest}=note
  // v0.4.0 had no wallOnly flag. Only the front note and separate
  // desktop windows were visible outside the old board.
  const onBoard=wallOnly ?? (x!=null && y!=null && !note.desktop && note!==front && !note.browserRect && !note.autoRect)
  return {...rest,archived:!note.hidden && (note.archived ?? (onBoard && !note.deleted))}
}

const isScarf = s => s.type==='santa-scarf'
function migrateStickerOrder(note) {
  if(note.stickerOrder || !note.stickers?.some(isScarf))return note
  // Earlier versions drew every scarf on top regardless of insertion order.
  const ordered=[...note.stickers.filter(s=>!isScarf(s)),...note.stickers.filter(isScarf)]
  return {...note,stickers:ordered,stickerOrder:'bottom-first'}
}

export function prepareStudio(data) {
  if(!data) return initial()
  // Previous releases cleared the sample flag on the first edit. Never
  // infer that a note is disposable from its text, image or position.
  const kept=data.notes.filter(n=>n.sample!==true)
  const shown=n=>isVisible(n)&&!n.wallOnly
  const front=kept.find(n=>n.id===data.front && shown(n)) || kept.find(shown)
  const notes=kept.map(n=>migrateStickerOrder(migrateNote(n,front)))
  let settings=data.settings || {...defaults}
  if('phrases' in settings) {
    const phrases=cleanPhrases(settings.phrases)
    if(!Array.isArray(settings.phrases)||phrases.length!==settings.phrases.length) settings={...settings,phrases}
  }
  if(!Object.hasOwn(reminderCharacters,settings.character)) settings={...settings,character:defaults.character}
  if(typeof settings.leftTabs!=='boolean') settings={...settings,leftTabs:defaults.leftTabs}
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
  if(patch.stickers?.some(isScarf))patch={...patch,stickerOrder:'bottom-first'}
  return notes.map(n=>{
    if(n.id!==id)return n
    const next={...n,...patch,...(n.sample===true?{sample:false}:{})}
    if(n.lineReminders && patch.lineReminders)next.lineReminders=retainSent(n.lineReminders,patch.lineReminders)
    return next
  })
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
