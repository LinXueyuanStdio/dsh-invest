/**
 * 图库的双半共享类型。
 *
 * 放在 shared 而不是 host：客户端的标签条要渲染这些摘要，而 host 侧类型带着
 * `node:fs` 的依赖 —— 让浏览器半 import host 会把文件系统拖进 bundle。
 *
 * @module dsh-invest/shared/charts
 */

/** 列表里一张图的摘要。`broken` 的图也必须在列表里（否则用户看不见也删不掉）。 */
export interface ChartSummary {
  slug: string;
  name: string;
  symbol: string;
  timeframe: string;
  revision: number;
  /** `chart.json` 的 mtime（epoch ms）；读不到时 0。 */
  updatedAt: number;
  source: 'file' | 'backup' | 'default';
  /** 这份文件读不出来时的可读原因。 */
  broken?: string;
}

/** 一次迁移的结果。 */
export interface Migration {
  slug: string;
  from: string;
}

/** 一次列表的结果。 */
export interface ChartsList {
  charts: ChartSummary[];
  open: string[];
  active: string | null;
  /** 本次（且仅本次）取用触发了旧文件迁移。 */
  migrated?: Migration;
}

/** 标签页状态：开着哪些、当前是哪个。 */
export interface ChartIndex {
  schemaVersion: 1;
  open: string[];
  active: string | null;
}
