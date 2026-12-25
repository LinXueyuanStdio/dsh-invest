import { isNumber, isRecord, isText } from '../shared/scene-validate.ts';
import type { EtfHistory } from './etf-history.ts';

export const SZ_HISTORY = 'szse:etf-share-history';

type ReadHistory = (id: string, params: Record<string, unknown>, timeout: number) => Promise<Record<string, unknown> | undefined>;

/** 同月缺少的截面共用一份交易所报表。只补缺日，每个实际披露日独立落盘。
 * 先处理最新交易日以确定深市基金清单，其余月份从最早缺口开始。 */
export function shenzhenHistory(h: EtfHistory, get: ReadHistory, end: string) {
  const attempted = new Set<string>();
  let failures = 0;
  return async (targets: string[], changed?: () => void) => {
    const ranges = new Map<string, { start: string; end: string }>();
    for (const day of targets.slice().sort()) {
      if (h.szShares.has(day) || attempted.has(day)) continue;
      const month = day.slice(0, 7);
      const range = ranges.get(month);
      if (range) range.end = day;
      else ranges.set(month, { start: day, end: day });
    }
    for (const range of ranges.values()) {
      if (failures >= 2) break;
      for (const day of targets) if (day >= range.start && day <= range.end) attempted.add(day);
      const data = await get(SZ_HISTORY, range, 32_000);
      if (!isRecord(data?.days) || !isRecord(data.names)) {
        // 单月故障不影响下一月，连续失败则保留进度，避免向不可用的源重复发请求。
        failures++;
        continue;
      }
      failures = 0;
      for (const [date, values] of Object.entries(data.days)) {
        if (date < range.start || date > range.end || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isRecord(values)) continue;
        const rows = [];
        for (const [code, shares10k] of Object.entries(values)) {
          const name = data.names[code];
          if (!/^\d{6}$/.test(code) || !isText(name) || !isNumber(shares10k) || shares10k < 0) break;
          rows.push({ code, name, shares10k });
        }
        if (rows.length && rows.length === Object.keys(values).length) h.addShenzhen({ date, rows }, date === end);
      }
      changed?.();
    }
    return targets.every((date) => h.szShares.has(date));
  };
}
