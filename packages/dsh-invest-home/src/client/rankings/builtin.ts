/**
 * 首页自己挂的两组榜：同花顺人气（A 股）与四家期货交易所。
 *
 * 期货四家都是 host-only，没有客户端半；这里只声明 dataset、列与涨跌换算，
 * 不写交易所协议。等其中一家有客户端半，把这段目录迁过去即可。
 *
 * @module dsh-invest-home/client/rankings/builtin
 */

import type { RankingEntry, RankingPanelComponent, RankingPanelProps } from './types.ts';

/** 一条内置榜。 */
export interface HomeRankingBuiltin {
  readonly entry: RankingEntry;
  readonly component: RankingPanelComponent;
}

function panelFor(entry: RankingEntry): RankingPanelComponent {
  return Object.assign(
    (props: RankingPanelProps) => props.renderDefault(),
    { ranking: entry },
  );
}

function numberAt(row: Readonly<Record<string, unknown>>, key: string): number | undefined {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

const THS_HOT: RankingEntry = {
  id: 'dsh-invest-home:ths-hot',
  label: { zh: '人气', en: 'Popular' },
  order: 20,
  category: 'a-share',
  dataset: { id: 'ths:hot-list', params: { limit: 100, period: 'day' } },
  itemsPath: 'items',
  row: {
    idPath: 'ticker',
    namePath: 'name',
    codePath: 'ticker',
    subtitlePath: 'reason',
  },
  columns: [
    { key: 'rankChange', label: { zh: '名次变化', en: 'Rank change' }, path: 'rankChange', kind: 'delta', tier: 'secondary' },
    { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
  ],
};

const FUTURES: readonly { id: string; label: { zh: string; en: string }; order: number; dataset: string }[] = [
  { id: 'dsh-invest-home:futures-cffex', label: { zh: '中金所', en: 'CFFEX' }, order: 10, dataset: 'cffex:futures-daily' },
  { id: 'dsh-invest-home:futures-shfe', label: { zh: '上期所', en: 'SHFE' }, order: 20, dataset: 'shfe:futures-daily' },
  { id: 'dsh-invest-home:futures-czce', label: { zh: '郑商所', en: 'CZCE' }, order: 30, dataset: 'czce:futures-daily' },
  { id: 'dsh-invest-home:futures-ine', label: { zh: '能源中心', en: 'INE' }, order: 40, dataset: 'ine:futures-daily' },
];

function futuresEntry(one: (typeof FUTURES)[number]): RankingEntry {
  return {
    id: one.id,
    label: one.label,
    order: one.order,
    category: 'futures',
    dataset: { id: one.dataset, params: { limit: 4000 } },
    itemsPath: 'rows',
    row: {
      idPath: 'symbol',
      namePath: 'symbol',
      codePath: 'product',
      subtitlePath: 'deliveryMonth',
    },
    columns: [
      { key: 'close', label: { zh: '收盘', en: 'Close' }, path: 'close', kind: 'price', decimals: 2 },
      { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' },
      { key: 'volume', label: { zh: '成交量', en: 'Volume' }, path: 'volume', kind: 'integer', tier: 'secondary' },
      { key: 'openInterest', label: { zh: '持仓', en: 'OI' }, path: 'openInterest', kind: 'integer', tier: 'tertiary' },
    ],
    sort: { by: 'changePct', dir: 'desc' },
    normalize: (row) => {
      const close = numberAt(row, 'close') ?? numberAt(row, 'settle');
      const previous = numberAt(row, 'prevSettle');
      const changePct = close !== undefined && previous !== undefined && previous !== 0
        ? (close / previous - 1) * 100
        : null;
      return {
        ...row,
        ...(close === undefined ? {} : { close }),
        changePct,
      };
    },
  };
}

const BUILTINS: readonly HomeRankingBuiltin[] = [
  { entry: THS_HOT, component: panelFor(THS_HOT) },
  ...FUTURES.map((one) => {
    const entry = futuresEntry(one);
    return { entry, component: panelFor(entry) };
  }),
];

/**
 * 首页内置榜。
 * @returns 条目与面板组件。
 */
export function homeRankingBuiltins(): readonly HomeRankingBuiltin[] {
  return BUILTINS;
}
