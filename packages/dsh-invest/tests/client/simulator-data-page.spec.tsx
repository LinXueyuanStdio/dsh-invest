/**
 * 数据台账：真实 series → 类型×频率矩阵、缺口明细与覆盖率。
 * @module tests/client/simulator-data-page
 */

import { describe, expect, it, vi } from 'vitest';
import { SimulatorDataPage } from '../../src/client/components/simulator-data-page.tsx';
import type { DownloadsApi, InstallationView, SeriesView } from '../../src/client/downloads-api.ts';
import type { Translate } from '../../src/client/i18n.ts';
import { interpolate } from '../../src/client/i18n.ts';
import { DICT_ZH } from '../../src/client/i18nZh.ts';
import { flush, mount } from './helpers/kit.ts';

const t: Translate = (key, params) => interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

const ROW: InstallationView = {
  id: 'binance:usdm', venue: 'binance', marketType: 'usdm', state: 'incomplete', coveragePct: 50,
  symbolsTotal: 2, symbolsDone: 1, seriesTotal: 4, seriesDone: 2, bytes: 1024,
  intentCount: 1, paperExecutorId: 'paper:binance:usdm', updatedAt: 1,
};

function series(overrides: Partial<SeriesView>): SeriesView {
  return {
    seriesId: 's', venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '1h',
    parts: 1, tailRows: 1, bytes: 100, wantedBy: [],
    segments: [{ from: 0, to: 1, status: 'covered' }],
    ...overrides,
  };
}

const SERIES: readonly SeriesView[] = [
  series({ seriesId: 'a', kind: 'trade', tf: '1h', symbol: 'BTCUSDT' }),
  series({ seriesId: 'b', kind: 'trade', tf: '1h', symbol: 'ETHUSDT', segments: [{ from: 0, to: 1, status: 'missing' }] }),
  series({ seriesId: 'c', kind: 'trade', tf: '1d', symbol: 'BTCUSDT' }),
  series({ seriesId: 'd', kind: 'trade', tf: '1d', symbol: 'ETHUSDT', segments: [{ from: 0, to: 1, status: 'missing' }] }),
  series({ seriesId: 'e', kind: 'markPrice', tf: '1h', symbol: 'BTCUSDT' }),
];

function fakeApi(): DownloadsApi {
  return {
    listInstallations: async () => ({ readOnly: false, revision: 1, installations: [ROW] }),
    listSeries: async () => ({ readOnly: false, revision: 1, series: SERIES, nextCursor: null }),
    listMarkets: async () => ({ readOnly: false, revision: 1, markets: [] }),
    listSymbols: async () => ({ readOnly: false, revision: 1, symbols: [], total: 0, nextCursor: null }),
    indexMarketCoverage: async () => ({
      venue: 'binance', marketType: 'usdm', symbols: 2,
      kinds: ['trade', 'markPrice'], timeframes: ['1h', '1d'],
      overall: { done: 3, total: 8, pct: 38 },
      cells: [], gaps: [],
    }),
    getMarketCoverage: async () => ({
      venue: 'binance', marketType: 'usdm', symbols: 2,
      kinds: ['trade', 'markPrice'], timeframes: ['1h', '1d'],
      overall: { done: 3, total: 8, pct: 38 },
      cells: [
        { kind: 'trade', tf: '1h', done: 1, total: 2, bytes: 100 },
        { kind: 'trade', tf: '1d', done: 1, total: 2, bytes: 100 },
        { kind: 'markPrice', tf: '1h', done: 1, total: 2, bytes: 100 },
        { kind: 'markPrice', tf: '1d', done: 0, total: 2, bytes: 0 },
      ],
      gaps: [
        { kind: 'trade', tf: '1d', symbols: 1, segments: 0, bytes: 100 },
        { kind: 'markPrice', tf: '1d', symbols: 2, segments: 0, bytes: 0 },
      ],
    }),
  } as unknown as DownloadsApi;
}

describe('SimulatorDataPage', () => {
  it('renders the real kind×tf matrix and gap ledger', async () => {
    const view = mount(<SimulatorDataPage t={t} api={fakeApi()} row={ROW} onBack={vi.fn()} />);
    await flush(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    const text = view.container.textContent ?? '';
    expect(text).toContain('覆盖矩阵');
    expect(text).toContain('缺口明细');
    expect(text).toContain('成交');
    expect(text).toContain('标记价格');
    expect(text).toContain('1h');
    expect(text).toContain('缺口标的');
    expect(text).toContain('补齐缺口');
    // 5 series, 3 complete -> 60%
    expect(text).toContain('38%');
    // trade 1h: 1/2 done
    expect(view.container.querySelectorAll('[data-gap="trade:1d"]')).toHaveLength(1);
    view.unmount();
  });
});
