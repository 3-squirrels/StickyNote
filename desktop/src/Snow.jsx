import React, {memo, useEffect, useId, useRef, useState} from 'react'
import {Snowflake} from '@phosphor-icons/react'
import {radius} from './snowProfile'
import './snow.css'

// The cap sits above the paper edge but behind the pin, tape and date.
function SnowCap() {
  return <svg className="snow-cap" viewBox="0 0 280 24" preserveAspectRatio="none" aria-hidden>
    <g fill="#ece6e3" stroke="#bfb7b0" strokeWidth=".5">
      <path d="M1 15Q0 9 7 9Q13 4 23 6C31 0 49 1 56 7Q67 5 78 10C90 7 96 11 103 14Q97 17 82 16C66 16 63 22 52 18Q40 15 32 17Q22 21 16 17C10 17 2 21 1 15Z"/>
      <path d="M118 14Q121 10 128 11Q137 6 146 10Q161 8 168 13Q170 17 156 16Q145 18 137 16Q128 17 118 14Z"/>
      <path d="M177 14Q181 10 192 10Q199 6 211 8Q217 3 230 5Q247-2 257 6Q269 5 273 10Q280 11 279 16Q277 22 270 17C263 15 256 22 247 18C232 12 228 23 213 18Q203 16 197 17Q185 17 177 14Z"/>
    </g>
    <g fill="#fff">
      <path d="M1 14Q1 8 8 8Q15 3 23 5C33-1 47 0 57 6Q66 4 78 9Q91 7 103 14Q91 15 85 14Q73 13 62 17Q56 18 50 15Q39 13 31 15Q23 18 17 15Q2 19 1 14Z"/>
      <path d="M118 14Q121 10 128 10Q137 5 146 9Q160 7 168 13Q159 15 152 14Q134 16 118 14Z"/>
      <path d="M177 14Q181 10 192 9Q201 5 211 7Q218 2 230 4Q247-3 257 5Q268 4 273 9Q280 10 279 15Q277 18 270 15Q264 13 254 17Q249 17 243 15C231 11 225 21 213 16Q202 13 197 15Q185 16 177 14Z"/>
    </g>
    <path d="M6 13Q10 10 15 11M55 13Q61 9 68 10M221 12Q225 9 231 10M257 11Q262 9 265 10" stroke="#f4f0ee" strokeWidth="1.8" strokeLinecap="round" fill="none"/>
  </svg>
}

// The grey contact edge follows the same drift as the bright upper surface.
function SnowGround() {
  const shade = useId()
  return <div className="snow-ground">
    <svg viewBox="0 0 320 14" preserveAspectRatio="none">
      <defs>
        <linearGradient id={shade} x2="0" y2="100%">
          <stop offset=".3" stopColor="#fff"/>
          <stop offset=".7" stopColor="#fffefd"/>
          <stop offset="1" stopColor="#f5f2f0"/>
        </linearGradient>
      </defs>
      <path d="M0 5C15 7 22 2 39 3S63 7 82 4S103 0 116 2Q144 8 165 6C184 4 194 7 212 4S241 0 256 3Q273 6 292 4T320 5V14H0Z"
        fill="#f5f1ee" stroke="#dad2cb" strokeWidth=".4"/>
      <path d="M0 6.5C15 9 24 3 39 4.5S62 9 82 6S103 1 116 3.5Q144 10 165 8C184 6 193 8 212 6S241 1.5 256 5Q274 8.5 292 6T320 6.5V14H0Z"
        fill={`url(#${shade})`}/>
      <path d="M29 8Q35 6 42 8M92 7Q100 4 106 6M223 7Q229 5 236 6M285 10Q292 8 300 9"
        fill="none" stroke="#f3efed" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  </div>
}

// The first seven crystals are visible on narrow sheets. Space the larger ones apart.
const crystals = [
  {left:9, size:15}, {left:67, size:22}, {left:39, size:18},
  {left:91, size:12}, {left:23, size:24}, {left:53, size:20},
  {left:79, size:16}, {left:32, size:21}, {left:60, size:14}
]

// Negative delays make the first frame snowy. Keep the same flakes through
// edits and resizes; each strip travels the actual height of its own note.
function flakes() {
  const offset = Math.random()
  return Array.from({length:crystals.length*4},(_,i)=>{
    const crystal=i%4===0 ? crystals[i/4] : null
    const index=crystal ? i/4 : i
    const size=crystal?.size ?? 2+(i%3)
    const left=crystal?.left ?? 3+(i*41%94)
    const seconds=8+((7*i)%17)*.375
    const phase=(index*(crystal ? .382 : .618)+offset)%1
    return <span key={i} className="snow-particle" style={{
      left:left+'%', width:size, marginLeft:-size/2,
      '--drift':(index%2?-1:1)*(7+i%9)+'px',
      '--time':seconds+'s','--start':(-seconds*phase)+'s','--rest':(phase*84+6)+'%'
    }}>
      {crystal?<Snowflake size={size} weight={size>=22?'regular':'bold'}/>:<i/>}
    </span>
  })
}

// CSS handles flight. Sample just the visible flakes on snowy sheets with stickers.
// Read bounds together before writing to the DOM so dragging doesn't force reflow.
function watchLandings(fall, surfaces) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const drops = Array.from(fall.children, el => ({el}))
  let frame, previous = 0
  function tick(now) {
    frame = requestAnimationFrame(tick)
    if (now - previous < 70 || !surfaces.size) return
    const elapsed = Math.min(100, now - previous)
    previous = now
    const origin = fall.getBoundingClientRect().top
    const targets = Array.from(surfaces, ([el, layer]) => {
      const {left, top, width} = el.getBoundingClientRect()
      return {layer, x:left + width/2, y:top - origin + width/2, scale:width/112, hits:0}
    })
    for (const drop of drops) {
      const rect = drop.el.getBoundingClientRect()
      if (!rect.width) continue
      const x = rect.left + rect.width/2, y = rect.top - origin + rect.width*.85
      const last = drop.y
      drop.y = y
      if (last == null || y < last) drop.landed = false
      if (drop.landed || last == null || y <= last) continue
      let first, highest = Infinity
      for (const target of targets) {
        const col = radius + Math.round((x - target.x) / target.scale)
        const surface = target.layer.top[col]
        if (!Number.isFinite(surface)) continue
        const edge = target.y + (surface - target.layer.depth*3) * target.scale
        if (last <= edge && edge <= y && edge < highest) {
          first = target
          highest = edge
        }
      }
      if (first) {
        first.hits += rect.width >= 10 ? .09 : .04
        drop.landed = true
      }
    }
    for (const drop of drops) drop.el.toggleAttribute('data-landed', !!drop.landed)
    for (const {layer, hits} of targets) {
      if (layer.depth >= 1) continue
      // Fine powder keeps sparse areas growing between individual hits.
      layer.target = Math.min(1, layer.target + elapsed/33000 + hits)
      layer.depth = Math.min(layer.target, layer.depth + elapsed/10000)
      const step = Math.floor(layer.depth*60)
      if (step !== layer.step) {
        layer.step = step
        layer.paint(step/60)
      }
    }
  }
  function update() {
    cancelAnimationFrame(frame)
    for (const drop of drops) {
      drop.y = null
      drop.el.removeAttribute('data-landed')
    }
    for (const layer of surfaces.values()) layer.paint(reduced.matches ? 1 : layer.depth)
    if (!reduced.matches) frame = requestAnimationFrame(tick)
  }
  update()
  reduced.addEventListener('change', update)
  return () => {
    cancelAnimationFrame(frame)
    reduced.removeEventListener('change', update)
    for (const drop of drops) drop.el.removeAttribute('data-landed')
  }
}

export default memo(function Snow({surfaces, hasStickers}) {
  const [particles]=useState(flakes)
  const fall=useRef(null)
  useEffect(()=>{
    if(hasStickers) return watchLandings(fall.current, surfaces)
  },[hasStickers, surfaces])
  return <div className="note-snow" aria-hidden="true">
    <div className="snow-fall" ref={fall}>{particles}</div>
    <SnowGround/>
    <SnowCap/>
  </div>
})
