export const STORY_CSS = `
.dsh-invest-home-news-feed[data-news-feed="wire"] .dsh-invest-home-news-item,
.dsh-invest-home-news-feed[data-news-feed="headlines"] .dsh-invest-home-news-item {
  position: relative;
  padding: 11px 0 11px 18px;
  border-bottom: 0;
}
.dsh-invest-home-news-feed[data-news-feed="wire"] .dsh-invest-home-news-item::before,
.dsh-invest-home-news-feed[data-news-feed="headlines"] .dsh-invest-home-news-item::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 0;
  bottom: 0;
  border-left: 1px solid var(--home-border);
}
.dsh-invest-home-news-feed[data-news-feed="wire"] .dsh-invest-home-news-item::after,
.dsh-invest-home-news-feed[data-news-feed="headlines"] .dsh-invest-home-news-item::after {
  content: '';
  position: absolute;
  top: 18px;
  left: 1px;
  height: 7px;
  width: 7px;
  border-radius: 50%;
  background: var(--home-muted);
}
.dsh-invest-home-news-feed[data-news-feed] .dsh-invest-home-news-item:first-child::after {
  background: var(--home-accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--home-accent) 14%, transparent);
}
.dsh-invest-home-news-meta { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; align-content: start; }
.dsh-invest-home-news-meta small {
  background: color-mix(in srgb, var(--home-accent) 9%, transparent);
  color: var(--home-accent);
  padding: 1px 6px;
  border-radius: 5px;
}
.dsh-invest-home-news-feed[data-news-feed="topics"] ul,
.dsh-invest-home-news-feed[data-news-feed="lead"]:first-child ul {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 310px), 1fr));
  margin-top: 12px;
}
.dsh-invest-home-news-feed[data-news-feed="topics"] .dsh-invest-home-news-item,
.dsh-invest-home-news-feed[data-news-feed="lead"]:first-child .dsh-invest-home-news-item {
  border: 1px solid var(--home-border);
  border-radius: 12px;
  padding: 12px 14px;
  background: linear-gradient(120deg, color-mix(in srgb, var(--home-accent) 5%, transparent), transparent);
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.dsh-invest-home-topic-path {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 12px;
  color: var(--home-text-soft);
  margin-top: 10px;
}
.dsh-invest-home-topic-path span + span::before {
  content: '→';
  margin-right: 5px;
  color: var(--home-accent);
}
.dsh-invest-home-topic-path span:last-child { color: var(--home-text); font-weight: 500; }
@container (width < 540px) {
  .dsh-invest-home-news-feed[data-news-feed="wire"] .dsh-invest-home-news-item,
  .dsh-invest-home-news-feed[data-news-feed="headlines"] .dsh-invest-home-news-item { padding-block: 7px; }
  .dsh-invest-home-news-feed[data-news-feed="wire"] .dsh-invest-home-news-item::after,
  .dsh-invest-home-news-feed[data-news-feed="headlines"] .dsh-invest-home-news-item::after { top: 14px; }
}
`;
