export const NEWS_CSS = `
.dsh-invest-home-news { max-width: 1440px; margin-inline: auto; color: var(--home-text); font-size: 14px; line-height: 1.6; }
.dsh-invest-home-news button {
  appearance: none; background: none; color: inherit; border: 0; font: inherit; padding: 0; cursor: pointer;
}
.dsh-invest-home-news button:disabled { opacity: .6; cursor: default; }
.dsh-invest-home-news button:focus-visible,
.dsh-invest-home-news a:focus-visible,
.dsh-invest-home-news input:focus-visible { outline: 2px solid var(--home-accent); outline-offset: 2px; }
.dsh-invest-home-news-tools, .dsh-invest-home-news [role="group"] {
  display: flex; align-items: center; flex-wrap: wrap; gap: 4px;
}
.dsh-invest-home-news-tools { justify-content: space-between; gap: 10px; }
.dsh-invest-home-news [role="group"] button, .dsh-invest-home-news-feed header button {
  padding: 6px 9px; font-size: 13px; color: var(--home-text-soft); border-radius: 6px; min-height: 34px;
}
.dsh-invest-home-news [role="group"] button[aria-pressed="true"] {
  background: color-mix(in srgb, var(--home-accent) 11%, transparent); color: var(--home-accent); font-weight: 600;
}
.dsh-invest-home-news-tools input {
  box-sizing: border-box; flex: 1 1 220px; min-width: 0; min-height: 34px; width: 100%; background: transparent;
  border: 1px solid var(--home-border-strong); border-radius: 8px; font: inherit; font-size: 13px; padding: 6px 10px; color: inherit;
}
.dsh-invest-home-news-channels { margin-top: 8px; border-top: 1px solid var(--home-border); padding-top: 8px; }
.dsh-invest-home-news-columns { margin-top: 12px; display: grid; grid-template-columns: minmax(0, 1fr); }
.dsh-invest-home-news-feed { min-width: 0; overflow-wrap: anywhere; }
.dsh-invest-home-news-feed + .dsh-invest-home-news-feed { display: none; }
.dsh-invest-home-news-feed header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; border-bottom: 1px solid var(--home-border); padding-block: 4px; }
.dsh-invest-home-news-feed header > .dsh-invest-home-heading { flex: 1; min-width: 85px; }
.dsh-invest-home-news-feed h3 { margin: 0; font-size: 15px; font-weight: 600; }
.dsh-invest-home-news-feed header button, .dsh-invest-home-news-feed a, .dsh-invest-home-news button.dsh-invest-home-news-more {
  color: var(--home-accent); text-decoration: none;
}
.dsh-invest-home-news-byline { display: flex; align-items: center; justify-content: space-between; }
.dsh-invest-home-news button.dsh-invest-home-card-source {
  color: var(--home-muted);
  font-size: 12px;
  margin-inline: 0;
  max-width: 100%;
}
.dsh-invest-home-news-feed ul { margin: 0; padding: 0; list-style: none; }
.dsh-invest-home-news-feed small, .dsh-invest-home-news-feed time {
  font-size: 12px; color: var(--home-text-soft); font-variant-numeric: tabular-nums;
}
.dsh-invest-home-news-item { padding-block: 14px; border-bottom: 1px solid var(--home-border); }
.dsh-invest-home-news-item time { display: block; margin-bottom: 3px; }
.dsh-invest-home-news-item .dsh-invest-home-news-title {
  display: block; color: var(--home-text); font-size: 15px; font-weight: 600; text-align: start; line-height: 1.5;
}
.dsh-invest-home-news-summary {
  margin: 5px 0 0; color: var(--home-text-soft); font-size: 13px; line-height: 1.65; white-space: pre-line;
}
.dsh-invest-home-news-body p { margin-block: 5px; line-height: 1.75; white-space: pre-wrap; }
.dsh-invest-home-news-body { margin-top: 10px; border-left: 2px solid var(--home-accent); padding-left: 12px; }
.dsh-invest-home-news-more { width: 100%; min-height: 42px; }
@media (hover: hover) {
  .dsh-invest-home-news button:not(:disabled):hover, .dsh-invest-home-news a:hover {
    color: var(--home-accent); text-decoration: underline; text-underline-offset: 3px;
  }
}
@media (pointer: coarse) {
  @container (width < 780px) {
    .dsh-invest-home-news [role="group"] button,
    .dsh-invest-home-news-feed header button { min-height: 40px; }
    .dsh-invest-home-news-tools input { min-height: 40px; font-size: 16px; padding-block: 4px; }
  }
}
@container (max-width: 560px) {
  .dsh-invest-home-news-tools { gap: 4px; }
  .dsh-invest-home-news-tools > [role="group"] { flex-basis: 100%; }
  .dsh-invest-home-news-tools > [role="group"] button { flex-grow: 1; }
  .dsh-invest-home-news [role="group"] { gap: 2px; }
  .dsh-invest-home-news [role="group"] button { padding-inline: 8px; }
  .dsh-invest-home-news-channels { margin-top: 4px; padding-top: 4px; }
  .dsh-invest-home-news-columns { margin-top: 4px; }
  .dsh-invest-home-news-feed header { padding-block: 0; gap: 6px; }
  .dsh-invest-home-news-item time { margin-bottom: 1px; }
  .dsh-invest-home-news-summary { margin-top: 3px; line-height: 1.5; }
}
@container (min-width: 540px) {
  .dsh-invest-home-news-feed[data-news-feed="wire"] .dsh-invest-home-news-item,
  .dsh-invest-home-news-feed[data-news-feed="headlines"] .dsh-invest-home-news-item {
    display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 12px;
  }
  .dsh-invest-home-news-item time { margin-top: 2px; }
}
@container (min-width: 780px) {
  .dsh-invest-home-news {
    padding-inline: clamp(8px, 2cqi, 32px);
    /* An auto-hiding rail overlaps content when it opens. A docked rail already has an inset. */
    padding-inline-start: max(2cqi, calc(min(80px, var(--dsh-invest-nav-width, 0px)) + 12px - var(--dsh-invest-nav-inset-left, 0px)));
  }
  .dsh-invest-home-news-tools input { max-width: 320px; }
  .dsh-invest-home-news-columns { grid-template-columns: minmax(0, 1.65fr) minmax(285px, 1fr); gap: clamp(20px, 3cqi, 48px); }
  .dsh-invest-home-news-feed + .dsh-invest-home-news-feed {
    display: block; border-left: 1px solid var(--home-border); padding-left: clamp(16px, 2cqi, 32px);
  }
  .dsh-invest-home-news-feed + .dsh-invest-home-news-feed .dsh-invest-home-news-item { display: block; }
  .dsh-invest-home-news-feed:first-child .dsh-invest-home-news-title { font-size: 16px; }
}
`;
