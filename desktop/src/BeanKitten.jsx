import React from 'react'

const ink = '#271e1a'
const cream = '#f6ebdf'
const cocoa = '#ad9072'

function Heart() {
  return <path className="bean-heart" fill="#fc8276" stroke="#c75650" strokeWidth="1"
    d="M56 28C51 24 41 13 44 6C47 0 53 4 56 10C60 5 63 3 66 7C70 13 62 22 56 28Z" />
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
  return <g stroke={ink} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path fill={cream} d="M23 51C25 39 32 16 38 16C42 15 48 39 50 47L62 47C64 36 70 16 74 16C79 15 88 40 90 52C102 56 109 62 108 76C107 92 85 105 56 104C29 105 4 94 4 75C3 64 10 55 23 51Z" />
    <g stroke="none">
      <path fill={cocoa} d="M24 51C27 38 33 17 38 17C41 17 47 39 49 47Q35 47 24 51M63 47C66 35 71 17 74 17C78 17 87 43 89 52Q79 47 63 47" />
      <path fill="#b1967e" d="M36 66Q55 51 76 65L76 82Q65 83 60 86Q53 89 44 83L36 82Z" />
      <path fill="#efae97" opacity=".66" d="M5 70C12 67 20 71 20 80Q18 89 10 86Q4 80 5 70M107 70C99 66 92 71 92 79Q93 88 102 86Q108 80 107 70" />
    </g>
    <g className="doodle-cat-eyes"><Eye x={36} y={71}/><Eye x={76} y={71}/></g>
    <path d="M5 56L1 49M13 50L10 41M101 51L103 43M107 56L111 49" fill="none" />
  </g>
}

export function BeanAvatar() {
  return <svg viewBox="0 0 112 112" aria-hidden="true" className="doodle-sticker">
    <Face/><Heart/>
  </svg>
}

export function BeanKitten() {
  return <svg className="doodle-kitten" viewBox="0 0 200 138" aria-hidden="true" stroke={ink}
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <g className="bean-hop">
      <path className="bean-tail" fill={cocoa}
        d="M67 129C45 131 31 121 21 106C13 92 2 101 8 114C17 134 44 146 72 145Z" />
      <path fill={cream} d="M63 160C50 139 42 102 66 87C94 67 144 77 157 103Q173 133 146 163Z" />
      <g transform="translate(34 7) scale(1.1)">
        <g transform="rotate(10 56 75)"><Face/></g>
        <Heart/>
      </g>
      <g className="bean-wave">
        <path fill={cocoa} d="M152 110Q144 105 144 85C133 84 126 78 130 69C133 61 143 60 151 67C160 75 164 103 158 109Q156 112 152 110Z" />
        <path d="M134 80Q132 76 136 73M140 83Q138 79 141 77" fill="none" strokeWidth="1.6"/>
      </g>
    </g>
  </svg>
}

export function BeanPaw() {
  return <svg className="doodle-paws" viewBox="0 0 200 38" aria-hidden="true" stroke={ink}
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path fill={cocoa} d="M58 17C58 9 65 4 73 6C82 6 89 12 87 22C86 30 75 32 66 29Q56 26 58 17Z" />
    <path d="M65 28Q63 23 66 20M73 30Q70 24 74 22" fill="none" strokeWidth="1.6" />
  </svg>
}
