import React, { useId } from 'react'

const ink = '#2d211d'
const cream = '#fbefe0'
const cocoa = 'var(--bean-fur)'

// Keep the hatching in the drawing's coordinates so it moves with each paw.
// The settings icon and the preview can both be on screen at the same time.
function Pencil({ children, cut = false }) {
  const id = useId()
  return <>
    <defs>
      <pattern id={id + 'fur'} width="19" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(-57)">
        <rect width="19" height="11" fill="#ad8969" stroke="none"/>
        <g fill="none" strokeLinecap="round">
          <path d="M-1 1L13 .5M4 3.7L19 3M1 6L9 5.3M13 5.6L20 5.3M-2 9.3L14 8.7"
            stroke="#73472f" strokeWidth=".8" opacity=".42"/>
          <path d="M3 2.5L15 1.9M0 4L8 4.6M8 7.6L20 6.6M3 10L16 9.7"
            stroke="#ffe7b9" strokeWidth="1.1" opacity=".46"/>
        </g>
      </pattern>
      <filter id={id + 'pencil'} colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency=".48 .62" numOctaves="3" seed="8" result="grain"/>
        <feDisplacementMap in="SourceGraphic" in2="grain" xChannelSelector="R" yChannelSelector="G"
          scale="2.25" result="sketch"/>
        <feColorMatrix in="grain" values="0 0 0 0 1  0 0 0 0 .96  0 0 0 0 .86  0 0 1.08 0 -.6" result="flecks"/>
        <feComposite in="flecks" in2="sketch" operator="atop" result="art"/>
        {cut && <>
          <feMorphology in="SourceAlpha" operator="dilate" radius="4" result="edge"/>
          <feFlood floodColor="white" result="paper"/>
          <feComposite in="paper" in2="edge" operator="in" result="backing"/>
          <feMerge><feMergeNode in="backing"/><feMergeNode in="art"/></feMerge>
        </>}
      </filter>
    </defs>
    <g filter={`url(#${id}pencil)`} style={{'--bean-fur':`url(#${id}fur)`}}>{children}</g>
  </>
}

function Heart() {
  return <g className="bean-heart" fill="none" strokeLinecap="round">
    <path fill="#fa8174" stroke="#c74e43" strokeWidth="1.1"
      d="M56 28C51 24 41 13 44 6C47 0 53 4 56 10C60 5 63 3 66 7C70 13 62 22 56 28Z" />
    <path d="M45 11L50 4M45 14L52 6M48 17L54 8M49 20L60 8M52 22L65 6M55 24L66 10M58 24L65 15"
      stroke="#dc4d42" opacity=".48" strokeWidth="1.3"/>
    <path d="M46 10Q45 7 48 5M49 17L50 18" stroke="#fff1d7" strokeWidth="1.5"/>
  </g>
}

function Eye({ x, y }) {
  return <g transform={'translate(' + x + ' ' + y + ')'}>
    <path fill="#fffefd" d="M-15 -1C-14 -10 -8 -15 0 -15C9 -15 15 -9 15 -1C15 9 8 15 -1 15C-11 15 -16 9 -15 -1Z" />
    <g fill="#0f0c10" stroke="none">
      <ellipse cx="1.7" cy="-2.4" rx="13.1" ry="13.5" />
      <g fill="white">
        <circle cx="5.5" cy="-9.3" r="3.1" />
        <circle cx="3.7" cy="-5" r="1.1" />
        <circle cx="-5.1" cy="4.5" r="1.9" />
      </g>
    </g>
  </g>
}

function Face() {
  return <g stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path fill={cream} d="M23 51C25 39 32 16 38 16C42 15 48 39 50 47L62 47C64 36 70 16 74 16C79 15 88 40 90 52C102 56 109 62 108 76C107 92 85 105 56 104C29 105 4 94 4 75C3 64 10 55 23 51Z" />
    <g stroke="none">
      <path fill={cocoa} d="M24 51C27 38 33 17 38 17C41 17 47 39 49 47Q35 47 24 51M63 47C66 35 71 17 74 17C78 17 87 43 89 52Q79 47 63 47" />
      <path fill={cocoa} opacity=".91" d="M36 66Q55 51 76 65L76 82Q65 83 60 86Q53 89 44 83L36 82Z" />
      <path fill="#f4b199" opacity=".8" d="M5 70C12 67 20 71 20 80Q18 89 10 86Q4 80 5 70M107 70C99 66 92 71 92 79Q93 88 102 86Q108 80 107 70" />
      <path fill="none" stroke="#da765d" opacity=".58" strokeWidth="1.1"
        d="M6 77L10 71M8 81L14 72M10 84L17 74M14 85L18 79M94 77L99 71M94 82L103 70M97 85L105 74M101 84L105 79"/>
    </g>
    <path fill="none" stroke="#75492d" strokeWidth=".9" opacity=".7"
      d="M25 52L34 24M27 52L31 39M34 49L39 43M65 48L71 26M83 52L80 44M88 51L80 24"/>
    <g className="doodle-cat-eyes"><Eye x={36} y={71}/><Eye x={76} y={71}/></g>
    <path d="M5 56L1 49M13 50L10 41M101 51L103 43M107 56L111 49" fill="none" />
  </g>
}

export function BeanAvatar() {
  return <svg viewBox="0 0 112 112" aria-hidden="true" className="doodle-sticker">
    <Pencil><Face/><Heart/></Pencil>
  </svg>
}

function Wave() {
  return <g className="bean-wave">
    <path fill={cocoa} d="M152 110Q144 105 144 85C133 84 126 78 130 69C133 61 143 60 151 67C160 75 164 103 158 109Q156 112 152 110Z" />
    <path d="M134 80Q132 76 136 73M140 83Q138 79 141 77" fill="none" strokeWidth="1.6"/>
  </g>
}

export function BeanSticker({ waving = false }) {
  if (!waving) return <Pencil cut>
    <g transform="translate(4 5) scale(.93)"><Face/><Heart/></g>
  </Pencil>
  return <Pencil cut>
    <g transform="translate(6 -1) scale(.59)" stroke={ink} strokeWidth="2.6">
      <path fill={cocoa} d="M71 129C45 131 31 118 20 104C10 89 1 100 8 113C20 134 44 146 78 145Z" />
      <path fill={cocoa} d="M93 147C68 139 50 149 56 158Q61 166 84 158L108 155Z" />
      <path fill={cream} d="M57 87C51 117 66 150 95 155C134 165 181 134 155 91Z" />
      <path fill={cocoa} d="M82 149C90 145 118 143 122 150L123 162C121 176 101 175 102 165C99 177 80 175 83 161L86 155Z" />
      <path fill="none" d="M82 140L86 155M98 136Q107 150 102 165M121 137L123 162M90 172L91 166M96 172L97 167M109 172L110 166M116 171L116 166M62 161L64 155" />
      <g transform="translate(34 7) scale(1.1) rotate(13 56 75)"><Face/></g>
      <Wave/>
    </g>
  </Pencil>
}

export function BeanKitten() {
  return <svg className="doodle-kitten" viewBox="0 0 200 138" aria-hidden="true" stroke={ink}
    strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <Pencil><g className="bean-hop">
      <path className="bean-tail" fill={cocoa}
        d="M67 129C45 131 31 121 21 106C13 92 2 101 8 114C17 134 44 146 72 145Z" />
      <path fill={cream} d="M63 160C50 139 42 102 66 87C94 67 144 77 157 103Q173 133 146 163Z" />
      <path fill="none" stroke="#d6b491" opacity=".74" strokeWidth="1.6"
        d="M59 118L64 109M59 123L66 111M60 128L69 112M63 128L72 115M70 122L74 116M137 132L148 114M142 130L151 116M148 127L152 120"/>
      <g transform="translate(34 7) scale(1.1)">
        <g transform="rotate(10 56 75)"><Face/></g>
        <g transform="translate(10 -2)"><Heart/></g>
      </g>
      <Wave/>
    </g></Pencil>
  </svg>
}

export function BeanPaw() {
  return <svg className="doodle-paws" viewBox="0 0 200 38" aria-hidden="true" stroke={ink}
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <Pencil>
      <path fill={cocoa} d="M58 17C58 9 65 4 73 6C82 6 89 12 87 22C86 30 75 32 66 29Q56 26 58 17Z" />
      <path d="M65 28Q63 23 66 20M73 30Q70 24 74 22" fill="none" strokeWidth="1.6" />
    </Pencil>
  </svg>
}
