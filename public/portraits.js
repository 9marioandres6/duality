// Small vector helmets are drawn inline so saved games need no avatar requests.
import {personalities} from './bots.js?v=50'

const ink='#15132b'
const faces={
  Violet:{trim:'#efd4ff',cap:'M10 25 7 6 23 16 32 4 41 16 57 6 54 25',visor:'M10 30 31 37 54 30 50 46 32 54 14 46Z',
    mark:'M32 11 39 20 32 29 25 20Z',eyes:'M18 37 28 40 27 45 20 43ZM46 37 36 40 37 45 44 43Z'},
  Coral:{trim:'#ffe4c0',cap:'M7 30 3 5 25 14 39 14 61 5 57 30',visor:'M8 26 32 36 56 26 51 43 32 54 13 43Z',
    mark:'M11 15 22 21 13 24ZM53 15 42 21 51 24ZM26 17 32 20 38 17 32 30Z',eyes:'M14 33 28 39 26 44 18 41ZM50 33 36 39 38 44 46 41Z'},
  Mint:{trim:'#d6fff4',cap:'M4 43 2 24 13 24 32 4 51 24 62 24 60 43 32 55Z',visor:'M12 31Q32 24 52 31L50 46Q32 57 14 46Z',
    mark:'M28 13H36V18H41V24H36V29H28V24H23V18H28Z',eyes:'M17 42Q22 30 28 42L26 44Q22 39 19 44ZM36 42Q42 30 47 42L45 44Q42 39 38 44Z'},
  Gold:{trim:'#fff5bd',cap:'M10 22 5 4 23 12 32 1 41 12 59 4 54 22',visor:'M9 29H55L51 44Q32 57 13 44Z',
    mark:'M32 7 39 15 32 24 25 15Z',eyes:'M16 39 23 32 30 39 23 46ZM42 29 45 36 52 39 45 42 42 49 39 42 32 39 39 36Z'},
  Blue:{trim:'#bce9ff',cap:'M4 24 18 19H46L60 24V43L46 49H18L4 43Z',visor:'M9 28Q32 21 55 28V43L45 48H19L9 43Z',
    mark:'M35 10A8 8 0 1 0 42 19Q30 22 35 10Z',eyes:'M14 34H50V39H14ZM28 31H36V42H28Z'},
  Pink:{trim:'#ffeafa',cap:'M8 28Q-2 19 7 10T25 16L32 22 43 14Q54 4 60 15T53 31',visor:'M11 31Q20 21 32 29Q44 21 53 31Q58 43 32 54Q6 43 11 31Z',
    mark:'M32 24Q16 14 26 10Q30 9 32 13Q34 9 38 10Q48 14 32 24Z',eyes:'M16 32 22 36 28 32 29 36 25 39 29 43 26 46 22 42 18 46 15 43 19 39 15 36ZM35 35Q44 29 49 39L46 42Q44 37 36 40Z'},
  Lime:{trim:'#efffc1',cap:'M25 21Q6 22 7 5Q26 3 32 17Q37 1 55 4Q54 21 39 23Z',visor:'M7 36A13 13 0 0 1 32 31A13 13 0 1 1 32 41A13 13 0 0 1 7 36Z',
    mark:'M31 23Q21 10 13 10Q22 6 31 23M33 23Q43 10 51 10Q40 6 33 23',eyes:'M14 36A6 6 0 1 0 26 36A6 6 0 1 0 14 36M38 36A6 6 0 1 0 50 36A6 6 0 1 0 38 36'}
}

export function avatar(color,fill) {
  const {name,role}=personalities[color]
  const {cap,visor,mark,eyes,trim}=faces[color]
  return `<svg class="bot-face" viewBox="0 0 64 64" role="img" aria-label="${name}, ${role}">
    <title>${name} · ${role}</title>
    <g stroke="${ink}" stroke-linejoin="round" stroke-width="3" fill="${fill}">
      <path d="${cap}"/>
      <path d="M7 32Q8 12 32 11Q56 12 57 32L54 47Q48 59 32 60Q16 59 10 47Z"/>
    </g>
    <path fill="#fff" opacity=".32" d="M11 28Q18 7 44 16Q21 16 11 28"/>
    <path fill="${ink}" opacity=".24" d="M12 46Q32 61 52 46Q48 57 32 58Q16 57 12 46"/>
    <path fill="${ink}" d="${visor}"/>
    <path fill="${trim}" d="${mark} ${eyes}"/>
  </svg>`
}
