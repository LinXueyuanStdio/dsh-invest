export function StoryMeta({ date, tag }: { date?: string; tag?: string }) {
  if (!date && !tag) return null;
  return <div className="dsh-invest-home-news-meta">
    {date && <time title={date}>{date.replace(/^\d{4}[-/]/u, '').slice(0, 11)}</time>}
    {tag && <small>{tag}</small>}
  </div>;
}

/** Show only relationships explicitly present in the source. Ordinary summaries stay collapsed. */
export function StorySummary({ topic, summary, label }: { topic: boolean; summary: string; label: string }) {
  const steps = topic ? summary.split(/\s*(?:->|→)\s*/u).filter(Boolean) : [];
  if (steps.length < 2) return <details><summary>{label}</summary><p>{summary}</p></details>;
  return <div className="dsh-invest-home-topic-path">
    {steps.map((step, index) => <span key={index}>{step}</span>)}
  </div>;
}
