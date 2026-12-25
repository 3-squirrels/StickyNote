import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, BellRinging, X } from '@phosphor-icons/react'
import { BeanAvatar, BeanKitten, BeanPaw, BeanSticker } from './BeanKitten'
import { JellyAvatar, JellyKitten, JellyPaws, JellySticker } from './JellyKitten'
import { GuoRain, GuoSticker } from './Guoxiaosu'
import { SantaSticker, SantaScene, SantaFeet } from './Santa'
import { oceanStickers } from './Ocean'
import { BikiniScene, MoonScene } from './OceanReminders'
import { ChristmasHat, Scarf, Apple, Present, ChristmasTree } from './Christmas'
import { stickersById } from './stickers'
import './doodles.css'

const ink = '#372923'
const yellow = '#ffcf48'
const red = '#ff6959'
const ivory = '#fff9eb'
const orange = '#ffae4b'

// All drawings share a 112-unit canvas. Only use Cutout for white-bordered designs.
function Cutout({ d, color, line = color, width = 1.5 }) {
  return <>
    <path d={d} stroke="#fff" strokeWidth="10" fill="white" />
    <path d={d} fill={color} stroke={line} strokeWidth={width} />
  </>
}

function Cheeks({ color = '#fc856a', y = 63 }) {
  return <g fill={color} stroke="none">
    <ellipse cx="25.5" cy={y} rx="9" ry="5.4" />
    <ellipse cx="86" cy={y - 2} rx="9.6" ry="5.7" />
  </g>
}

function DotEyes() {
  return <g stroke="none">
    <ellipse cx="38" cy="47" rx="4.1" ry="6.5" />
    <ellipse cx="72" cy="46" rx="4.4" ry="6.6" />
  </g>
}

const grin = <path d="M31 65C38 87 72 88 81 62" fill="none" strokeWidth="4.8" />
const happyEyes = <path d="M30 50Q36 28 44 49M66 48Q72 26 80 47" fill="none" strokeWidth="5" />
const openMouth = <>
  <path d="M34 61Q53 64 79 57C75 88 44 91 34 61Z" />
  <path d="M46 73Q56 66 69 71Q59 84 46 73" fill={red} stroke="none" />
</>
const face = 'M55 8C81 5 102 25 104 54C106 81 88 102 59 104C32 106 9 90 8 61C6 32 28 10 55 8Z'

function Face({ color = yellow, children }) {
  return <>
    <Cutout d={face} color={color} />
    <path d="M16 72C28 101 80 106 99 69C93 89 78 100 56 101C34 102 21 90 16 72" fill="#a9542c" opacity=".12" stroke="none" />
    <path d="M23 32Q27 25 35 22M43 19L45 18" fill="none" stroke="#fff" opacity=".56" strokeWidth="4.7" />
    {children}
  </>
}

function Sparkle({ x, y, size, color = yellow, cut = false }) {
  return <path transform={`translate(${x} ${y}) scale(${size / 24})`} d="M-1-12Q-3-3-11-1Q-13 0-11 1Q-3 4-1 12Q0 15 1 12Q3 4 11 1Q13 0 11-1Q3-3 1-12Q0-14-1-12Z"
    fill={color} stroke={cut ? 'white' : 'none'} strokeWidth="8" paintOrder="stroke" />
}

const catOutline = 'M14 46Q9 13 18 13C26 14 33 21 40 27Q54 23 70 26Q86 8 93 12Q98 15 97 43C115 69 95 95 60 97C22 100-4 78 14 46Z'
function CatHead({ cut = false }) {
  return <g stroke={ink} fill={ink} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
    {cut && <path d={catOutline} fill="white" stroke="white" strokeWidth="13" />}
    <path d={catOutline} fill={orange} />
    <path d="M18 38Q15 21 19 20Q24 19 33 29Q26 32 18 38M77 29Q87 18 91 19L92 37Q86 32 77 29" fill="#ff9988" stroke="none" />
    <path d="M17 79C7 68 14 57 26 56C45 55 44 36 54 36C64 36 62 55 83 54C96 54 104 66 95 78Q84 94 60 95Q32 97 17 79Z" fill={ivory} stroke="none" />
    <path d="M40 29L46 27Q48 45 40 29M51 27L60 26Q57 41 51 27M64 27L71 28Q64 43 64 27M12 54L24 50Q20 57 11 59M99 51L88 48Q93 54 101 56" fill="#d86432" stroke="none" />
    <g className="doodle-cat-eyes">
      <ellipse cx="37" cy="56" rx="4.9" ry="6.3" stroke="none" />
      <ellipse cx="73" cy="54.5" rx="4.9" ry="6.3" stroke="none" />
      <path d="M36 54h.3M72 52h.3" stroke="#fff" strokeWidth="3" />
    </g>
    <path d="M51 61Q55 59 59 61Q56 67 51 61" />
    <path d="M49 69Q54 85 62 68L55 64Z" fill="#fe9788" strokeWidth="2.4" />
    <path d="M45 66Q50 73 55 64Q61 72 66 65" fill={ivory} />
    <g fill="#f7a28b" stroke="none">
      <ellipse cx="28" cy="67" rx="7.2" ry="4.2" />
      <ellipse cx="83" cy="65" rx="7.2" ry="4.2" />
    </g>
    <path d="M23 65L8 62M23 70L10 74M88 63L104 59M88 68L103 71" strokeWidth="2.6" />
  </g>
}

const drawings = {
  smile: <Face>
    <Cheeks />{happyEyes}{grin}
  </Face>,
  cool: <Face>
    <path d="M15 42Q17 37 25 38L47 39Q53 39 52 45L60 45Q59 39 65 38L92 36Q100 36 97 43L93 55C89 66 66 65 62 55L60 50L52 50C50 60 46 64 34 64Q20 64 18 52Z" fill="#272326" stroke="none" />
    <path d="M33 44L27 52M40 45L36 50M79 42L72 50M86 42L82 47" stroke="#fff" opacity=".8" />
    <path d="M42 75Q60 89 75 68" strokeWidth="4.4" fill="none" />
  </Face>,
  heart: <g transform="rotate(7 56 56)">
    <Cutout d="M55 102C46 93 5 65 9 37C13 10 47 15 53 36C61 6 92 7 99 29C108 55 78 86 59 102Q58 104 55 102Z" color="#ff665e" />
    <path d="M18 36Q22 24 34 27M66 27L68 25" fill="none" stroke="#ffe9cf" strokeWidth="5.5" />
    <path d="M40 81Q63 101 95 47Q88 70 58 97Z" fill="#e54649" stroke="none" />
    <g stroke="#fff7d6" strokeWidth="4.5"><path d="M74 35L76 51M67 44L84 42" /></g>
  </g>,
  flower: <>
    <Cutout d="M39 29C34 2 68 0 69 27C87 4 108 29 87 44C113 44 109 78 86 71C106 92 77 114 67 85C64 114 32 107 40 84C19 105 0 78 25 67C-3 69 5 33 28 43C6 26 31 9 39 29Z" color="#fffcf0" line="#cea65c" width={2.3} />
    <path d="M56 30C88 31 87 77 55 79C25 80 23 31 56 30Z" fill={yellow} stroke="#ffbf35" strokeWidth="2" />
    <path d="M44 49v4M66 48v4M44 60Q56 74 67 59" fill="none" strokeWidth="4" />
    <path d="M39 58h2M70 57h3" stroke="#fa8f62" strokeWidth="4.4" />
  </>,
  star: <>
    <Cutout d="M50 13Q55 4 61 16L72 37L97 40Q109 41 99 51L81 67L85 93Q86 103 75 98L54 85L32 96Q20 103 22 90L28 65L11 48Q2 37 16 37L39 35Z" color="#ffd449" line="#f9ba38" width={2.6} />
    <path d="M42 51l-.5 5M67 51v5M45 62Q54 74 64 62" strokeWidth="4.6" fill="none" />
    <path d="M34 60h3M72 60h3" stroke="#ff8664" strokeWidth="5" />
    <path d="M54 21L49 30" stroke="#fff7c4" strokeWidth="4" />
  </>,
  cat: <CatHead cut />,
  ...oceanStickers,
  santa: <SantaSticker />,
  'santa-hat': <ChristmasHat />,
  'santa-scarf': <Scarf />,
  apple: <Apple />,
  gift: <Present />,
  'christmas-tree': <ChristmasTree />,
  bean: <BeanSticker />,
  'bean-wave': <BeanSticker waving />,
  'jelly-nap': <JellySticker pose="nap" />,
  'jelly-sit': <JellySticker pose="sit" />,
  'jelly-ruff': <JellySticker pose="ruff" />,
  sun: <>
    <Cutout d="M54 8L63 24L78 10L79 30L99 27L89 45L105 54L88 62L101 80L81 79L82 99L64 87L56 104L46 87L29 99L28 80L10 81L23 63L7 56L24 45L11 29L31 31L30 12L45 24Z" color="#ff9850" />
    <path d="M54 23C98 22 99 87 54 88C14 89 11 25 54 23Z" fill={yellow} stroke="none" />
    <path d="M36 49Q42 35 47 50M63 49Q69 35 74 49M41 63Q55 82 70 62" strokeWidth="4.5" fill="none" />
    <path d="M33 58h4M74 58h4" stroke="#ff8465" strokeWidth="6" />
  </>,
  spark: <>
    <Cutout d="M48 13C54 52 71 53 85 55Q94 56 85 60C55 68 53 77 48 97Q46 107 43 99Q35 68 12 61Q4 58 12 55Q38 47 42 14Q45 4 48 13Z" color="#ffb832" />
    <Sparkle x="46" y="57" size="37" color="#fff5a1" />
    <Cutout d="M85 8Q89 23 101 26Q106 28 101 30Q87 34 85 47Q81 50 80 46Q77 33 66 29Q62 27 66 25Q80 21 81 9Q83 5 85 8Z" color="#ff8361" />
    <Sparkle x="85" y="87" size="24" color="#ffbf26" cut />
  </>,
  laugh: <Face>
    <path d="M31 35L43 44L30 50M81 33L68 43L80 49" fill="none" strokeWidth="5.8" />
    {openMouth}
    <path d="M28 56C12 58 3 68 13 77C21 85 29 69 28 56M84 53C98 56 108 64 101 73C92 83 86 68 84 53" stroke="none" fill="#fffdf4" />
  </Face>,
  kiss: <Face color="#ffd663">
    <path d="M33 39Q41 54 49 39M66 37Q74 51 82 36M55 57C72 51 74 62 60 66C74 66 73 77 57 77" strokeWidth="5" fill="none" />
    <Cheeks color="#ffae7c" />
    <Cutout d="M26 91C13 79 4 70 12 62Q18 56 26 65C30 53 44 57 43 67Q42 78 26 91Z" color="#fa6c82" />
  </Face>,
  cry: <Face color="#ffb28e">
    <path d="M22 34Q36 32 42 23M69 22Q76 31 90 31M24 48Q36 39 44 49M67 48Q78 38 87 45" fill="none" strokeWidth="4.7" />
    <path d="M25 49Q33 46 39 48Q33 82 20 95Q10 83 20 73Q28 66 25 49M72 47Q77 43 85 46Q81 60 94 73Q102 81 94 91Q76 84 72 47" stroke="none" fill="#fffef6" />
    <path d="M40 74Q54 42 71 73Z" />
    <path d="M48 71Q54 64 64 71" strokeWidth="2.5" stroke="#f17c75" fill="#f17c75" />
  </Face>,
  angry: <Face color="#f47658">
    <path d="M23 35L45 45M88 32L65 43M39 77Q57 58 73 76" strokeWidth="5" fill="none" />
    <path d="M37 52v4M73 50v4" strokeWidth="7.8" />
    <path d="M52 17Q52 23 46 23M58 17Q58 23 64 23M52 29Q52 25 46 26M58 29Q58 25 64 26" fill="none" strokeWidth="3" stroke={ivory} />
  </Face>,
  shy: <Face color="#ffbca9">
    <path d="M25 43Q35 57 45 41M65 41Q76 55 85 39M45 68Q57 79 68 66" strokeWidth="5" fill="none" />
    <Cheeks color="#ff8579" />
    <g strokeWidth="2.8" stroke="#ce564e"><path d="M20 67l4-8M28 67l4-8M80 65l4-8M88 65l4-8" /></g>
  </Face>,
  sad: <Face color="#ffccaa">
    <DotEyes />
    <path d="M27 37Q36 34 41 27M69 26Q74 32 84 36M42 76Q56 62 69 75" fill="none" strokeWidth="4.5" />
    <path d="M83 56Q73 68 82 71Q92 70 83 56" stroke="none" fill="#fffdf9" />
  </Face>,
  like: <>
    <Cutout d="M30 47C43 42 46 28 49 16C53 6 64 9 67 19Q70 30 65 40L87 38C102 37 105 53 98 60Q103 71 94 76Q96 86 86 90C82 102 58 99 34 94L11 95L10 48Z" color="#ffce6b" line={ink} width={3} />
    <path d="M30 47L34 94L11 95L10 48Z" fill="#f2a277" />
    <path d="M65 40L53 44M97 60L82 61M94 76H81M86 90L76 89" strokeWidth="3.2" />
    <path d="M22 84h1" stroke="#fff" strokeWidth="5.5" />
  </>,
  sprout: <>
    <Cutout d="M48 71C24 77 8 62 9 30Q33 25 51 47C54 19 86 11 102 15Q106 59 64 63L62 98L48 99Z" color="#79b875" />
    <path d="M13 33Q47 33 51 66Q15 70 13 33" fill="#a9d073" stroke="none" />
    <path d="M56 96Q54 52 83 32M53 73Q43 59 26 47" stroke="#52682d" strokeWidth="4" fill="none" />
    <path d="M77 25Q82 22 92 22M21 38h5" strokeWidth="4.5" stroke="#dceaa5" fill="none" />
  </>,
}

export function Sticker({ type }) {
  const chosen = stickersById.get(type) || stickersById.get('smile')
  return <svg className="doodle-sticker" role="img" aria-label={chosen.label} width="100%" height="100%" viewBox="0 0 112 112"
    fill={ink} stroke={ink} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
    {chosen.frame != null ? <GuoSticker frame={chosen.frame}/> : drawings[chosen.id]}
  </svg>
}

const reminderArt = {
  orange: { Avatar: () => <Sticker type="cat"/>, Scene: Kitten, Feet: Paws },
  bean: { Avatar: BeanAvatar, Scene: BeanKitten, Feet: BeanPaw },
  jelly: { Avatar: JellyAvatar, Scene: JellyKitten, Feet: JellyPaws },
  guo: { Avatar: () => <Sticker type="guo-wave"/>, Scene: GuoRain, greeting: '锅小酥来啦' },
  santa: { Avatar: () => <Sticker type="santa"/>, Scene: SantaScene, Feet: SantaFeet, greeting: '圣诞老人来啦' },
  bikini: { Avatar: () => <Sticker type="bikini-sardines"/>, Scene: BikiniScene, greeting: '比奇堡来信' },
  moon: { Avatar: () => <Sticker type="moon-night"/>, Scene: MoonScene, greeting: '月光引航' },
}

export function ReminderAvatar({ character }) {
  const { Avatar } = reminderArt[character] || reminderArt.orange
  return <Avatar/>
}

function Paws() {
  return <svg className="doodle-paws" viewBox="0 0 200 38" aria-hidden="true" fill={ivory} stroke={ink} strokeWidth="2.6" strokeLinecap="round">
    {[0, 1].map(side => <g key={side} transform={side ? 'translate(200 0) scale(-1 1)' : undefined}>
      <path d="M50 19C51 2 74 1 77 17C81 34 49 33 50 19Z" />
      <path d="M52 18Q56 4 68 9Q62 10 60 15Q58 19 52 18" stroke="none" fill={orange} />
      <path d="M58 27L58 22M67 28L66 23" fill="none" strokeWidth="2.1" />
    </g>)}
  </svg>
}

function Kitten() {
  return <svg className="doodle-kitten" viewBox="0 0 200 138" aria-hidden="true" fill="none" stroke={ink}
    strokeWidth="2.8" strokeLinejoin="round" strokeLinecap="round">
    <g className="doodle-bounce">
      <g className="doodle-tail">
        <path d="M129 159C166 150 183 123 167 102Q162 96 167 91C173 85 183 92 187 105C197 138 165 166 133 173Z" fill={orange} />
        <path d="M168 101C157 87 178 84 184 102Q175 98 168 101" fill={ivory} stroke="none" />
        <path d="M174 113L186 109M174 125L185 127" stroke="#d86432" strokeWidth="5" />
      </g>
      <path d="M56 178C57 132 57 107 100 107C135 107 144 132 145 178Z" fill={orange} />
      <path d="M77 176Q79 124 100 126Q123 123 125 176" fill={ivory} stroke="none" />
      <path d="M68 113Q98 121 132 110L136 121Q106 137 65 124Z" fill="#75873f" />
      <circle cx="101" cy="130" r="7.5" fill={yellow} strokeWidth="2.3" />
      <path d="M101 133V138" strokeWidth="3.3" />
      <g transform="translate(44 24)"><CatHead /></g>
    </g>
    <g className="doodle-twinkle">
      <Sparkle x={29} y={75} size={22} />
      <Sparkle x={42} y={54} size={10} color="#ff9967" />
      <Sparkle x={163} y={61} size={17} />
    </g>
  </svg>
}

function reminderTime({ date, time }) {
  if (!date) return time
  const [, month, day] = date.split('-')
  return `${Number(month)}月${Number(day)}日  ${time}`
}

function countdown({ minutes }) {
  return minutes > 0 ? `还有 ${minutes} 分钟` : '时间到啦'
}

function reminderKind(item) {
  return item.kind === 'event' ? '日程' : item.kind === 'line' ? '便签' : '待办'
}

export function CatReminder({ items, ...props }) {
  if (!items?.length) return null
  const batch = items.map(item => [item.id, item.date, item.time].join('/')).join('|')
  return <ReminderBatch key={batch} items={items} {...props} />
}

function ReminderBatch({ items, onOpen, onClose, character = 'orange', animate = true, autoClose = true, preview = false }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    if (!autoClose || hovered || focused) return
    const timer = setTimeout(() => closeRef.current?.(), 10000)
    return () => clearTimeout(timer)
  }, [autoClose, hovered, focused])

  const single = items.length === 1
  const first = items[0]
  const { Scene, Feet, greeting = '喵' } = reminderArt[character] || reminderArt.orange
  return <aside className={`doodle-reminder${animate ? ' doodle-play' : ''}`} data-character={character} aria-live="polite">
    <Scene animate={animate}/>
    <div className="doodle-panel" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={event => setFocused(event.currentTarget.contains(event.relatedTarget))}>
      <div className="doodle-caption">
        <BellRinging size={18} weight="fill" />
        {greeting}，{single ? `${countdown(first)}！` : `${items.length} 条提醒`}
        <button type="button" className="doodle-close" aria-label="关闭提醒" onClick={() => onClose()}><X size={17} weight="bold" /></button>
      </div>
      {single ? <>
        <strong className="doodle-task" title={first.title}>{first.title}</strong>
        <div className="doodle-footer">
          <time>{reminderTime(first)}</time>
          <button type="button" className="doodle-open" onClick={() => onOpen(first)}>
            {preview ? '返回设置' : '查看' + reminderKind(first)} <ArrowRight size={15} weight="bold" />
          </button>
        </div>
      </> : <div className="doodle-list">
        {items.map(item => <button key={item.id} type="button" title={item.title} onClick={() => onOpen(item)}>
          <span>
            <strong>{item.title}</strong>
            <time>{reminderKind(item)} · {reminderTime(item)} · {countdown(item)}</time>
          </span>
          <ArrowRight size={16} weight="bold" />
        </button>)}
      </div>}
    </div>
    {Feet && <Feet/>}
  </aside>
}
