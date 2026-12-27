/** 每个自选作用域分别保存一份简报与一组组合规则。 */
export type InsightKind = 'brief' | 'moves';
export const METRICS = ['gain', 'loss', 'range', 'swing', 'volume'] as const;
export type Metric = typeof METRICS[number];
export interface InsightSettings {
  groupId: string;
  enabled: boolean;
  locale: 'zh' | 'en';
  time: string;
  weekdays: boolean;
  ai: boolean;
  every: number;
  cooldown: number;
  combine: 'all' | 'any';
  limits: Partial<Record<Metric, number>>;
}

export const DEFAULT_INSIGHTS: InsightSettings = {
  groupId: '', enabled: false, locale: 'zh', time: '15:15', weekdays: true, ai: true,
  every: 5, cooldown: 30, combine: 'any', limits: { gain: 5, loss: 5 },
};

export interface InsightReport {
  at: number;
  title: string;
  body: string;
  model?: string;
  aiUnavailable?: boolean;
  matched: number;
  delivered: boolean;
}

export interface InsightView {
  groups: Array<{ id: string; name: string }>;
  settings: InsightSettings;
  next?: number;
  scheduler: boolean;
  model?: string;
  last?: InsightReport;
  history: InsightReport[];
}
