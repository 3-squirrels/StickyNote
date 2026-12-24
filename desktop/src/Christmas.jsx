import React from 'react'

const red='#ed4544', darkRed='#b72a38', cream='#fffaf0', gold='#ffc44b'
const fir='#26815c', pine='#16533f', ink='#5b3029'

// Paint the white cut line behind all the overlapping pieces in one pass.
function Cut({paths}) {
  return <g stroke="white" strokeWidth="10" fill="white">
    {paths.map((d,i)=><path d={d} key={i}/>)}
  </g>
}

function Star({x,y,size=1}) {
  return <path transform={`translate(${x} ${y}) scale(${size})`} fill={gold} stroke="#80441d" strokeWidth="2.1"
    d="M-3-10Q0-17 3-10L5-5L11-4Q17-3 12 2L8 5L9 11Q10 16 4 13L0 10L-5 13Q-10 16-9 10L-8 5L-12 1Q-17-4-10-4L-5-5Z"/>
}

export function ChristmasHat() {
  const hat='M15 75C17 48 38 13 61 13Q82 11 94 47L84 57L67 43L75 60Z'
  const trim='M11 75Q6 65 17 62Q19 55 29 56Q33 49 41 50Q48 42 56 46Q62 40 70 45Q79 42 81 52Q90 58 84 66Q86 75 76 76Q72 83 64 81Q60 88 49 86Q43 93 34 91C26 102 9 96 12 85Q5 81 11 75Z'
  const pom='M85 46C91 38 98 43 99 48Q109 52 103 60Q104 69 94 69Q88 76 81 68Q72 66 76 56Q75 48 85 46Z'
  return <g stroke={ink} strokeWidth="2.5">
    <Cut paths={[hat,trim,pom]}/>
    <path d={hat} fill={red}/>
    <path fill={darkRed} stroke="none" d="M23 60Q53 49 63 29Q76 41 81 40L92 46L84 55L65 40L72 60L20 69Z"/>
    <path fill="none" d="M69 46L62 35M88 42Q83 32 77 32"/>
    <path fill="none" stroke="#ff9481" strokeWidth="4" d="M35 37Q39 29 49 24M54 21l2-1"/>
    <path fill={cream} d={trim}/>
    <path fill="#f1dbc7" stroke="none" d="M14 84Q23 92 32 83Q36 88 45 81Q52 84 59 76Q69 79 73 71Q81 71 81 61Q87 67 81 69Q82 75 75 75Q71 81 63 79Q55 87 48 84Q43 92 33 89Q18 103 14 84Z"/>
    <path fill={cream} d={pom}/>
    <path fill="#f1dbc7" stroke="none" d="M77 57Q85 69 99 59Q101 68 94 67Q89 74 82 67Q75 66 77 57Z"/>
    <Star x={27} y={74} size={.62}/>
  </g>
}

export function Scarf() {
  // The die-cut follows the front of the scarf, leaving the neck completely open.
  const band='M10 23C26 48 82 48 99 21Q104 16 104 26L103 40C99 65 25 75 9 43Q5 34 7 24Q8 20 10 23Z'
  const left='M53 54Q49 67 29 78L42 93Q65 84 71 56Z'
  const tail='M57 55Q55 83 79 100L96 86Q78 72 79 50Z'
  return <g stroke={ink} strokeWidth="2.3">
    <Cut paths={[band,left,tail]}/>
    <path d={left} fill={darkRed}/>
    <path d="M35 76L41 72L52 85L46 89Z" fill={cream} stroke="none"/>
    <path fill={red} d={tail}/>
    <path fill={cream} stroke="none" d="M61 74L80 66L82 72L64 80ZM69 88L86 78L91 83L74 94Z"/>
    <path fill="none" d="M30 79L25 82M34 84L30 88M39 89L36 94M43 93L42 98M79 100L81 105M84 96L87 101M89 92L93 97M94 88L99 91"/>
    <path d={band} fill={red}/>
    <path stroke="none" fill={darkRed} d="M9 37C24 65 91 58 102 32L102 40C97 65 24 71 10 42Z"/>
    <path fill="none" stroke={cream} strokeWidth="6" d="M25 39Q22 45 24 51M88 36Q90 42 88 50"/>
    <path fill="none" stroke="#ff9885" strokeWidth="2.5" d="M34 42Q50 46 66 43"/>
    <path stroke="none" fill={cream} d="M39 46l4 4-4 4-4-4ZM72 45l4 4-4 4-4-4Z"/>
    <path fill="none" stroke={gold} strokeWidth="2.6" d="M50 48L60 55M50 55L60 48M55 46V57"/>
  </g>
}

export function Apple() {
  const body='M55 34C29 20 8 39 13 65C16 86 31 106 49 99Q56 96 63 99C81 106 96 84 100 63C104 37 77 20 55 34Z'
  const leaf='M55 30Q60 6 88 12Q85 33 55 30Z'
  const stem='M53 39Q50 22 39 15L46 9Q60 20 59 39Z'
  return <g stroke={ink} strokeWidth="2.6">
    <Cut paths={[body,leaf,stem]}/>
    <path d={body} fill={red}/>
    <path fill={darkRed} stroke="none" d="M20 81Q34 96 52 89C76 96 100 59 89 39C113 59 88 108 64 98Q55 94 47 98Q30 102 20 81Z"/>
    <path fill="#f5886a" stroke="none" d="M26 44Q36 33 48 40Q34 48 25 63Q21 52 26 44Z"/>
    <path d={stem} fill="#986132"/>
    <path d={leaf} fill="#65ad60"/>
    <path d="M57 30L74 20M46 38Q54 42 65 38" fill="none"/>
    <g fill={ink} stroke="none">
      {[43,70].map(x=><ellipse key={x} cx={x} cy="63" rx="3" ry="4.6"/>)}
      {[34,79].map(x=><ellipse key={x} cx={x} cy="71" rx="6.4" ry="3.6" fill="#ffa38e"/>)}
    </g>
    <path d="M51 70Q56 78 62 70" fill="none"/>
    <path fill="none" stroke={cream} strokeWidth="4.5" d="M26 54L26 53M29 47Q31 44 35 43"/>
    <path fill={gold} stroke="none" d="M84 43Q84 50 90 50Q84 51 84 58Q82 51 77 50Q82 50 84 43Z"/>
  </g>
}

export function Present() {
  const box='M20 47L94 44L95 90Q95 96 89 97L26 100Q20 100 20 94Z'
  const lid='M15 38L94 34Q100 33 101 40L101 52Q101 57 96 57L16 62Q10 62 10 56L10 44Q10 38 15 38Z'
  const bow='M54 34C25 51 13 22 28 15Q42 9 54 31Q62 9 76 11C93 16 84 46 54 34Z'
  return <g stroke={ink} strokeWidth="2.6">
    <Cut paths={[box,lid,bow]}/>
    <path d={box} fill={fir}/>
    <path d="M21 60L93 54L94 64L21 69Z" fill={pine} stroke="none"/>
    <path fill={red} d="M46 56L65 55L66 98L47 99Z"/>
    <path d="M48 60L63 58L63 65L48 67Z" fill={darkRed} stroke="none"/>
    <g stroke="none" fill={gold}>
      {[32,80].map(x=><path key={x} transform={`translate(${x} ${x===32?80:76})`} d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9Z"/>)}
      <circle cx="39" cy="90" r="2.2"/><circle cx="73" cy="88" r="2"/><circle cx="87" cy="85" r="2.3"/>
    </g>
    <path fill={red} d={bow}/>
    <path fill={darkRed} strokeWidth="1.7" d="M52 34Q29 20 31 28Q34 37 52 34ZM57 33Q74 16 76 25Q74 33 57 33Z"/>
    <path fill="#4eac77" d={lid}/>
    <path stroke="#94d592" strokeWidth="3.5" d="M18 45L37 44M73 42L93 41"/>
    <path fill={red} d="M43 37L65 36L67 58L45 60Z"/>
    <path fill="#ff7063" d="M46 36Q43 24 54 24Q65 23 64 35Z"/>
    <path stroke="#ff9a79" d="M50 43L51 55M33 19L36 19M71 17L74 16"/>
  </g>
}

export function ChristmasTree() {
  const firTree='M56 16Q65 34 81 44Q84 49 75 51Q82 61 93 67Q96 72 85 74Q90 82 100 88Q105 97 64 96L64 103H48V96Q7 97 12 88Q23 80 27 74Q16 73 19 67Q30 60 37 51Q27 50 31 44Q46 34 56 16Z'
  return <g stroke={ink} strokeWidth="2.6">
    <Cut paths={[firTree,'M56 9L61 15L68 18L65 25L65 31L56 29L48 32L47 24L42 18L51 15Z']}/>
    <path fill={pine} d={firTree}/>
    <path fill="#bb7644" d="M48 95H64V103H48Z"/>
    <path fill={fir} d="M27 73Q16 73 19 67Q34 58 46 37H66Q81 60 93 67Q95 72 85 74Q58 82 27 73Z"/>
    <path fill="#45a16b" d="M56 16Q65 34 81 44Q84 49 75 51Q56 57 37 51Q27 50 31 44Q46 34 56 16Z"/>
    <path fill="none" stroke="#ffe4a0" strokeWidth="2.9" d="M31 59Q56 74 78 53M32 79Q56 91 82 78"/>
    <path fill={cream} strokeWidth="1.8" d="M14 87Q21 81 27 74Q36 76 40 80Q34 86 28 84Q22 90 14 87ZM62 51Q64 44 72 43Q77 38 81 45Q81 51 62 51Z"/>
    {[[47,44,red],[67,64,red],[38,65,gold],[50,83,red],[79,84,gold]].map(([x,y,color])=>
      <g key={x}><circle cx={x} cy={y} r="5.6" fill={color} strokeWidth="1.9"/>
        <circle cx={x-1.5} cy={y-2} r="1.5" fill="white" stroke="none"/></g>)}
    <Star x={56} y={19}/>
    <path d="M49 18L54 17L56 12" fill="none" stroke="#fff6bc" strokeWidth="2.5"/>
  </g>
}
