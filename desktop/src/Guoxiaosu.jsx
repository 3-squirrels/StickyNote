import React, { useId } from 'react'
import sheet from './guoxiaosu.png'
import './guoxiaosu.css'

export function GuoSticker({ frame, ...props }) {
  const x = (frame % 3) * 512
  const y = Math.floor(frame / 3) * 512
  return <svg viewBox={`${x} ${y} 512 512`} width="112" height="112" overflow="hidden" aria-hidden="true" {...props}>
    <image href={sheet} width="1536" height="1024"/>
  </svg>
}

// Each piece lands on the previous layer. Keep the plate rim in front.
const slices = [
  { x: 87,  y: 102, tilt: -6, drift: -46, spin: -65 },
  { x: 156, y: 101, tilt: 9,  drift: 49,  spin: 55 },
  { x: 122, y: 97,  tilt: -3, drift: 23,  spin: 80 },
  { x: 92,  y: 86,  tilt: -17,drift: -61, spin: 47 },
  { x: 154, y: 84,  tilt: 14, drift: 54,  spin: -70 }
]

function Slice({ glaze, flipped }) {
  const edge = 'M-38 1Q-41-6-34-9Q-32-15-23-14Q-19-19-10-16Q-5-20 4-16Q14-18 18-14Q28-16 31-10Q39-10 38-3Q44 4 36 8Q35 15 25 14Q22 18 13 16Q7 20-3 16Q-9 20-17 15Q-27 18-30 12Q-39 13-37 7Q-42 5-38 1Z'
  return <g transform={flipped ? 'scale(-1 1)' : undefined} strokeLinejoin="round" strokeLinecap="round">
    <path d={edge} transform="translate(0 3)" fill="#bf4c0f" stroke="#8d350c" strokeWidth="2"/>
    <path d={edge} fill={`url(#${glaze})`} stroke="#a73b04" strokeWidth="1.8"/>
    <path d="M-32-4Q-25-13-19-9Q-10-16 1-11Q10-12 18-8Q28-11 33-3L27 0Q13-6 10 0Q-2-5-8 1Q-15-4-26 3Z" fill="#ffe67c"/>
    <path d="M-34 7Q-28 1-21 7T-6 9Q-2 6 1 10M10 12Q14 8 19 11T32 6" fill="none" stroke="#ef6a0f" strokeWidth="3"/>
    <path d="M-27-7l4-2M-13-10l6-1M22 3l6-2M-15 7h2" stroke="#fffbe1" strokeWidth="3"/>
    <path d="M-18-13Q0-10 12 3" fill="none" stroke="#b9420e" strokeWidth="5"/>
    <path d="M-18-14Q0-11 12 2" fill="none" stroke="#ff7241" strokeWidth="3"/>
    <path d="M-5 1Q6-11 19-11" fill="none" stroke="#66901e" strokeWidth="4"/>
    <path d="M-4 0Q6-12 19-12" fill="none" stroke="#bfdb47" strokeWidth="1.5"/>
  </g>
}

export function GuoRain() {
  const glaze = useId()
  const porcelain = useId()
  return <svg className="guo-stage" viewBox="0 0 248 150" aria-hidden="true">
    <defs>
      <radialGradient id={glaze} cy=".35" r=".68">
        <stop stopColor="#ffdc5b"/><stop offset=".7" stopColor="#ff9a12"/><stop offset="1" stopColor="#eb5d0b"/>
      </radialGradient>
      <linearGradient id={porcelain} x2="0" y2="1">
        <stop stopColor="#ffe8ae"/><stop offset=".6" stopColor="#fffdf1"/><stop offset="1" stopColor="#ffd395"/>
      </linearGradient>
    </defs>
    <ellipse cx="124" cy="138" rx="67" ry="6" fill="#94350b" opacity=".12"/>
    <path d="M30 110Q36 125 64 132L76 139Q124 148 172 139L184 132Q212 125 218 110" fill={`url(#${porcelain})`} stroke="#9a4b1e" strokeWidth="2"/>
    <ellipse cx="124" cy="110" rx="94" ry="19" fill="#fffcf2" stroke="#a1491c" strokeWidth="2.5"/>
    <ellipse cx="124" cy="110" rx="84" ry="14" stroke="#ef7f40" strokeWidth="2" fill="#ffe1a4"/>
    {slices.map(({ x, y, tilt, drift, spin }, i) =>
      <g key={i} transform={`translate(${x} ${y})`}>
        <g className="guo-fall" style={{'--delay':i * 245 + 'ms','--drift':drift + 'px','--spin':spin + 'deg'}}>
          <g transform={`rotate(${tilt})`}><Slice glaze={glaze} flipped={i % 2}/></g>
        </g>
      </g>
    )}
    <g transform="translate(124 58)">
      <g className="guo-fall guo-hero">
        <GuoSticker frame={0} x="-58" y="-58" width="116" height="116"/>
      </g>
    </g>
    <path d="M40 117Q124 143 208 117Q191 132 124 134Q57 132 40 117" fill="#fff8de"/>
    <path d="M46 124Q124 150 202 124" fill="none" stroke="#cd5228" strokeWidth="2" strokeLinecap="round"/>
    <g className="guo-sparks" fill="#ffbc2d" stroke="#ee8715" strokeWidth="1.4" strokeLinejoin="round">
      <path d="M36 52Q38 65 47 66Q38 68 36 79Q34 68 25 66Q34 64 36 52Z"/>
      <path d="M207 34Q209 47 219 49Q209 51 207 63Q205 51 195 49Q205 47 207 34Z"/>
      <path d="M188 24l3 6 6 2-6 2-3 6-2-6-6-2 6-2Z" fill="#ffe79a"/>
    </g>
  </svg>
}
