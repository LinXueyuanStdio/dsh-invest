/**
 * 动态分组的数据源类型（host/client 共用）。
 *
 * **可用数据源列表不在这里**：它来自 core 的 `ctx.invest.sources()`，host 通过
 * `/dsh-invest-watchlist/dynamic/sources` 交给弹窗。历史分组可能没有 `sources`
 * 字段；那种情况由界面显示「未选择数据源」的空态，而不是替用户猜一个默认源。
 *
 * @module dsh-invest-watchlist/shared/dynamic
 */

/** 双语文案（与 core 的 `LocalizedText` 同形，但本包对核心只有类型依赖）。 */
export interface DynamicSourceLabel {
  readonly zh: string;
  readonly en: string;
}

/**
 * 一个可筛选的数据源（来自 core registry 的投影）。
 *
 * `label` 保持**双语原样**：`/sources` 已经带了两种语言，host 折成中文会让英文界面
 * 永远显示中文。客户端按当下 locale 解析（`client/dynamic.ts` 的 `flattenLabel`）。
 */
export interface DynamicSourceInfo {
  readonly id: string;
  readonly label: DynamicSourceLabel;
  readonly description?: string;
  readonly assetClass?: string;
  readonly marketType?: string;
}

/**
 * 规整数据源列表：去重、保序；只保留 `allowed` 里出现的 id。
 * @param raw - 未校验的列表。
 * @param allowed - 允许的 id；缺省时只做字符串去重。
 * @param fallback - 空列表时的回退值；缺省是**空**（没有默认数据源）。
 * @returns 规整后的列表；可能为空。
 */
export function normalizeDynamicSources(
  raw: unknown,
  allowed?: readonly string[],
  fallback: readonly string[] = [],
): string[] {
  const allow = allowed === undefined ? undefined : new Set(allowed);
  const list = Array.isArray(raw)
    ? raw.filter((one): one is string => typeof one === 'string' && one.trim() !== '')
      .map((one) => one.trim())
      .filter((one) => allow === undefined || allow.has(one))
    : [];
  const unique = [...new Set(list)];
  return unique.length === 0 ? [...fallback] : unique;
}
