type Motif = 'world' | 'hk' | 'us' | 'cn' | 'futures' | 'gold' | 'flow' | 'clock' | 'calendar' | 'sectors' | 'steps';

function Drawing({ motif }: { motif: Motif }) {
  switch (motif) {
    case 'world': return <>
      <g transform="rotate(-18 112 63)">
        <circle cx="112" cy="63" r="52" fill="currentColor" fillOpacity=".09"/>
        <ellipse cx="112" cy="63" rx="28" ry="52"/>
        <ellipse cx="112" cy="63" rx="52" ry="19"/>
        <path d="M60 63h104M112 11v104M69 34q43-15 86 0M69 92q43 15 86 0"/>
        <path fill="currentColor" fillOpacity=".45" stroke="none"
          d="M67 44l10-12 12 1 5 7 10-1 2 6-14 8-5 10-5-1-4-10-8-3zm23 21 8 1 11 9-9 10-7 11-3-16-4-5zm24-23 8-11 20-5 12 12-5 10-9 1-6 10-6-9-9-3-9 5-2-4zm-1 13 10 2 6 10-9 18-6-3-1-11-9-7z"/>
      </g>
      <path d="M37 83Q67 12 149 36M83 49Q124 5 180 24" strokeWidth="1.8"/>
      <path d="M24 66Q102 121 186 37" strokeDasharray="4 4"/>
      <g fill="currentColor"><circle cx="83" cy="49" r="3"/><circle cx="149" cy="36" r="3"/><circle cx="49" cy="61" r="2"/></g>
    </>;
    case 'hk': return <>
      <path d="M5 73l33-18 11 3 25-12 33 14 47-19 34 19" opacity=".6"/>
      <path fill="currentColor" fillOpacity=".13" d="M23 76V62h15v14h8V44h9v32h6V30h16v46h7V51h12v25h6V24l14-8v60h10V41h13v35h7V58h21v18z"/>
      <path d="M61 76l16-23-16-23m16 46L61 53l16-23M65 30V19m7 11V15m31 11 12-6m-8 7v48m5-51v51m-59 6h112m-77 5h58M19 85h47"/>
      <path fill="currentColor" fillOpacity=".52" d="M151 68l-3-31q-17 14-14 31zm3 0-2-25q12 7 15 25zm-26 4h46l-8 7h-29z"/>
    </>;
    case 'us': return <>
      <path fill="currentColor" fillOpacity=".16" d="M22 80V63h13V44h16v33h9V39h4V29h4V18h6v11h4v10h4v40h8V50h15v29h8V30l15-8v55h9V49h12v31z"/>
      <path d="M71 18V4m-5 37v30m5-36v37m5-31v30m41-39v45m6-47v48M8 82h174M31 87h101"/>
      <path d="M15 52q60 51 127-10 18 16 46 19M18 71l168-3m-49 13V39h10v42m-10-34h10m-10 15h10" strokeWidth="2"/>
      <path d="M41 67v4m12-1v1m48-4v3m10-8v8m10-14v14m10-21v20m24-17v16m10-11v11m10-8v8"/>
    </>;
    case 'cn': return <>
      <path fill="currentColor" fillOpacity=".14" d="M18 79V60h18v19h8V43h18v36h11l7-41h15l5 41h10V28h14v51h8l6-62 11 3 6 59h14V53h11v26z"/>
      <path d="M71 81l15-53 16 53m-16-53V8m-5 70 5-40 6 40M114 34h7l-2 8h-3zM133 62l17-33m-16 44 18-33M9 81q65 7 167 0m-125 6h85"/>
      <g fill="currentColor" fillOpacity=".6"><circle cx="86" cy="27" r="5"/><circle cx="86" cy="55" r="11"/></g>
    </>;
    case 'futures': return <>
      <path d="M60 78 46 23l43-10 1 6-34 9 12 49zM74 74l-9-45 30-6" fill="currentColor" fillOpacity=".14"/>
      <path d="M82 79V11h37l17 17v14M82 79h36M119 11v17h17" strokeWidth="2"/>
      <path d="M92 26h17m-17 9h33m-33 9h23m-23 9h16m-16 9h13M29 82h146"/>
      <circle cx="139" cy="60" r="22" fill="currentColor" fillOpacity=".15" strokeWidth="2"/>
      <path d="M139 45v15l10 6M139 38v3m0 38v3m-22-22h3m38 0h3" strokeWidth="2.5"/>
    </>;
    case 'gold': return <>
      {[[42,54],[103,54],[73,29]].map(([x,y]) => <g key={x} transform={`translate(${x} ${y})`}>
        <path d="M0 24 6 6 30-7h38l6 17-23 14z" fill="currentColor" fillOpacity=".23"/>
        <path d="M6 6h39l23-13M45 6l6 18 23-14-6-17z" fill="currentColor" fillOpacity=".44"/>
      </g>)}
      <path d="M46 18v20m-10-10h20m100-12v14m-7-7h14M20 83h144"/>
    </>;
    case 'flow': return <>{Array.from({ length: 7 }, (_, i) =>
      <path key={i} d={`M14 ${28+i*8}C77 ${100-i*7} 100 ${-14+i*11} 181 ${21+i*7}`}/>)}</>;
    case 'clock': return <>
      <circle cx="122" cy="54" r="41"/><circle cx="122" cy="54" r="35" strokeDasharray="2 7.16" strokeWidth="4"/>
      <path d="M122 29v25l18 10" strokeWidth="4"/><path d="M33 40h53M17 54h52M51 68h36"/>
    </>;
    case 'calendar': return <>
      <rect x="68" y="20" width="88" height="68" rx="8"/>
      <path d="M68 39h88M87 11v18m50-18v18" strokeWidth="4"/>
      <path d="M80 52h68M80 70h46" strokeWidth="9" strokeDasharray="9 10"/>
    </>;
    case 'sectors': return <>{[0,1,2].map(i => <path key={i} transform={`translate(0 ${i*15})`}
      d="M48 30 110 7l62 23-62 24z" fill="currentColor" fillOpacity=".17"/>)}</>;
    case 'steps': return <path d="M29 82V66h33V48h33V30h33V12h33v70z" fill="currentColor" fillOpacity=".23"/>;
  }
}

export function MarketArt({ motif }: { motif: Motif }) {
  return <svg aria-hidden="true" focusable="false" className="dsh-invest-market-art" viewBox="0 0 190 92"
    fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
    <g transform={motif === 'world' ? 'translate(26 -2) scale(.82)' : undefined}>
      <Drawing motif={motif}/>
    </g>
  </svg>;
}
