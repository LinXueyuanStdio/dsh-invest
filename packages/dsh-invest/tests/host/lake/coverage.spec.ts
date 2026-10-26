import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { coverageOf } from '../../../src/host/lake/coverage.ts';
import { isExpectedOpen, readCalendar } from '../../../src/host/lake/calendar.ts';
import { partName, seriesDir, tailPath } from '../../../src/host/lake/paths.ts';
import { appendTail } from '../../../src/host/lake/tail.ts';
import { bar, type SeriesKey } from '../../../src/host/lake/types.ts';

const key: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function makeRoot(): Promise<void> {
  root = await mkdtemp(join(tmpdir(), 'lake-cov-'));
  await mkdir(seriesDir(root, key), { recursive: true });
}

describe('lake coverage and calendar', () => {
  it('没有 part 也没有 tail ⇒ undefined', async () => {
    await makeRoot();
    expect(await coverageOf(root, key)).toBeUndefined();
  });

  it('只有 tail', async () => {
    await makeRoot();
    await appendTail(tailPath(root, key), [bar(1000, 1, 1, 1, 1), bar(2000, 1, 1, 1, 1)]);
    const coverage = await coverageOf(root, key);
    expect(coverage?.firstTs).toBe(1000);
    expect(coverage?.lastTs).toBe(2000);
    expect(coverage?.parts).toBe(0);
    expect(coverage?.tailRows).toBe(2);
  });

  it('part 与 tail 合并，bytes 求和', async () => {
    await makeRoot();
    const dir = seriesDir(root, key);
    await writeFile(join(dir, partName(1_577_836_800_000, 1_583_020_800_000, 'aaaaaaaa')), 'x'.repeat(10));
    await writeFile(join(dir, partName(1_609_459_200_000, 1_614_556_800_000, 'bbbbbbbb')), 'x'.repeat(20));
    await appendTail(tailPath(root, key), [bar(1_614_643_200_000, 1, 1, 1, 1)]);
    const coverage = await coverageOf(root, key);
    expect(coverage?.firstTs).toBe(1_577_836_800_000);
    expect(coverage?.lastTs).toBe(1_614_643_200_000);
    expect(coverage?.parts).toBe(2);
    expect(coverage?.bytes).toBeGreaterThanOrEqual(31);
  });

  it('日历缺失 ⇒ alwaysOpen；holidays 命中不开', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-cal-'));
    const cal = await readCalendar(root, 'binance');
    expect(cal.alwaysOpen).toBe(true);
    expect(isExpectedOpen(cal, Date.UTC(2026, 9, 26))).toBe(true);

    await mkdir(join(root, '_meta', 'calendars'), { recursive: true });
    await writeFile(join(root, '_meta', 'calendars', 'binance.json'), JSON.stringify({
      alwaysOpen: false, holidays: ['2026-10-26'],
    }));
    const closed = await readCalendar(root, 'binance');
    expect(closed.alwaysOpen).toBe(false);
    expect(isExpectedOpen(closed, Date.UTC(2026, 9, 26))).toBe(false);
    expect(isExpectedOpen(closed, Date.UTC(2026, 9, 27))).toBe(true);
  });
});
