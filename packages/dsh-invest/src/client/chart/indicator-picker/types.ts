/** 指标选择器的 family；与设计稿 8 个枚举一致。 */
export type IndicatorFamily =
  | 'trend' | 'channel' | 'momentum' | 'volatility'
  | 'volume' | 'statistics' | 'cycle' | 'other';

/** native 版本的三个视图。 */
export type IndicatorTab = 'onChart' | 'popular' | 'all';

/** 一个 native 目录条目（已经补上 family / 主副图）。 */
export interface NativeEntry {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly family: IndicatorFamily;
  readonly overlay: boolean;
  readonly supported: boolean;
  readonly multiInstance: boolean;
  readonly beta?: boolean;
  readonly presentCount: number;
}

/** 分类与搜索过滤。 */
export interface NativeFilter {
  readonly tab: IndicatorTab;
  readonly query: string;
  readonly families: ReadonlySet<IndicatorFamily>;
}
