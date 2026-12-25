import {reminderCharacters} from './model.js'

// Keep saved sticker IDs independent of the category order and display names.
function group(id,label,entries) {
  return {id,label,items:entries.map(([type,name,frame])=>({
    id:type,name,frame,label:reminderCharacters[id] ? reminderCharacters[id]+' · '+name : name
  }))}
}

export const stickerGroups = [
  group('christmas','圣诞节',[
    ['santa','圣诞老人'], ['santa-hat','圣诞帽'], ['santa-scarf','圣诞围巾'],
    ['apple','平安苹果'], ['gift','圣诞礼物'], ['christmas-tree','圣诞树']
  ]),
  group('bikini',reminderCharacters.bikini,[
    ['bikini-cool','酷酷鱼'], ['bikini-limp','懒懒鱼'], ['bikini-dazed','愣愣鱼'],
    ['bikini-dopey','呆呆鱼'], ['bikini-flat','躺平鱼'], ['bikini-work','打工鱼'],
    ['bikini-sardines','沙丁鱼兄弟']
  ]),
  group('moon',reminderCharacters.moon,[
    ['moon-wave','乘风破浪'], ['moon-sail','扬帆出发'], ['moon-night','月牙晚安'],
    ['moon-boat','星愿纸船'], ['moon-tide','浪花朵朵'], ['moon-star','拾星']
  ]),
  group('guo','锅小酥',[
    ['guo-wave','打招呼',0], ['guo-love','抱抱你',1], ['guo-nap','打个盹',2],
    ['guo-angry','气炸了',3], ['guo-cry','泪汪汪',4], ['guo-party','叠叠乐',5]
  ]),
  group('jelly','果冻',[
    ['jelly-nap','趴趴睡'], ['jelly-sit','靠墙坐'], ['jelly-ruff','花边围脖']
  ]),
  group('bean','小豆泥',[
    ['bean','爱心大头'], ['bean-wave','歪头举爪']
  ]),
  group('mood','心情铺子',[
    ['smile','笑眯眯'], ['cool','耍酷'], ['laugh','笑出泪'], ['kiss','飞吻'],
    ['cry','大哭'], ['angry','生气'], ['shy','害羞'], ['sad','委屈'],
    ['flower','雏菊'], ['sun','晴天'], ['star','小星星'], ['spark','闪闪发亮'],
    ['heart','爱心'], ['like','点赞'], ['sprout','新芽'], ['cat','小橘猫']
  ])
]

export const stickersById = new Map(stickerGroups.flatMap(group=>group.items.map(item=>[item.id,item])))
