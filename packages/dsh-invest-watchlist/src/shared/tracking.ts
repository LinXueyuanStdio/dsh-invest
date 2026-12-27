/** 动态分组跟踪。排期只在当前宿主生效，不随自选文件导出。 */
export interface TrackingSettings {
  readonly frequency: 'off' | 'daily' | 'weekdays';
  readonly time: string;
  readonly notify: boolean;
}

export const DEFAULT_TRACKING: TrackingSettings = { frequency: 'off', time: '15:10', notify: false };

export interface SelectionPeriod {
  readonly id: string;
  readonly venue: string;
  readonly market?: string;
  readonly ticker: string;
  readonly name?: string;
  readonly enteredAt: number;
  readonly exitedAt?: number;
  readonly days: number;
  readonly entryPrice?: number;
  /** 在组时是最新可用报价；离组后固定为移出时的报价。 */
  readonly price?: number;
  readonly changePct?: number;
}

export interface TrackingSnapshot {
  readonly settings: TrackingSettings;
  readonly nextAt?: number;
  readonly current: readonly SelectionPeriod[];
  readonly history: readonly SelectionPeriod[];
  readonly more: boolean;
}

export function validSettings(raw: unknown): raw is TrackingSettings {
  if (typeof raw !== 'object' || raw === null) return false;
  const s = raw as Partial<TrackingSettings>;
  return (s.frequency === 'off' || s.frequency === 'daily' || s.frequency === 'weekdays')
    && typeof s.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)
    && typeof s.notify === 'boolean';
}
