import { describe, expect, test, vi } from 'vitest';
import type { DetailPorts } from 'dsh-invest';
import { findLastPage, parseTickPage, tickDayOf, tickTimeOf } from '../src/host/ticks.ts';

/** 造一个只认 `p=` 的替身出站面；`pages` 里没有的页号回空 body（上游就是这么表示末页之后的）。 */
function ports(pages: Record<number, string>): DetailPorts & { readonly fetchJson: ReturnType<typeof vi.fn> } {
  const fetchJson = vi.fn(async (url: string) => {
    const page = Number(/[?&]p=(\d+)/.exec(url)?.[1] ?? '0');
    return { status: 200, body: pages[page] ?? '' };
  });
  return { fetchJson, now: Date.now, warn: () => {} } as unknown as DetailPorts & {
    readonly fetchJson: ReturnType<typeof vi.fn>;
  };
}

/** 按腾讯的写法包一页。 */
function envelope(symbol: string, page: number, records: readonly string[]): string {
  return `v_detail_data_${symbol}=[${page},"${records.join('|')}"]`;
}

const RECORDS = [
  '0/09:25:00/1470.00/-2.00/555/81585000/S',
  '1/09:30:00/1469.15/-0.85/3/440805/S',
  '2/09:30:03/1465.00/-4.15/166/24348607/B',
  '3/09:30:06/1465.00/0.00/156/22845504/M',
];

describe('腾讯逐笔解析', () => {
  test('七段按序号/时刻/价/量/额/方向读出来，M 没有方向', () => {
    const page = parseTickPage(envelope('sh600519', 0, RECORDS), 'sh600519');
    expect(page?.page).toBe(0);
    expect(page?.ticks.map((one) => one.seq)).toEqual([0, 1, 2, 3]);
    expect(page?.ticks[2]).toMatchObject({ clock: '09:30:03', price: 1465, volume: 166, amount: 24_348_607, side: 'buy' });
    expect(page?.ticks[3]?.side).toBeUndefined();
    expect(page?.ticks[0]?.side).toBe('sell');
  });

  test('空 body 与空页面都表示末页之后', () => {
    expect(parseTickPage('', 'sh600519')).toBeUndefined();
    expect(parseTickPage('   ', 'sh600519')).toBeUndefined();
    expect(parseTickPage(envelope('sh600519', 7, []), 'sh600519')).toBeUndefined();
  });

  test('格式变了要抛，不是静默返回空', () => {
    expect(() => parseTickPage('v_detail_data_sh600519=[0,', 'sh600519')).toThrow(/预期格式/);
    // 变量名对不上（拿到别的标的）也算格式问题。
    expect(() => parseTickPage(envelope('sz000001', 0, RECORDS), 'sh600519')).toThrow(/预期格式/);
    expect(() => parseTickPage(envelope('sh600519', 0, ['0/09:25:00/1470.00/-2.00/555/S']), 'sh600519')).toThrow(/7 段/);
    expect(() => parseTickPage(envelope('sh600519', 0, ['0/9:25/1470.00/0/1/1/S']), 'sh600519')).toThrow(/认不出/);
    expect(() => parseTickPage(envelope('sh600519', 0, ['0/09:25:00/1470.00/0/1/1/X']), 'sh600519')).toThrow(/认不出/);
  });

  test('日期来自快照，时刻按上海固定 +08:00 拼', () => {
    const timestamp = Date.parse('2026-11-26T04:00:00Z');
    expect(tickDayOf(timestamp)).toBe('2026-11-26');
    expect(tickTimeOf('2026-11-26', '09:30:03')).toBe(Date.parse('2026-11-26T09:30:03+08:00'));
  });
});

describe('腾讯逐笔翻页', () => {
  test('末页靠倍增 + 折半找出来，页数少时不多打', async () => {
    // 3 页：0、1、2 有数据，3 之后空。
    const page = ports({
      0: envelope('sh600519', 0, RECORDS),
      1: envelope('sh600519', 1, RECORDS),
      2: envelope('sh600519', 2, RECORDS),
    });
    expect(await findLastPage(page, 'sh600519')).toBe(2);
    // 倍增(1,2,4) + 折半(3) —— 页号单调，所以 4 空就够定界。
    expect(page.fetchJson).toHaveBeenCalledTimes(5);
  });

  test('第 0 页就空时返回 undefined（当日还没成交），不当作错误', async () => {
    const page = ports({});
    expect(await findLastPage(page, 'sh600519')).toBeUndefined();
    expect(page.fetchJson).toHaveBeenCalledTimes(1);
  });

  test('页号回报对不上时抛错（上游跳页会让序号凭空断掉）', async () => {
    const page = ports({ 0: envelope('sh600519', 5, RECORDS) });
    await expect(findLastPage(page, 'sh600519')).rejects.toThrow(/回报的页号/);
  });
});
