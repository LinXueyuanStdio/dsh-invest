import type { Topic } from './prediction-topics.ts';

type Illustration = Topic | 'all';
const paper = '#fff4d7';
const ink = '#293961';

function Glint({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return <path transform={`translate(${x} ${y}) scale(${size})`} fill={paper}
    d="M0-7Q1-1 6 0Q1 1 0 7Q-1 1-6 0Q-1-1 0-7" />;
}

function Motif({ topic }: { topic: Illustration }) {
  switch (topic) {
    case 'all':
      return <g transform="rotate(18 57 50)">
        <path d="M21 48l26-10 12-23 10 23 25 10-25 12-10 26-13-26z" fill="#8588ee" />
        <circle cx="57" cy="50" r="32" fill={ink} />
        <circle cx="57" cy="48" r="31" fill="#5964c4" stroke="#b5bdfc" strokeWidth="2" />
        <circle cx="57" cy="48" r="26" fill={paper} />
        <circle cx="57" cy="48" r="23" fill="none" stroke="#8186bd" strokeWidth="2.8" strokeDasharray="1 3" />
        <path fill="#ccd3ec" d="M38 48l15-4 4-16 4 16 15 4-15 4-4 16-4-16z" />
        <g transform="rotate(18 57 48)">
          <path fill="#f05d42" d="M57 21l7 27-7 5-7-5z" />
          <path fill="#ffb04d" d="M57 21v32l-7-5z" />
          <path fill={ink} d="M57 75l7-27-7-4-7 4z" />
          <path fill="#6074c2" d="M57 75V44l-7 4z" />
          <circle cx="57" cy="48" r="3" fill={paper} />
        </g>
        <Glint x={26} y={24} /><Glint x={88} y={69} size={.7} />
      </g>;
    case 'world':
      return <>
        <circle cx="54" cy="49" r="30" fill="#285cbb" />
        <circle cx="51" cy="46" r="28" fill="#448ae5" />
        <g fill="none" stroke="#a7e1f6" opacity=".6" transform="rotate(-19 54 49)">
          <ellipse cx="54" cy="49" rx="15" ry="30" /><ellipse cx="54" cy="49" rx="30" ry="12" />
          <path d="M24 49h60M54 19v60" />
        </g>
        <path fill="#9fe2ab" d="M27 36l7-9 11-6 7 1 5 4-8 5 2 5-6 4-5-4-5 8 6 8-6-1-8-7zM42 50l10 1 6 6 6 1-3 6-6 3-3 9-4-9-6-6zM62 26l9 1 8 9-3 9-7-4-2 6-8 1-2-8 7-5-5-4z" />
        <path d="M29 40C-3 79 56 67 86 33" fill="none" stroke={paper} strokeWidth="2.3" strokeDasharray="4 3" />
        <g transform="rotate(-37 80 36)">
          <path fill="#f27837" d="M69 38l2-6h23l-12 6-5 7-3-8z" />
          <path fill={paper} d="M63 31l9-2 20 1q7 2 0 5H64l-7-7h5z" />
          <path fill="#ffb446" d="M73 32l-8-15h5l14 15zm-1 2-8 11h6l14-11z" />
        </g>
        <Glint x={23} y={21} /><Glint x={84} y={60} size={.7} />
      </>;
    case 'politics':
      return <>
        <circle cx="54" cy="47" r="31" fill="#ffb462" />
        <path d="M12 52h8q1-8 11-7 3-10 10-5l3 12zm51-12h33q1-6-8-5-6-11-15-1-7-3-10 6" fill={paper} />
        <path d="M58 32V9" stroke={ink} strokeWidth="2" />
        <path d="M59 9q6-4 12 0t12-1l-2 11q-5 4-12 0t-10-1z" fill="#ec5943" />
        <path d="M39 49q0-17 16-22v-4h7v4q15 4 16 22" fill="#6779ae" />
        <path d="M42 48q2-16 15-20-7 5-7 20zm13 0 3-19 3 19z" fill="#a8c9e9" />
        <path d="M19 78V55h78v23z" fill="#53639d" />
        <path fill={paper} d="M19 53h78v5H19zm11 1 28-16 28 16zm1 4h54v17H31z" />
        <path fill="#cd7759" d="M38 52l20-11 20 11z" />
        <circle cx="58" cy="48.5" r="2.3" fill={paper} />
        {[25, 37, 46, 55, 64, 73, 85].map(x => <path key={x} d={`M${x} 59h5v14h-5z`} fill={ink} />)}
        <path stroke={paper} strokeWidth="3" d="M25 76h66M19 81h78" />
      </>;
    case 'sports':
      return <>
        <g fill="none" stroke={paper} opacity=".85" strokeWidth="1.6">
          <path d="M2 74l89-37 20 5M13 80l93-36M81 41q28 9 11 32M34 60q21 7 20 26" />
        </g>
        <path d="M15 40l32-9m-39 22 31-8m-18 19 26-9" stroke="#f6ca51" strokeWidth="4" strokeLinecap="round" />
        <g transform="rotate(-20 62 45)">
          <circle cx="62" cy="45" r="28" fill="#d5e2ea" />
          <circle cx="60" cy="42" r="25" fill={paper} />
          <path stroke={ink} strokeWidth="1.5" fill="none" d="M60 46L42 32l16-13 22 10 7 20-20 17-22-4-9-15 7-15m17 14 7 20m-7-20 20-17" />
          <path fill={ink} d="M50 44l9-9 12 5-1 12-14 2zM38 31l8-7 3 8-7 7-6-2zM55 18q8-2 15 1l-6 5-8-1zM77 23l8 7-3 6-8-3 1-7zM82 48l8-1q-1 10-8 17l-5-5zM59 63l10-4 7 9-12 5-9-2zM36 47l9 6 1 10-6-1-6-13z" />
        </g>
        <Glint x={29} y={23} /><Glint x={93} y={21} size={.7} />
      </>;
    case 'crypto':
      return <>
        {[0, 1, 2, 3].map(n => <g key={n} transform={`translate(0 ${-6 * n})`}>
          <ellipse cx="72" cy="74" rx="22" ry="7" fill="#b35a27" />
          <rect x="50" y="69" width="44" height="5" fill="#cf7623" />
          <ellipse cx="72" cy="69" rx="22" ry="7" fill="#ffda6d" stroke="#fff0a8" />
        </g>)}
        <g transform="rotate(16 50 45)">
          <circle cx="50" cy="47" r="28" fill="#bc5721" />
          <circle cx="48" cy="44" r="28" fill="#ffca43" stroke="#fff2b8" strokeWidth="2" />
          <circle cx="48" cy="44" r="23" fill="#f59d29" stroke="#d97424" strokeWidth="1.3" strokeDasharray="2 2" />
          <path d="M40 27v34m8-34v34m-14-29h17q15 0 6 11 13 11-5 13H34m7-24v24m0-13h14" fill="none" stroke="#b15b17" strokeWidth="4" />
          <path d="M40 26v34m8-34v34m-14-29h17q15 0 6 11 13 11-5 13H34m7-24v24m0-13h14" fill="none" stroke={paper} strokeWidth="3.5" />
        </g>
        <Glint x={83} y={26} size={1.35} /><Glint x={18} y={59} />
      </>;
    case 'finance':
      return <>
        <circle cx="64" cy="42" r="26" fill="#ffbb5b" />
        {[[20, 59], [37, 46], [54, 53], [71, 32], [88, 45]].map(([x, y], i) =>
          <g key={x} transform={`translate(${x} ${y})`}>
            <path d="M0 49V0l8-5v54" fill="#284c84" />
            <path d="M8-5l8 3v51H8" fill={i % 2 ? '#52b3aa' : '#5e91da'} />
            {[2, 9, 16, 23, 30].map(d => <path key={d} d={`M2 ${d}l4-2`} stroke="#d5f5f4" strokeWidth="1.5" />)}
          </g>)}
        <path d="M13 46l26-21 16 8L81 9" fill="none" stroke={paper} strokeWidth="4" strokeLinejoin="round" />
        <path d="M67 9l19-4-4 18z" fill={paper} />
        <Glint x={22} y={20} size={.7} />
      </>;
    case 'science':
      return <>
        <circle cx="34" cy="30" r="12" fill="#fdad78" />
        <ellipse cx="34" cy="30" rx="21" ry="4.5" fill="none" stroke={paper} strokeWidth="2" transform="rotate(-25 34 30)" />
        <g transform="translate(60 45) rotate(41)">
          <path d="M-8 14q-5 14 8 33 13-19 8-33" fill="#f47841" />
          <path d="M-4 17q-3 11 4 21 7-10 4-21" fill="#ffd85b" />
          <path d="M-8-6q-16 8-12 30l12-9h16l12 9Q24 2 8-6" fill="#3546a3" />
          <path d="M-10 15Q-19-14 0-40 19-14 10 15z" fill={paper} />
          <path d="M0-40Q19-14 10 15H4Q12-9 0-40" fill="#afc6f7" />
          <path d="M-9-23l9-17 9 17z" fill="#f5614f" />
          <circle cy="-6" r="8" fill="#5263af" /><circle cy="-6" r="5" fill="#8eeafa" />
          <path d="M-10 15h20v5h-20z" fill={ink} />
        </g>
        <Glint x={58} y={11} /><Glint x={88} y={58} size={1.4} />
      </>;
    case 'weather':
      return <>
        <g transform="translate(66 32)">
          {Array.from({ length: 12 }, (_, i) => <path key={i} d="M0-22v-5" transform={`rotate(${i * 30})`}
            stroke="#ffae32" strokeWidth="3" strokeLinecap="round" />)}
          <circle r="18" fill="#ffc852" stroke={paper} strokeWidth="2" />
        </g>
        <path fill="#749bd1" d="M6 78l34-46 23 27 14-13 26 32z" />
        <path fill="#3e65ad" d="M40 32l23 27 14-13 26 32H50z" />
        <path fill="#f6f6f8" d="M26 51l14-19 17 20-12-5-3 6-7-7z" />
        <path fill="#64b395" d="M4 78q12-21 43-10T104 61v27H4z" />
        <path fill="#286b78" d="M10 88q38-26 94-15v15z" />
        <path fill={paper} d="M48 59q-1-9 10-9 5-17 20-6 11-5 14 6 10 0 10 9z" />
      </>;
    case 'culture':
      return <>
        <circle cx="58" cy="48" r="32" fill="#ef7890" />
        <g transform="translate(25 37) rotate(-9)">
          <rect width="60" height="45" rx="5" fill={ink} />
          <path d="M0 0h60v10H0z" fill="#4f5684" />
          <g transform="rotate(-15)">
            <path d="M0 0v-11h63V0z" fill={ink} />
            {[3, 18, 33, 48].map(x => <path key={x} d={`M${x} 0l6-11h8L${x+8} 0z`} fill={paper} />)}
          </g>
          {[3, 18, 33, 48].map(x => <path key={x} d={`M${x} 0l6 10h8L${x+8} 0z`} fill={paper} />)}
          <path fill="#ffcb63" d="M24 16v22l19-11z" />
        </g>
        <Glint x={17} y={24} /><Glint x={92} y={28} size={1.2} />
      </>;
    case 'other':
      return <>
        <ellipse cx="58" cy="48" rx="33" ry="28" fill="#91b6da" />
        <path d="M52 47L33 83m19-36 17 36M52 47v38" stroke={ink} strokeWidth="4" />
        <g transform="rotate(-29 52 45)">
          <path d="M16 40h24v10H16z" fill={ink} />
          <path d="M28 36h26v18H28z" fill={paper} />
          <path d="M46 32h39v26H46z" fill="#596bc0" />
          <path d="M74 30h12v30H74z" fill={ink} />
          <path d="M46 34v22" stroke="#ffb637" strokeWidth="5" />
        </g>
        <Glint x={30} y={22} /><Glint x={90} y={54} size={1.2} />
      </>;
  }
}

export function TopicArt({ topic }: { topic: Illustration }) {
  return <svg viewBox="0 0 104 88" aria-hidden="true" focusable="false">
    <circle cx="58" cy="49" r="40" fill="currentColor" opacity=".13" />
    <ellipse cx="58" cy="80" rx="38" ry="4" fill={ink} opacity=".14" />
    <Motif topic={topic} />
  </svg>;
}
