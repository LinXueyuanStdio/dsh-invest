import { useId, type ReactElement } from 'react';

/** 同页可同时挂载侧栏和主面板，渐变、剪影的引用需要按实例隔离。 */
export function AboutCoast(): ReactElement {
  const id = useId();
  return (
    <svg className="dsh-invest-me-coast" viewBox="0 0 640 200" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + 'water'} x2="0" y2="1">
          <stop stopColor="var(--coast-far)" />
          <stop offset="1" stopColor="var(--coast-mid)" />
        </linearGradient>
        <linearGradient id={id + 'beam'}>
          <stop stopColor="#ffe8a1" stopOpacity="0" />
          <stop offset="1" stopColor="#ffe8a1" stopOpacity=".68" />
        </linearGradient>
        <path id={id + 'pine'} d="M0 0 5 13 3 12 8 22 4 20 10 31 2 29 1 36H-1L-2 29 -9 31 -4 20 -7 22 -3 12 -5 13Z" />
      </defs>

      <g fill="var(--coast-sun)">
        <circle cx="423" cy="85" r="55" opacity=".1" />
        <circle cx="423" cy="85" r="45" opacity=".18" />
        <circle cx="423" cy="85" r="36" />
      </g>
      <g fill="var(--coast-cloud)" opacity=".82">
        <path d="M263 82q8-5 24-5 7-11 22-7 14-14 33-5 6 2 9 8 18-3 28 5l44 4Z" />
        <path d="M566 57q7-6 20-5 9-16 25-9 8-15 29-14v28ZM379 98l58-3 19-4 17 3 34 4Z" />
      </g>
      <g className="dsh-invest-me-coast-night" fill="#ffedbb">
        <path className="dsh-invest-me-coast-beam" d="M524 53 321 6V83L524 57Z" fill={`url(#${id}beam)`} />
        <path d="m328 25 1.4 5.6L335 32l-5.6 1.4L328 39l-1.4-5.6L321 32l5.6-1.4ZM589 18l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z" />
        <circle cx="462" cy="22" r="1.3" /><circle cx="393" cy="33" r="1" />
        <circle cx="572" cy="65" r="1.5" /><circle cx="304" cy="23" r="1.4" />
        <circle cx="358" cy="17" r="1" /><circle cx="489" cy="76" r="1" />
      </g>
      <path d="M0 147 68 141 123 144 201 134 249 137 318 113 343 118 372 105 400 111 422 121 452 108 478 113 535 92 640 67V153H0Z"
        fill="var(--coast-far)" opacity=".65" />
      <path d="m242 145 70-16 28 2 27-12 37 9 19 6 46-19 36-3 32-7 103-32v76Z"
        fill="var(--coast-mid)" opacity=".7" />
      <path d="m283 146 59-7 36-5 36 10 41-9 40-13 61-1v30Z" fill="var(--coast-near)" opacity=".7" />
      <path d="M0 143H640V200H0Z" fill={`url(#${id}water)`} />
      <path className="dsh-invest-me-coast-reflection"
        d="M380 143h86l-38 3 23 2-58 2 26-4ZM403 155l44-2-22 4ZM395 164l38-2 12 1-41 3ZM408 172h29l-18 2Z"
        fill="var(--coast-sun)" opacity=".92" />
      <g className="dsh-invest-me-coast-ripples" stroke="var(--coast-foam)" fill="none" strokeLinecap="round">
        <path d="M26 153h104m16-4h36m52 2h41m50-4h27m40 6h16m38-2h26m-61 8h19m-153 3h56m-33 4h15m57 4h35m45-4h16m-78 14h54" />
        <path d="M113 163q45-4 82-1t69 0m-96 8q61-4 88 1t73 1m-61 10q24-5 51 0t54 0" opacity=".54" />
      </g>
      <g className="dsh-invest-me-coast-drift" fill="var(--coast-ink)">
        <g className="dsh-invest-me-coast-boat">
          <path d="M351 162h32l-7 5h-19ZM367 133h1v30h-1Z" />
          <path d="m365 135 1 25h-14Z" fill="#fff4d8" />
          <path d="M370 141v19h12Z" fill="#ed8052" />
        </g>
      </g>

      <path d="m442 155 23-10 9-12 16-3 15-12 31-3 30 4 41-24 33-6v111h-63l-38-27-53-7 25-6Z"
        fill="var(--coast-near)" />
      <g fill="var(--coast-ink)">
        <use href={`#${id}pine`} transform="translate(490 98) scale(.94)" />
        <use href={`#${id}pine`} transform="translate(480 111) scale(.67)" />
        <use href={`#${id}pine`} transform="translate(502 88)" />
        <use href={`#${id}pine`} transform="translate(582 85) scale(1.2)" />
        <use href={`#${id}pine`} transform="translate(596 70) scale(1.46)" />
        <use href={`#${id}pine`} transform="translate(611 86) scale(.9)" />
        <use href={`#${id}pine`} transform="translate(627 53) scale(1.9)" />
        <use href={`#${id}pine`} transform="translate(640 67) scale(1.5)" />
      </g>
      <g fill="var(--coast-ink)">
        <path d="M529 26h2v14h-2ZM517 48l13-12 13 12Z" />
        <path d="M520 48h20v15h-20Z" fill="#ffbc56" />
        <path d="M522 50h7v10h-7Z" fill="#fff4cb" />
        <path d="M521 48v14m9-14v14m9-14v14m-25 0h32v-6h-32v6Zm4-6v6m24-6v6"
          fill="none" stroke="var(--coast-ink)" strokeWidth="1.6" />
        <path d="M512 62h36l-7 7h-22Z" />
        <path d="M520 69h20l8 56h-36Z" fill="#fff2d3" />
        <path d="M518 82h24l2 14h-28Zm-4 27h32l2 16h-36Z" fill="#e56441" />
        <path d="M531 69h9l8 56h-13Z" opacity=".26" />
        <path d="M524 73h3v6h-3Zm-2 27h4v6h-4Zm3 26v-10a4 4 0 0 1 8 0v10Z" />
        <path d="M546 108h29v16h-29Z" fill="#ffefcb" />
        <path d="M543 109l8-11h17l10 11Z" fill="#d85d37" />
        <path d="m558 109 9-11 8 11v15h-17Z" opacity=".36" />
        <path d="M551 113h4v5h-4Zm13 0h5v11h-5Z" />
        <path d="m464 156 20-13 19-6 8-14 44-2 24-7 26-3 18-13 17 1v101H515l21-14-26-13 65-7-57-14Z" />
      </g>
      <path d="m481 151 28-11 7-13 41-3-37 7-6 13Zm53 3 60-19 22-16-19 20Zm-5 22 76-9-45 19 14-11Z"
        fill="var(--coast-mid)" opacity=".58" />
      <g className="dsh-invest-me-coast-swell">
        <path d="M-16 152 0 151q51-3 100 11t105 9q35-3 88 13t92 2q73-23 142 0l49 14v8H-16Z" fill="var(--coast-near)" />
        <path d="M-16 168 0 166q40-4 98 11t125 4q19 0 51 8m-77 5q39-11 89 1m75-2q71-23 135-8"
          fill="none" stroke="var(--coast-foam)" opacity=".76" />
      </g>
      <path className="dsh-invest-me-coast-breaker" fill="var(--coast-ink)"
        d="M-16 174 0 173q44-4 111 13t99 14v8H-16ZM344 200q39-15 75-9t70-1q56-13 100-1l68 14v6H344Z" />
      <g className="dsh-invest-me-coast-birds" stroke="var(--coast-birds)" strokeWidth="1.8" strokeLinecap="round" fill="none">
        {['translate(325 55) rotate(-13)', 'translate(347 42) rotate(-11) scale(.74)', 'translate(303 64) rotate(-9) scale(.68)'].map(position => (
          <g key={position} transform={position}>
            <g className="dsh-invest-me-coast-bird">
              <path d="M0 0Q-3-5.5-10-5" />
              <path d="M0 0Q3-5.5 10-5" />
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}
