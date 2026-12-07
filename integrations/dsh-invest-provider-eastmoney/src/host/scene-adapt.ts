/**
 * 东财 dataset → 详情页场景的载荷映射。
 *
 * 场景契约归应用所有；东财的 `stock-ownership` 是一个五段 bundle，股东户数段
 * 有第二源，所以绑定只把这一段挑出来。
 *
 * @module dsh-invest-provider-eastmoney/host/scene-adapt
 */

/** 一行股东户数。 */
export interface HolderCountSceneRow {
  readonly date: string;
  readonly holderNum: number;
  readonly changeRatio?: number;
}

/**
 * `eastmoney:stock-ownership` → `instrument:shareholder-count`。
 * @param data - dataset 载荷。
 * @returns 场景载荷；缺段时给空表。
 */
export function toHolderCountScene(data: unknown): { ticker: string; rows: HolderCountSceneRow[] } {
  const payload = (data ?? {}) as {
    readonly ticker?: unknown;
    readonly sections?: { readonly holders?: { readonly rows?: unknown } };
  };
  const ticker = typeof payload.ticker === 'string' ? payload.ticker : '';
  const raw = payload.sections?.holders?.rows;
  const rows: HolderCountSceneRow[] = [];
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) continue;
      const one = row as Record<string, unknown>;
      const date = typeof one['date'] === 'string' ? one['date'].trim() : '';
      const holderNum = one['holderNum'];
      if (date === '' || typeof holderNum !== 'number' || !Number.isFinite(holderNum)) continue;
      const changeRatio = one['changeRatio'];
      rows.push({
        date,
        holderNum,
        ...(typeof changeRatio === 'number' && Number.isFinite(changeRatio) ? { changeRatio } : {}),
      });
    }
  }
  return { ticker, rows };
}
