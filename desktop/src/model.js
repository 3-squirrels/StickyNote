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
export function newNote(style,index,props={}) {
  const i = index % 8
  return {
    id:uid(),style, x:356+i*43, y:124+i*32, w:326, h:279, angle:0, font:null,
    locked:false,top:false,hidden:null,deleted:false,desktop:false,
    title:'',text:'',image:null,stickers:[],checks:null,...props
  }
}
function seed(style,x,y,w,h,angle,title,text,extra) {
  return newNote(style,0,{x,y,w,h,angle,title,text,sample:true,...extra})
}
export function initial() {
  return {version:1,settings:defaults,planner:emptyPlanner(),books:[],
    notes:[
      seed('butter',96,54,330,318,-4.2,'今天要做的事','整理桌面\n完成插画草稿\n去取快递\n晚上散步 30 分钟',{checks:[true,false,false,false],stickers:[sticker('smile',93,90,95,15)]}),
      seed('tape',503,45,309,304,4.5,'','一起去看海吧！',{image:'./train.jpg',stickers:[sticker('heart',91,85,72,8)]}),
      seed('ruled',890,60,335,258,-3.3,'周五分享会','14:30   三楼会议室\n带上电脑和转接头\n记得提前十分钟到～',{stickers:[sticker('star',96,85,79,14)]}),
      seed('grid',125,443,335,215,3.6,'灵感碎片','把收集的落叶做成书签\n试试用玻璃纸压花',{stickers:[sticker('flower',90,79,85,-13)]}),
      seed('paw',529,445,295,205,-4.6,'','回家路上买牛奶\n还有年糕的罐头！',{stickers:[sticker('cat',90,87,88,11)]}),
      seed('ticket',926,382,272,294,3.8,'周末采购','咖啡豆\n草莓和蓝莓\n全麦吐司\n一束小雏菊',{checks:[false,false,false,false]})
    ]
  }
}
export function legacyNotes(source) {
  return (source.notes || []).flatMap(n=>n.pages?.length?n.pages:[n])
    .map((p,i)=>newNote('butter',i,{title:String(p.title||''),text:String(p.text||'')}))
}
export function changeNote(notes,id,patch) {
  return notes.map(n=>n.id===id?{...n,...patch,sample:false}:n)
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
    const j = i++%6
    return {...n,angle:0,x:clamp((j%3+.5)*W/3-n.w/2,0,W-n.w),
      y:clamp((Math.floor(j/3)+.5)*H/2-n.h/2,32,H-n.h)}
  })
}
