import React, {memo, useState} from 'react'
import {Snowflake} from '@phosphor-icons/react'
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

// Spread the larger crystals apart even on small sheets showing only the first six.
const crystals = [
  {left:9, size:15}, {left:69, size:27}, {left:39, size:19},
  {left:89, size:13}, {left:23, size:30}, {left:55, size:22},
  {left:79, size:18}, {left:32, size:25}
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
    const seconds=5+((13*i)%17)*.35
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

export default memo(function Snow() {
  const [particles]=useState(flakes)
  return <div className="note-snow" aria-hidden="true">
    <div className="snow-fall">{particles}</div>
    <SnowCap/>
  </div>
})
