import React from 'react'
import './santa.css'

const cocoa = '#592f27'
const snow = '#fffaf0'
const shadow = '#f2dac3'
const red = '#e74443'
const berry = '#ae2935'
const beard = 'M20 42Q50 26 81 42L84 54C94 56 95 69 88 74C91 83 84 90 76 90C74 97 66 100 60 98C55 106 41 105 37 98C29 100 21 94 21 88C11 87 7 78 12 72C4 66 8 54 16 53Z'
const cap = 'M20 44C23 24 39 9 60 8C80 6 91 17 96 38L84 41L74 29L78 41Z'
const brim = 'M14 43Q11 34 21 32Q24 26 32 27Q38 23 46 25Q54 22 61 26Q71 24 76 31C91 32 89 51 79 50Q70 51 66 46Q59 47 52 44Q44 47 37 45Q31 49 25 48C21 53 13 50 14 43Z'
const pom = 'M88 34C89 28 99 28 100 34C108 35 107 46 102 47C101 54 91 55 88 50C80 50 79 37 88 34Z'

// The same portrait is used at sticker, character picker and reminder sizes.
function Portrait({cut = false}) {
  return <g stroke={cocoa} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" fill={snow}>
    {cut && <g fill="white" stroke="white" strokeWidth="10">
      <path d={beard}/><path d={cap}/><path d={brim}/><path d={pom}/>
    </g>}
    <path d={beard}/>
    <path fill={shadow} stroke="none" d="M10 66Q14 73 21 72Q16 83 29 83Q28 91 40 91C46 102 61 95 60 90Q72 91 74 82Q86 83 85 70Q90 67 91 63Q92 71 86 73Q90 88 75 89Q71 99 59 97C54 104 43 104 37 96Q24 98 22 86Q9 85 14 72Z"/>
    <path d="M20 41C17 58 21 74 50 74C78 74 84 60 79 41Z" fill="#ffce9f" stroke="#b97557" strokeWidth="1.5"/>
    <path d="M21 47Q50 55 79 47L77 40H22Z" stroke="none" fill="#f2a87c"/>
    <g stroke="none">
      <ellipse fill="#f78e73" cx="29" cy="63" rx="7.5" ry="5"/>
      <ellipse fill="#f78e73" cx="71" cy="63" rx="7.5" ry="5"/>
      <g className="santa-eyes">
        {[36,64].map(x => <g key={x}>
          <ellipse cx={x} cy="57" rx="3.7" ry="4.8" fill="#442622"/>
          <circle cx={x-1} cy="55.4" r="1.35" fill="white"/>
        </g>)}
      </g>
    </g>
    <path d="M30 51Q34 47 39 49M61 49Q66 47 70 51" stroke={snow} strokeWidth="3.6" fill="none"/>
    <path d="M40 72C41 88 59 88 60 72Z" fill={cocoa} stroke="none"/>
    <path d="M44 79Q50 75 56 79Q50 86 44 79" fill="#ff897e" stroke="none"/>
    <path d="M50 64C37 58 34 74 22 66C23 79 41 81 50 73C59 81 77 79 78 66C66 74 63 58 50 64Z" stroke="#985744" strokeWidth="1.7"/>
    <path d="M28 72Q40 77 49 68Q43 80 28 72M72 72Q60 77 51 68Q57 80 72 72" fill={shadow} stroke="none"/>
    <ellipse cx="50" cy="63" rx="8.6" ry="6.6" fill="#fa745b" stroke="#9c4134" strokeWidth="1.85"/>
    <path d="M45.5 61Q47 59 50 59" stroke="#ffdcc0" fill="none"/>
    <path d={cap} fill={red}/>
    <path d="M24 34C42 21 68 36 73 15Q74 25 85 29L91 23L95 36L85 40L74 29L77 38L23 40Z" fill={berry} stroke="none"/>
    <path d="M38 20Q44 15 54 14M60 13.5H61" stroke="#ff9380" strokeWidth="3.4" fill="none"/>
    <path d="M81 35Q75 30 74 24" fill="none"/>
    <path d={brim}/>
    <path d="M15 42Q18 47 25 43Q30 44 37 40Q43 42 52 39Q60 42 66 41Q76 48 84 41Q85 50 76 49Q70 49 66 45Q59 46 52 43Q44 46 37 44Q31 48 25 47Q17 53 15 42Z" fill={shadow} stroke="none"/>
    <g className="santa-pom">
      <path d={pom}/>
      <path d="M84 43Q89 49 93 46Q102 48 104 40Q105 44 101 46Q99 53 92 51L89 48Q84 49 84 43" fill={shadow} stroke="none"/>
    </g>
  </g>
}

export function SantaSticker() {
  return <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true">
    <Portrait cut/>
  </svg>
}

function Glint({ x, y, size }) {
  return <g transform={`translate(${x} ${y}) scale(${size / 20})`}>
    <path className="santa-glint" d="M0-10Q2-2 9 0Q2 2 0 10Q-2 2-9 0Q-2-2 0-10Z"
      fill="#ffcb52" stroke="#ed9629" strokeWidth="1.4"/>
  </g>
}

export function SantaScene() {
  return <svg className="santa-scene" viewBox="0 0 220 138" aria-hidden="true"
    fill={red} stroke={cocoa} strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
    <g className="santa-figure">
      <path d="M46 164C47 120 60 109 99 107Q128 105 144 122Q155 122 163 102L185 109Q179 149 152 156V171Z"/>
      <path d="M90 173V120H109V173" fill={snow}/>
      <g className="santa-wave">
        <path d="M163 101Q148 82 158 79Q162 78 165 84C165 63 176 56 187 62C200 68 193 91 181 107Z"/>
        <path d="M191 71Q192 91 170 96L180 105Q192 87 191 71" fill={berry} stroke="none"/>
        <path d="M172 74Q173 68 178 67" stroke="#ff9688" strokeWidth="4" fill="none"/>
        <path d="M154 102C152 95 159 91 165 94L184 101C192 104 187 117 180 114L158 107Z" fill={snow}/>
      </g>
      <g transform="translate(44 13) scale(1.13)"><Portrait/></g>
    </g>
    <Glint x={28} y={77} size={23}/>
    <Glint x={44} y={53} size={12}/>
    <Glint x={172} y={30} size={18}/>
  </svg>
}

// This mitten overlaps the card, while Santa's coat and waving arm sit behind it.
export function SantaFeet() {
  return <svg className="santa-grip" viewBox="0 0 220 38" aria-hidden="true"
    fill={red} stroke={cocoa} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    <g className="santa-mitten">
      <rect x="43" y="2" width="30" height="16" rx="8" fill={snow}/>
      <path d="M43 17Q43 8 57 8C68 8 72 14 72 20C72 35 48 33 45 24Z"/>
      <path d="M61 14Q78 9 76 21Q75 26 68 25"/>
      <path d="M49 17Q50 13 55 13" fill="none" stroke="#ff9b8c" strokeWidth="3.5"/>
    </g>
  </svg>
}
