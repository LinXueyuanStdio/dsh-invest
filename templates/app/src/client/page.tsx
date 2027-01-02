import { useId, useState } from 'react';
import { Button, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import { ranges, sourceId, title, type Point, type Range } from '../shared/sentiment.ts';
import { useSentiment } from './use-sentiment.ts';
import { styles } from './styles.ts';

const text = {
  zh: {
    refresh: '刷新', retry: '重试', loading: '正在读取指数…', empty: '这段时间没有记录。',
    missing: '请启用 Alternative.me 数据源和工作台，然后重试。',
    offline: '连接已中断，等待恢复。', failed: '暂时无法读取指数。', waiting: '仍在等待数据，可稍后重试。',
    stale: '上次读数', degraded: '备用来源', history: '历史走势', range: '时间范围',
    min: '区间最低', max: '区间最高', source: '数据来源', fear: '恐慌', greed: '贪婪',
  },
  en: {
    refresh: 'Refresh', retry: 'Retry', loading: 'Loading index…', empty: 'No readings for this period.',
    missing: 'Enable Alternative.me and the workbench, then retry.',
    offline: 'Connection interrupted. Waiting to reconnect.', failed: 'Unable to load the index.', waiting: 'Still waiting for data. Try again shortly.',
    stale: 'Last available', degraded: 'Fallback source', history: 'History', range: 'Time range',
    min: 'Period low', max: 'Period high', source: 'Source', fear: 'Fear', greed: 'Greed',
  },
};
const classifications: Record<string, string> = {
  'Extreme Fear': '极度恐慌', Fear: '恐慌', Neutral: '中性', Greed: '贪婪', 'Extreme Greed': '极度贪婪',
};

interface PageProps {
  data?: InvestDataApi;
  locale: LocaleId;
}

export function SentimentPage({ data, locale }: PageProps) {
  const [range, setRange] = useState<Range>('30');
  const id = useId();
  return (
    <section className="__package__" data-testid="sentiment">
      <style>{styles}</style>
      <main>
        <header>
          <h2>{title[locale]}</h2>
          <SegmentedControl<Range> id={id} label={text[locale].range} value={range} onChange={setRange}
            options={ranges.map(value => ({ value, label: value + (locale === 'zh' ? ' 日' : 'D') }))} />
        </header>
        <div role="tabpanel" id={id + '-' + range + '-panel'} aria-labelledby={id + '-' + range}>
          <Readings key={range} data={data} range={range} locale={locale} />
        </div>
      </main>
    </section>
  );
}

function Readings({ data, range, locale }: PageProps & { range: Range }) {
  const { points, frame, notice, loading, refresh } = useSentiment(data, range);
  const latest = points?.at(-1);
  const labels = text[locale];
  const source = !frame?.source || frame.source === sourceId ? 'Alternative.me' : frame.source;
  const classification = latest?.classification ?? '';
  return (
    <>
      {points && latest && <>
        <div className="reading">
          <div>
            <strong data-testid="sentiment-value">{latest.value}</strong>
            <span className="classification">{locale === 'zh' ? classifications[classification] ?? classification : classification}</span>
          </div>
          <time dateTime={latest.date}>{latest.date} UTC</time>
        </div>
        <div className="scale" aria-hidden="true">
          <span style={{ left: latest.value + '%' }} />
        </div>
        <div className="endpoints"><span>0 · {labels.fear}</span><span>{labels.greed} · 100</span></div>
        <Chart points={points} locale={locale} />
      </>}
      <div role="status">
        {latest && (notice || frame?.stale) && <span>{labels.stale} · </span>}
        {frame?.degraded && <span>{labels.degraded} · </span>}
        {notice ? labels[notice] : loading ? labels.loading : !latest ? labels.empty : ''}
      </div>
      <footer>
        <span>{labels.source} · {source}</span>
        <Button variant="outline" onClick={refresh} disabled={loading}>{notice ? labels.retry : labels.refresh}</Button>
      </footer>
    </>
  );
}

function Chart({ points, locale }: { points: Point[]; locale: LocaleId }) {
  const gradient = useId();
  const labels = text[locale];
  const values = points.map(point => point.value);
  const first = points[0]!;
  const last = points.at(-1)!;
  const start = Date.parse(first.date);
  const span = Date.parse(last.date) - start;
  const x = (point: Point) => span ? (Date.parse(point.date) - start) / span * 100 : 50;
  const line = points.map(point => x(point) + ',' + (100 - point.value)).join(' ');
  return (
    <div className="history">
      <div className="stats">
        <h3>{labels.history}</h3>
        <span>{labels.min} <b>{Math.min(...values)}</b></span>
        <span>{labels.max} <b>{Math.max(...values)}</b></span>
      </div>
      <div className="plot">
        {[100, 75, 50, 25, 0].map(level => <div key={level} className="gridline" style={{ top: 100 - level + '%' }}><span>{level}</span></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" data-testid="sentiment-chart" data-count={points.length}
          aria-label={labels.history + ' · ' + first.date + ' – ' + last.date}>
          <defs>
            <linearGradient id={gradient} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".24" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {span > 0 && <polygon points={'0,100 ' + line + ' 100,100'} fill={'url(#' + gradient + ')'} />}
          <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="last" style={{ left: x(last) + '%', top: 100 - last.value + '%' }} />
      </div>
      <div className="endpoints dates">
        <span>{first.date}</span>
        {points.length > 1 && <span>{last.date}</span>}
      </div>
    </div>
  );
}
