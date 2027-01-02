import { expect, it, vi } from 'vitest';
import type { HistoryQuery } from 'dsh-invest';
import { sinaManifests } from '../src/shared/manifest.ts';

const venue = sinaManifests().find(v => v.id === 'sina.index.world')!;
const history = venue.facets.history!;
const sample = '/* header */\nvar _dsh=("2026-12-30,103,102,109,107,|2026-12-29,104,101,105,102,|2026-12-30,103,102,108,106,|2026-12-31,1,9,2,3,|2027-01-01,105,104,106,105");';

function query(timeframe: HistoryQuery['series']['timeframe'] = '1d', symbol = 'DINIW'): HistoryQuery {
  return { series: { venue: venue.id, family: 'stock', symbol, timeframe },
    from: Date.UTC(2026, 11, 1), to: Date.UTC(2027, 0, 2), limit: 20 };
}

it('美元指数日线按开低高收解析，按日期去重、裁剪、拒绝倒挂报价', async () => {
  const fetchJson = vi.fn(async () => ({ status: 200, body: sample }));
  const { bars } = await history.fetch({ ...query(), to: Date.UTC(2026, 11, 31), limit: 1 }, { fetchJson });
  expect(fetchJson).toHaveBeenCalledWith(expect.stringContaining('getDayKLine?symbol=DINIW'), expect.anything());
  expect(bars).toEqual([{ eventTime: Date.UTC(2026, 11, 30), open: 103, high: 108, low: 102, close: 106 }]);
});

it('周月线按实际日线聚合，跨月的同一周不拆分', async () => {
  const port = { fetchJson: async () => ({ status: 200, body: sample }) };
  const weekly = await history.fetch(query('1w', 'diniw'), port);
  expect(weekly.bars).toEqual([{ eventTime: Date.UTC(2026, 11, 28), open: 104, high: 108, low: 101, close: 105 }]);
  expect((await history.fetch(query('1M'), port)).bars.map(b => b.close)).toEqual([106, 105]);
});

it('非美元指数和分钟线不发请求，坏响应与限流不伪装为空行情', async () => {
  const fetchJson = vi.fn(async () => ({ status: 200, body: 'var _dsh=("bad");' }));
  await expect(history.fetch(query('1d', 'EURUSD'), { fetchJson })).rejects.toThrow();
  await expect(history.fetch(query('1m'), { fetchJson })).rejects.toThrow();
  expect(fetchJson).not.toHaveBeenCalled();
  await expect(history.fetch(query(), { fetchJson })).rejects.toThrow();
  fetchJson.mockResolvedValue({ status: 429, body: '' });
  const reason = await history.fetch(query(), { fetchJson }).catch(error => history.classifyError?.(error));
  expect(reason).toBe('rate-limited');
});
