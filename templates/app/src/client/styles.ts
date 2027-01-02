// 宿主可能把工作台放在右侧窄栏或全页中，布局跟随自身宽度。
export const styles = `
.__package__ {
  --muted: var(--dsw-alias-label-secondary, GrayText);
  --line: var(--dsw-alias-border-l1, color-mix(in srgb, currentColor 14%, transparent));
  --ink: var(--dsw-alias-link, #3781dd);
  container-type: inline-size;
  box-sizing: border-box;
  height: 100%;
  width: 100%;
  min-width: 0;
  overflow: auto;
  padding-left: var(--dsh-invest-nav-inset-left, 0px);
  padding-bottom: var(--dsh-invest-nav-inset-bottom, 0px);
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
  font-variant-numeric: tabular-nums;

  & main { max-width: 860px; margin: auto; padding: clamp(16px, 5cqi, 40px); }
  & header, & footer, & .reading, & .endpoints, & .stats {
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;
  }
  & header { padding-bottom: 18px; border-bottom: 1px solid var(--line); }
  & button { min-height: 40px; min-width: 44px; }
  & h2, & h3 { margin: 0; font-weight: 600; font-size: 16px; line-height: 1.35; }
  & h2 { font-size: clamp(18px, 3.6cqi, 24px); }
  & .reading { align-items: baseline; margin: 28px 0 16px; }
  & .reading > div { display: flex; align-items: center; gap: 14px; }
  & strong { font-size: clamp(52px, 10cqi, 72px); font-weight: 560; line-height: 1; letter-spacing: -.05em; }
  & .classification {
    font-weight: 550; color: var(--ink); padding: 5px 12px; border-radius: 24px;
    background: color-mix(in srgb, var(--ink) 11%, transparent);
  }
  & time, & .endpoints, & .stats span, & footer, & [role=status] { color: var(--muted); }
  & .scale {
    position: relative; height: 6px; border-radius: 8px; margin: 0 4px;
    background: linear-gradient(90deg, #dd675a, #efaf51, #d7c665, #75b58c, #1bae98);
  }
  & .scale span, & .last {
    position: absolute; top: 50%; width: 9px; height: 9px; transform: translate(-50%, -50%);
    background: currentColor; border: 2px solid var(--dsw-alias-bg-layer-1, Canvas); border-radius: 50%;
  }
  & .endpoints { font-size: 12px; margin-top: 9px; }
  & .history { margin-top: 34px; }
  & h3 { margin-right: auto; }
  & .stats b { color: var(--dsw-alias-label-primary, CanvasText); margin-left: 3px; }
  & .plot { position: relative; height: clamp(155px, 29cqi, 255px); margin: 24px 6px 0 32px; color: var(--ink); }
  & .plot svg { position: absolute; width: 100%; height: 100%; overflow: visible; }
  & .gridline { position: absolute; width: 100%; border-top: 1px dashed var(--line); }
  & .gridline span {
    position: absolute; right: calc(100% + 8px); transform: translateY(-50%); font-size: 11px; color: var(--muted);
  }
  & .dates { margin: 14px 0 0 32px; }
  & [role=status]:not(:empty) { margin-top: 20px; }
  & footer { margin-top: 24px; border-top: 1px solid var(--line); padding-top: 14px; }
}
@container (max-width: 540px) {
  .__package__ header, .__package__ .reading { align-items: start; flex-direction: column; }
  .__package__ .stats { justify-content: start; }
  .__package__ h3 { width: 100%; }
}
`;
