import { useMemo } from 'react';
import type { InvestDataApi, LocaleId } from 'dsh-invest/client/service';
import { useDataset, type DatasetView } from './use-dataset.ts';
import { formatSignedPercent } from './format.ts';

export type MarketKind = 'indices' | 'fx';

interface IndexQuote {
  readonly id: string;
  readonly price: number;
  readonly changePct: number;
  readonly marketTime?: string;
}

interface IndexFrame { readonly quotes: readonly IndexQuote[] }
interface FxFrame {
  readonly date: string;
  readonly time: string;
  readonly rows: readonly { code: string; pair: string; name: string; price: number; changeBp?: number }[];
}

// 简化国界里没有独立多边形的市场仍须可定位。欧元区用法兰克福作为代表点。
const anchors = {
  HKG: { lon: 114.17, lat: 22.32, zh: '香港', en: 'Hong Kong' },
  SGP: { lon: 103.85, lat: 1.29, zh: '新加坡', en: 'Singapore' },
  MAC: { lon: 113.54, lat: 22.2, zh: '澳门', en: 'Macao' },
  EUR: { lon: 8.68, lat: 50.11, zh: '欧元区', en: 'Euro area' },
};

export interface MarketQuote {
  readonly anchor?: (typeof anchors)[keyof typeof anchors];
  readonly description?: string;
  readonly id: string;
  readonly country: string | null;
  readonly name: string;
  readonly price: string;
  readonly delta: number | null;
  readonly movement: string;
  readonly time: string;
  readonly source: string;
  readonly stale: boolean;
}

export interface MarketBook {
  readonly kind: MarketKind;
  readonly rows: readonly MarketQuote[];
  readonly loading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

const indices: Record<string, [string | null, string, string]> = {
  sse: ['CHN', '上证指数', 'Shanghai Composite'],
  hsi: ['HKG', '恒生指数', 'Hang Seng'],
  hscei: ['HKG', '恒生国企指数', 'Hang Seng China Enterprises'],
  nikkei: ['JPN', '日经 225', 'Nikkei 225'],
  kospi: ['KOR', '韩国综合指数', 'KOSPI'],
  ftse: ['GBR', '富时 100', 'FTSE 100'],
  dax: ['DEU', '德国 DAX', 'DAX'],
  cac: ['FRA', '法国 CAC 40', 'CAC 40'],
  sp500: ['USA', '标普 500', 'S&P 500'],
  nasdaq: ['USA', '纳斯达克综合', 'Nasdaq Composite'],
  dji: ['USA', '道琼斯工业平均', 'Dow Jones'],
  brent: [null, '布伦特原油', 'Brent crude'],
  newYorkGold: [null, '纽约黄金', 'New York gold'],
};

// 仅作为地图锚点。欧元用法兰克福所在国定位，不为每个成员国重复报价。
const fxAnchors: Record<string, string> = {
  USD: 'USA', EUR: 'DEU', JPY: 'JPN', GBP: 'GBR', AUD: 'AUS', NZD: 'NZL', HKD: 'HKG',
  SGD: 'SGP', CHF: 'CHE', CAD: 'CAN', MOP: 'MAC', MYR: 'MYS', RUB: 'RUS', ZAR: 'ZAF',
  KRW: 'KOR', AED: 'ARE', SAR: 'SAU', HUF: 'HUN', PLN: 'POL', DKK: 'DNK', SEK: 'SWE',
  NOK: 'NOR', TRY: 'TUR', MXN: 'MEX', THB: 'THA', KZT: 'KAZ', IDR: 'IDN', BRL: 'BRA',
};

const fxPoints: Record<string, MarketQuote['anchor']> = {
  EUR: anchors.EUR, HKD: anchors.HKG, SGD: anchors.SGP, MOP: anchors.MAC,
};

function sourceName(source: string | undefined, locale: LocaleId) {
  switch (source?.split(':')[0]) {
    case 'sina': return locale === 'zh' ? '新浪财经' : 'Sina Finance';
    case 'eastmoney': return locale === 'zh' ? '东方财富' : 'Eastmoney';
    case 'tencent': return locale === 'zh' ? '腾讯财经' : 'Tencent Finance';
    default: return source ?? '';
  }
}

export function indexRows(world: DatasetView<IndexFrame>, global: DatasetView<IndexFrame>, locale: LocaleId) {
  const prices = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const quotes = new Map<string, MarketQuote>();
  for (const frame of [world, global]) {
    for (const quote of frame.value?.quotes ?? []) {
      const id = quote.id === 'hangSeng' ? 'hsi' : quote.id;
      const spec = indices[id];
      if (!spec || !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.changePct)) continue;
      if (quotes.has(id) && (!quotes.get(id)?.stale || frame.stale)) continue;
      quotes.set(id, {
        id, country: spec[0], anchor: spec[0] === 'HKG' ? anchors.HKG : undefined,
        name: locale === 'zh' ? spec[1] : spec[2],
        price: prices.format(quote.price), delta: quote.changePct, movement: formatSignedPercent(quote.changePct, locale),
        time: quote.marketTime ?? '', source: sourceName(frame.source, locale), stale: frame.stale,
      });
    }
  }
  return Object.keys(indices).flatMap(id => quotes.get(id) ?? []);
}

export function fxRows(frame: DatasetView<FxFrame>, locale: LocaleId): MarketQuote[] {
  const payload = frame.value;
  if (!payload) return [];
  const prices = new Intl.NumberFormat(locale, { minimumFractionDigits: 4, maximumFractionDigits: 6 });
  // 直接使用上游的货币对方向和报价数量（例如 100JPY/CNY、CNY/KRW），不从基点倒推百分比。
  return payload.rows.filter(row => Number.isFinite(row.price) && row.price > 0).map(row => {
    const delta = typeof row.changeBp === 'number' && Number.isFinite(row.changeBp) ? row.changeBp : null;
    return {
      id: row.code, country: fxAnchors[row.code] ?? null, name: row.pair,
      anchor: fxPoints[row.code],
      description: locale === 'zh' ? row.name : undefined, price: prices.format(row.price), delta,
      movement: delta === null ? '—' : `${delta > 0 ? '+' : ''}${delta} bp`,
      time: `${payload.date} ${payload.time}`, source: locale === 'zh' ? '中国货币网' : 'ChinaMoney', stale: frame.stale,
    };
  });
}

export function useMarkets(data: InvestDataApi, locale: LocaleId, enabled: boolean) {
  const world = useDataset<IndexFrame>(data, 'market:world-indices', {}, { enabled, scene: true });
  const global = useDataset<IndexFrame>(data, 'market:global', {}, { enabled, scene: true });
  const fx = useDataset<FxFrame>(data, 'chinamoney:ccpr', {}, { enabled, timeoutMs: 25_000 });
  return useMemo<Record<MarketKind, MarketBook>>(() => ({
    indices: {
      kind: 'indices', rows: indexRows(world, global, locale),
      loading: world.status === 'loading' || global.status === 'loading',
      failed: world.status === 'error' || global.status === 'error',
      retry: () => { world.retry(); global.retry(); },
    },
    fx: {
      kind: 'fx', rows: fxRows(fx, locale), loading: fx.status === 'loading',
      failed: fx.status === 'error', retry: fx.retry,
    },
  }), [world, global, fx, locale]);
}
