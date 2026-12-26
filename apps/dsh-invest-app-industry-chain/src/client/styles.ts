// 根容器接宿主导航留白。几何与断点都以席位的实际可用宽高为准。
export const css = `
.dsh-invest-chain {
  --ic-bg:var(--dsw-alias-bg-base,#f3f7fc);
  --ic-text:var(--dsw-alias-label-primary,#142036);
  --ic-sub:var(--dsw-alias-label-secondary,#52637e);
  --ic-edge:var(--dsw-alias-border-l1, #88a4be44);
  --ic-card:var(--dsw-alias-bg-layer-1,#fff);
  --ic-accent:var(--dsw-alias-link,#2279d9);
  --ic-mist:color-mix(in srgb,#459bfb 10%,transparent);
  --ic-ease:cubic-bezier(.32,.72,0,1);
  --ic-gutter:clamp(8px,1.65cqw,24px);
  --ic-line:color-mix(in srgb,#6093b9 28%,transparent);
  font:inherit;font-size:13px;line-height:1.45;font-variant-numeric:tabular-nums;
  box-sizing:border-box;isolation:isolate;position:relative;overflow:clip;width:100%;height:100%;
  color:var(--ic-text);background:var(--ic-bg);
  padding-left:var(--dsh-invest-nav-inset-left,0px);padding-bottom:var(--dsh-invest-nav-inset-bottom,0px);
}
.dsh-invest-chain:fullscreen {width:100vw;height:100vh;padding:0}
.dsh-invest-chain * {box-sizing:border-box}
.ic-space {
  position:relative;width:100%;height:100%;overflow:hidden;container-type:size;
  background:radial-gradient(ellipse at 51% 40%,#2aceff15,transparent 62%),
    radial-gradient(ellipse at 12% 76%,#7271fc12,transparent 51%),linear-gradient(150deg,#278fff08,#4b6fb912),var(--ic-bg);
}
.ic-space button {cursor:pointer;touch-action:manipulation}
.ic-space :where(button:not([role=tab],.ic-ai)) {
  appearance:none;color:inherit;font:inherit;padding:0;margin:0;border:none;background:transparent;
  display:inline-flex;justify-content:center;align-items:center;gap:5px;white-space:nowrap;border-radius:8px;
  transition:background 150ms ease,color 150ms ease,transform 150ms ease;
}
.ic-space button:focus-visible,.ic-space input:focus-visible {outline:2px solid var(--ic-accent);outline-offset:2px}
.ic-space button svg,.ic-space label svg {width:16px;height:16px;flex:none}
.ic-space strong,.ic-space b {font-weight:600}
.ic-space small,.ic-space footer,.ic-status {font-size:11px;color:var(--ic-sub)}
.ic-space p {color:var(--ic-sub);margin:6px 0;line-height:1.6}
.ic-glass,.ic-tag {
  color:var(--ic-text);
  border:1px solid var(--ic-edge);
  background:color-mix(in srgb,var(--ic-card) 77%,transparent);
  box-shadow:0 4px 18px #132d5310,inset 0 1px 0 #fff2;border-radius:13px;
  -webkit-backdrop-filter:blur(22px) saturate(140%);backdrop-filter:blur(22px) saturate(140%);
}
.ic-hud {position:absolute;inset:0 0 auto;padding:var(--ic-gutter) var(--ic-gutter) 0;pointer-events:none}
.ic-head,.ic-bar,.ic-line,.ic-pulse,.ic-tools,.ic-switch,.ic-filters,.ic-links,.ic-source,.ic-status {display:flex;align-items:center;gap:10px}
.ic-hud button,.ic-switch,.ic-pulse,.ic-tools {pointer-events:auto}
.ic-head h1 {display:flex;align-items:center;gap:9px;font-weight:650;font-size:19px;letter-spacing:.02em;margin:0 13px 0 0}
.ic-head h1 svg {width:21px;color:var(--ic-accent)}
.ic-switch,.ic-tools,.ic-zoom {padding:4px;gap:3px}
.ic-tools {margin-left:auto}
.ic-head button,.ic-zoom button,.ic-bar>button:not(.ic-handle) {min-width:32px;height:32px}
.ic-switch button {font-weight:550;padding:0 14px;gap:7px}
.ic-switch [aria-pressed=true] {background:var(--ic-text);color:var(--ic-bg);box-shadow:0 2px 7px #172f531f}
.ic-pulse {overflow:auto;scrollbar-width:none;margin-top:9px;gap:0;max-width:100%;width:fit-content}
.ic-pulse button {padding:5px 13px;gap:6px;font-size:12px;color:var(--ic-sub)}
.ic-metrics {display:flex;gap:2px;background:var(--ic-mist);padding:3px;border-radius:11px}
.ic-metrics button {padding:4px 9px}
.ic-metrics [aria-pressed=true] {color:var(--ic-text);background:var(--ic-card);box-shadow:0 1px 4px #284e7821}
.ic-pulse>button {margin-left:0}
.ic-trace[aria-pressed=true] {background:var(--ic-mist);color:var(--ic-accent)}
.ic-anchor[data-path=up] .ic-tag {border-color:#21bdf4}
.ic-anchor[data-path=down] .ic-tag {border-color:#eea338}
.ic-anchor[data-path=off] .ic-tag {opacity:.45}
.ic-coverage {margin-right:14px}
.ic-pulse b {color:var(--ic-text)}
.ic-pulse>button+button:before {content:'';background:var(--ic-line);width:1px;height:12px;margin:0 6px 0 -12px}
.ic-stage,.ic-stage canvas,.ic-relations {position:absolute;inset:0;width:100%;height:100%}
.ic-stage {cursor:grab;overflow:clip;touch-action:none;outline:none;user-select:none}
.ic-stage:active {cursor:grabbing}
.ic-stage:before,.ic-stage:after {content:'';position:absolute;inset:0;pointer-events:none}
.ic-stage:before {
  background:radial-gradient(circle,#609aca57 .85px,transparent 1.05px) center/24px 24px;
  mask-image:linear-gradient(transparent,#000 22%,#000 80%,transparent);
}
.ic-stage:after {
  z-index:-1;inset:-65% -40%;
  background:linear-gradient(90deg,#5891ce19 1px,transparent 1px) center/66px 66px,
    linear-gradient(#5891ce19 1px,transparent 1px) center/66px 66px;
  transform:perspective(1000px) rotateX(49deg) rotateZ(-23deg);
  mask-image:radial-gradient(#000 20%,transparent 61%);
}
.ic-relations {display:none;pointer-events:none;stroke:#419fd5;stroke-width:2;stroke-dasharray:6 3}
.ic-stage[data-fallback=true] .ic-relations {display:block}
.ic-stage[data-fallback=true] :is(.ic-zoom,canvas) {display:none}
.ic-stage .ic-anchor {
  position:absolute;top:calc(-1.3 * var(--r));left:calc(-1 * var(--r));width:calc(2 * var(--r));height:calc(2 * var(--r));display:block;transition:none;z-index:1;
}
.ic-anchor:before {content:'';position:absolute;width:calc(2 * var(--r));height:calc(2 * var(--r) + 12px);
  left:0;bottom:-8px;border-radius:50%}
.ic-anchor[data-hot=true],.ic-anchor:focus-visible {z-index:2}
.ic-anchor[data-hot=true]:before {box-shadow:0 7px 35px #0abfff3b;background:radial-gradient(transparent 54%,#35c4ff0c)}
.ic-tag {display:flex;position:absolute;align-items:center;gap:7px;left:50%;top:calc(1.84 * var(--r) + 6px);
  transform:translateX(-50%);padding:5px 10px;line-height:17px;letter-spacing:.01em;font-size:12px;
  background:color-mix(in srgb,var(--ic-card) 93%,transparent);border-radius:10px;
  box-shadow:0 3px 10px #23315c0e;backdrop-filter:none;-webkit-backdrop-filter:none;
  transition:box-shadow 180ms ease,border-color 180ms ease}
.ic-anchor[data-hot=true] .ic-tag,.ic-anchor:focus-visible .ic-tag {border-color:var(--ic-accent);box-shadow:0 3px 18px #099fff30}
.ic-stage[data-fallback=true] .ic-tag {top:65%;transform:translate(-50%,-50%)}
.ic-zoom {position:absolute;right:calc(var(--ic-gutter) + 88px);display:flex;z-index:3}
.ic-sheet {
  position:absolute;bottom:var(--ic-gutter);left:var(--ic-gutter);right:var(--ic-gutter);z-index:4;
  height:min(192px,41cqh);display:flex;flex-direction:column;overflow:clip;border-radius:19px;
  background:linear-gradient(125deg,#c4e4ff0b,transparent 52%,#4bbcff0e),color-mix(in srgb,var(--ic-card) 88%,transparent);
  box-shadow:0 10px 44px #0b2a4c14,inset 0 1px 0 #ffffff2e;
  transition:height 360ms var(--ic-ease);
}
.ic-sheet[data-level="1"] {height:min(54cqh,560px)}
.ic-sheet[data-level="-1"] {height:64px}
.ic-bar {position:relative;flex:none;padding:17px 16px 9px;gap:6px}
.ic-bar .ic-handle {position:absolute;inset:0 0 auto;width:100%;height:17px;touch-action:none;cursor:ns-resize}
.ic-handle:before {content:'';height:4px;width:38px;border-radius:4px;background:color-mix(in srgb,var(--ic-sub) 34%,transparent)}
.ic-bar .ic-ai {margin-left:auto;color:var(--ic-accent);display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-weight:600}
.ic-status {margin-left:10px}
.ic-source {gap:5px;display:inline-flex;font-size:11px;font-weight:400;color:var(--ic-sub)}
.ic-source[data-state=error],.ic-source[data-state=stale] {color:var(--dsw-alias-state-warn-primary,#bf7e16)}
.ic-body {overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:0 18px 15px;min-height:0;flex:1}
.ic-summary {display:grid;align-items:start;grid-template-columns:1.1fr 1.1fr 1fr;gap:0}
.ic-summary>section {min-width:0;padding:0 20px}
.ic-summary>section:first-child {padding-left:0}
.ic-summary>section:last-child {padding-right:0}
.ic-summary>section+section {border-left:1px solid var(--ic-edge)}
.ic-line {flex-wrap:wrap;gap:5px 10px;min-height:23px}
.ic-line h2 {font-size:18px;margin:0;letter-spacing:-.02em;font-weight:620}
.ic-line h2+strong {font-size:16px}
.ic-line small {margin-left:auto}
.ic-firms {display:grid;gap:2px}
.ic-firms button {
  display:grid;grid-template-columns:auto 1fr auto minmax(59px,auto);
  text-align:left;height:32px;padding:0 9px;gap:7px;
}
.ic-firms button[aria-pressed=true],.ic-links button,.ic-table tbody tr[data-current=true] {background:var(--ic-mist)}
.ic-firms strong {text-align:right}
.ic-spark,.ic-placeholder {height:55px;display:block;width:100%}
.ic-placeholder {display:flex;gap:7px;align-items:center;justify-content:center;font-size:12px;color:var(--ic-sub);background:var(--ic-mist);border-radius:8px}
.ic-link {font-weight:600;color:var(--ic-accent)}
.ic-links,.ic-figures {padding:15px 0;display:flex;flex-wrap:wrap;gap:9px}
.ic-links button {padding:7px 10px}
.ic-figures>div {display:grid;gap:3px;flex:1}
.ic-filters {justify-content:space-between;flex-wrap:wrap;margin:3px 0 10px}
.ic-filters label {display:flex;align-items:center;gap:5px;border:1px solid var(--ic-edge);padding:6px 10px;border-radius:10px;color:var(--ic-sub)}
.ic-filters input {min-width:0;font:inherit;color:var(--ic-text);background:transparent;border:none}
.ic-table {width:100%;border-collapse:collapse;text-align:right;font-size:13px}
.ic-table th {font-weight:500;color:var(--ic-sub);position:sticky;top:0;background:var(--ic-card);z-index:1}
.ic-table th,.ic-table td {padding:8px;border-bottom:1px solid var(--ic-edge)}
.ic-table th button svg {width:12px}
.ic-table :is(th,td):first-child {text-align:left}
.ic-table td:first-child button {display:grid;text-align:left;gap:0;font-weight:600;white-space:normal}
.ic-table td small {display:block;font-weight:400}
.ic-body>[role=tabpanel] tr {cursor:pointer}
.ic-contracts {margin:16px 0 24px}
.ic-body footer {border-top:1px solid var(--ic-edge);margin-top:13px;padding-top:10px;font-size:12px}
.ic-body footer .ic-source {margin-right:14px}
.ic-notice {position:absolute;top:24%;left:50%;transform:translateX(-50%);padding:11px 18px;z-index:6}
@media (hover:hover) {
  .ic-space :is(.ic-zoom,.ic-tools,.ic-pulse,.ic-links,.ic-firms,.ic-bar,.ic-switch) button:where(:hover:not([aria-pressed=true],.ic-handle,[role=tab])),
  .ic-body>[role=tabpanel] tbody tr:hover {background:var(--ic-mist)}
  .ic-handle:hover:before {background:var(--ic-accent)}
}
@container (max-width:960px) {
  .ic-summary>section {padding:0 11px}
  .ic-sheet[data-level="0"] {height:min(192px,37cqh)}
  .ic-summary {grid-template-columns:1fr 1.1fr}
  .ic-summary>section:last-child {grid-column:1/-1;padding:12px 0;border:0}
  .ic-sheet[data-level="0"] .ic-summary>section:last-child {display:none}
  .ic-status>span+span {display:none}
  .ic-tag {flex-direction:column;gap:0;line-height:15px;padding:3px 7px}
}
@container (min-width:961px) {
  .ic-stage[data-tight=true] .ic-tag {font-size:11px;line-height:14px;padding:3px 6px}
}
@container (max-width:680px) {
  .ic-head h1,.ic-status,.ic-switch svg,.ic-bar .ic-ai span {display:none}
  .ic-head,.ic-bar {gap:3px}
  .ic-switch button {padding:0 8px;font-size:12px}
  .ic-metrics button {padding:4px 7px}
  .ic-pulse {mask-image:linear-gradient(to right,black 95%,transparent)}
  .ic-pulse>button:last-child {padding-right:24px}
  .ic-bar {padding:17px 7px 8px}
  .ic-bar>button:not(.ic-handle),.ic-head button {min-width:28px}
  .ic-sheet [role=tab] {padding:0 8px;font-size:12px}
  .ic-bar .ic-ai {padding:0 5px}
  .ic-summary {display:flex;flex-direction:column;gap:9px}
  .ic-summary>section,.ic-summary>section+section {width:100%;border:0;padding:0}
  .ic-body {padding:0 11px 10px}
  .ic-summary p {font-size:12px;margin:3px 0}
  .ic-summary .ic-line h2 {font-size:16px}
  .ic-summary .ic-line h2+strong {font-size:14px}
  .ic-sheet[data-level="0"] {height:min(197px,34cqh)}
  .ic-sheet[data-level="0"] .ic-firms button:not([aria-pressed=true]) {display:none}
  .ic-zoom {padding:2px;gap:0;right:var(--ic-gutter)}
  .ic-zoom button {min-width:28px;height:28px}
  .ic-table {font-size:11px}
  .ic-table th,.ic-table td {padding:7px 3px}
  .ic-table button {gap:2px}
  .ic-table td small {font-size:10px}
  .ic-filters label {width:100%}
  .ic-filters input {width:100%;font-size:16px}
  .ic-tag {font-size:11px;line-height:14px;padding:3px 6px}
  .ic-stage[data-tight=false] .ic-tag {top:calc(1.8 * var(--r) + 3px)}
  .ic-figures {font-size:11px;gap:4px}
}
.ic-stage[data-tight=true] .ic-anchor[data-small=true][data-hot=false] .ic-tag strong {display:none}
.ic-stage[data-tiny=true] .ic-tag {font-size:10px;padding:2px 4px}
.ic-stage[data-tiny=true] .ic-anchor[data-hot=true] .ic-tag {flex-direction:column;gap:0}
.ic-stage[data-tight=true] .ic-tag {gap:3px;flex-direction:row;top:calc(1.77 * var(--r) + 3px)}
 .ic-stage[data-inline=true] .ic-anchor .ic-tag {left:calc(2 * var(--r) + 3px);top:calc(1.3 * var(--r));transform:translateY(-50%);max-width:23cqw;padding:1px 3px;line-height:14px;font-size:10px}
.ic-stage[data-inline=true] .ic-anchor .ic-tag b {overflow:hidden;text-overflow:ellipsis}
.ic-stage[data-inline=true] .ic-anchor .ic-tag strong {display:none}
@container (max-height:490px) {
  .ic-head h1 {display:none}
  .ic-sheet[data-level="0"] {height:64px}
  .ic-sheet[data-level="1"] {height:62cqh}
  .ic-pulse {margin-top:1px}
}
.ic-switch {min-width:0;overflow:auto;scrollbar-width:none}
.ic-switch button,.ic-pulse button {flex:none}
.ic-switch button {padding-inline:10px}
.ic-metrics+.ic-metrics {margin-left:9px}
.ic-markets {display:flex;align-items:center;overflow:auto;scrollbar-width:none;gap:4px;margin:5px 0 8px}
.ic-markets button {padding:4px 9px;font-size:12px}
.ic-markets button[aria-pressed=true] {background:var(--ic-mist);color:var(--ic-accent)}
.ic-markets small {margin-left:auto;white-space:nowrap}
.ic-firms button b {max-width:9em;overflow:hidden;text-overflow:ellipsis}
.ic-sheet[data-level="0"] .ic-firms {max-height:108px;overflow:auto;scrollbar-width:thin}
.ic-assembly {background:radial-gradient(ellipse at 50% 40%,#4ac4fe24,transparent 49%)}
.ic-assembly .ic-guides {position:absolute;inset:0;width:100%;height:100%;pointer-events:none;fill:none;stroke:var(--ic-accent);stroke-width:1;stroke-opacity:.38}
.ic-guides path[data-active=true] {stroke-opacity:1;stroke-width:2}
.ic-assembly .ic-part {position:absolute;transform:translateY(-50%);height:32px;min-width:128px;justify-content:space-between;padding:0 10px;border-radius:9px;background:color-mix(in srgb,var(--ic-card) 82%,transparent);border:1px solid var(--ic-edge);font-size:12px}
.ic-assembly .ic-part[data-side=left] {transform:translate(-100%,-50%)}
.ic-part[aria-pressed=true],.ic-part:hover {border-color:var(--ic-accent);box-shadow:0 0 18px #23b5ff38}
.ic-assembly-controls {position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:4px;max-width:98%}
.ic-assembly-controls button {font-size:12px;height:29px;padding:0 8px}
.ic-assembly-controls button[aria-pressed=true] {background:var(--ic-text);color:var(--ic-bg)}
.ic-assembly-controls input {accent-color:var(--ic-accent);width:clamp(70px,20cqw,260px);min-width:50px}
.ic-assembly[data-compact=true] .ic-part {min-width:0;font-size:11px;height:24px;padding:0 6px}
.ic-assembly[data-compact=true] .ic-part strong {display:none}
.ic-assembly[data-short=true] .ic-part {height:17px;font-size:10px}
@container(max-width:1100px){
 .ic-time {display:none}
 .ic-head h1,.ic-switch svg {display:none}
 .ic-switch button {padding-inline:7px}
}
@container(max-width:960px){
 .ic-zoom {right:var(--ic-gutter);padding:2px}
 .ic-zoom button {min-width:28px;height:25px}
 .ic-firms button {gap:4px;font-size:12px}
}
@container(max-width:680px){
 .ic-head .ic-switch button {min-width:auto;padding-inline:6px}
 .ic-switch {gap:0;padding:2px}
 .ic-part {max-width:19.5cqw}
 .ic-part b {overflow:hidden;text-overflow:ellipsis}
 .ic-assembly-controls button {padding-inline:5px;font-size:11px}
 .ic-table th:last-child,.ic-table td:last-child {display:none}
 .ic-contracts .ic-table :is(th,td):last-child {display:table-cell}
}

.ic-sections.ic-markets {pointer-events:auto;margin:7px 0 0;max-width:100%;width:fit-content;border-bottom:1px solid var(--ic-edge)}
.ic-sections button {border-radius:0;color:var(--ic-sub);border-bottom:2px solid transparent;font-weight:550}
.ic-sections button[aria-pressed=true] {background:transparent;border-color:currentColor}
.ic-sections+.ic-pulse {margin-top:5px}
.ic-firms {max-height:175px;overflow:auto;scrollbar-width:thin}
.ic-dot {display:inline-block;background:var(--ic-accent);width:5px;height:5px;border-radius:50%;vertical-align:middle;margin-right:5px}
.ic-results article {display:grid;grid-template-columns:minmax(160px,27%) minmax(0,1fr) auto;gap:13px;border-top:1px solid var(--ic-edge);padding:12px 4px;align-items:start;content-visibility:auto;contain-intrinsic-size:auto 85px}
.ic-results article>div {min-width:0;overflow-wrap:anywhere}
.ic-results article>button,.ic-match,.ic-evidence button {font-size:12px;padding:5px 9px;background:var(--ic-mist);color:var(--ic-accent)}
.ic-evidence a,.ic-results .ic-title {color:var(--ic-accent);font-weight:550;white-space:normal;text-align:left;justify-content:start}
.ic-results small {display:block;margin:3px 0}
.ic-results .ic-extra {grid-column:1/-1}
.ic-results .ic-match {margin:2px 6px 1px 0;white-space:normal;color:var(--ic-sub)}
.ic-match[data-linked=true] {color:var(--ic-accent)}
.ic-connections .ic-links {padding:6px 0}
.ic-connections .ic-links button {white-space:normal;overflow-wrap:anywhere}
.ic-evidence {margin:5px 0;overflow-wrap:anywhere}
.ic-evidence button {margin:0 8px 3px 0}
.ic-evidence button[aria-expanded=true] {background:var(--ic-accent);color:var(--ic-card)}
.ic-evidence p {font-size:12px}
.ic-markets button {flex:none}
@container(max-width:680px){
 .ic-results article {grid-template-columns:minmax(0,1fr) auto;gap:2px 5px}
 .ic-results article>div:nth-child(2) {grid-column:1/-1;grid-row:2}
 .ic-results article>button {grid-column:2;grid-row:1}
 .ic-bar .ic-ai {font-size:0;gap:0}
 .ic-sheet .ic-bar [role=tab] {padding:0 6px}
 .ic-markets {max-width:100%}
 .ic-filters {gap:2px}
}

@media (prefers-reduced-motion:reduce) {
  .ic-space * {transition:none!important}
}
`;
