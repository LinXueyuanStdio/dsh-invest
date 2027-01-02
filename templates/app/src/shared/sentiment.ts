// 场景由应用命名，数据由工作台内置的 Alternative.me 插件提供。
export const sceneId = '__slug__:sentiment';
export const sourceId = 'alternative-me:fear-greed';
export const title = { zh: '加密恐慌贪婪指数', en: 'Crypto Fear & Greed Index' };
export const ranges = ['7', '30', '90'] as const;
export type Range = typeof ranges[number];

export interface Point {
  date: string;
  value: number;
  classification: string;
}

// points 按 UTC 日期升序排列。合法空表也能通过，缺失字段或乱序则拒绝。
export function isSeries(data: unknown): data is { points: Point[] } {
  if (!data || typeof data !== 'object' || !('points' in data) || !Array.isArray(data.points)) return false;
  let previous = '';
  for (const item of data.points) {
    if (!item || typeof item.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)
      || !Number.isFinite(Date.parse(item.date)) || new Date(item.date).toISOString().slice(0, 10) !== item.date
      || item.date <= previous || !Number.isFinite(item.value) || item.value < 0 || item.value > 100
      || typeof item.classification !== 'string' || !item.classification.trim()) return false;
    previous = item.date;
  }
  return true;
}
