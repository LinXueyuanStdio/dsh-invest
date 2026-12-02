/**
 * 偏好的运行时单一真源(双半共享)。
 *
 * host 的 schemastery 字段名只能逐个写出来,所以「与客户端字段一致」不靠眼睛,
 * 靠 `tests/host/config.spec.ts` 逐项比对。刷新只有一个 `refreshSec`(默认 5)。
 *
 * 资产页订阅组合视图（mux `portfolios` kind），这个值是**宿主重读上游的周期**：
 * 标记价与未实现盈亏按行情变化，不会产生写入事件，只能按这一拍取回。
 * 页面侧没有自己的定时器。
 *
 * @module dsh-invest-asset/shared/prefs
 */

/** 资产页的两个切片维度。 */
export type AssetSlice = 'account' | 'strategy';

/** 排版密度。 */
export type AssetDensity = 'compact' | 'comfortable';

/** 偏好。 */
export interface AssetPrefs {
  readonly refreshSec: number;
  readonly density: AssetDensity;
  readonly defaultSlice: AssetSlice;
  readonly showReconciliation: boolean;
}

/** 字段名与顺序。 */
export const PREF_FIELDS = ['refreshSec', 'density', 'defaultSlice', 'showReconciliation'] as const;

/** 默认值。 */
export const DEFAULT_PREFS: AssetPrefs = {
  refreshSec: 5,
  density: 'comfortable',
  defaultSlice: 'account',
  showReconciliation: true,
};

/** 刷新间隔的上下限。 */
export const REFRESH_SEC_MIN = 1;
export const REFRESH_SEC_MAX = 300;
