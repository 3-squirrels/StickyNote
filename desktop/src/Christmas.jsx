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
  const back='M12 32C15 13 79 7 96 23C105 34 96 55 87 61C62 73 22 67 13 50Q8 44 12 32Z'
  const left='M46 47Q53 69 26 93L9 77Q34 67 27 48Z'
  const tail='M56 32C76 43 55 69 87 82L71 100C43 90 43 62 42 45Z'
  return <g stroke={ink} strokeWidth="2.5">
    <Cut paths={[back,left,tail]}/>
    <path d={left} fill={darkRed}/>
    <path d="M18 72L34 82L38 75L25 66Z" fill={cream} stroke="none"/>
    <path d={back} fill={red}/>
    <path fill="#8f2931" d="M15 34C16 18 68 11 91 24C84 36 37 49 15 34Z"/>
    <path stroke="none" fill={darkRed} d="M13 40C20 52 72 59 97 31L89 57C76 70 23 67 15 49Z"/>
    <path fill={red} d={tail}/>
    <path fill={cream} stroke="none" d="M51 75L65 65L69 72L54 82ZM59 88L73 76L78 79L64 93Z"/>
    <path fill="none" d="M12 80L8 84M16 84L12 89M21 88L17 93M26 92L23 98M70 99L68 104M75 96L75 102M80 91L83 98M85 86L90 91"/>
    <path d="M12 31C27 43 65 39 96 23Q105 35 94 47C72 64 27 67 14 52Q8 45 12 31Z" fill={red}/>
    <path fill="none" stroke={cream} strokeWidth="6" d="M24 39Q21 47 24 57M82 32Q86 37 84 51"/>
    <path fill="none" stroke="#ff9885" strokeWidth="2.8" d="M34 42Q55 44 72 37"/>
    <path stroke="none" fill={cream} d="M38 47l4 4-4 4-4-4ZM66 43l4 4-4 4-4-4Z"/>
    <path fill="none" stroke={gold} strokeWidth="2.6" d="M47 46L56 54M47 54L56 46M51 44L52 56"/>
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
