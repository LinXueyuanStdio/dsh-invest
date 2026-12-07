/**
 * 把 TuShare 的原始表格映射成详情页场景（财务 / 分红 / 股东户数）的载荷。
 *
 * TuShare 的列名与理杏仁完全不同（`end_date` / `total_revenue` / `cash_div_tax`），
 * 而场景契约归应用所有 —— 映射放在绑定里，dataset 保持原始表格形状。
 *
 * @module dsh-invest-provider-tushare/host/scene-adapt
 */

/** 一行上游表格。 */
type Row = Readonly<Record<string, unknown>>;

/** 取数值；认不出的写法当缺失（不编 0）。 */
function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** `20251231` → `2025-12-31`；认不出返回 undefined。 */
function day(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{4})(\d{2})(\d{2})$/u.exec(value.trim());
  return match === null ? undefined : `${match[1]}-${match[2]}-${match[3]}`;
}

/** 载荷里的行与标的。 */
function rowsOf(data: unknown): { ticker: string; rows: readonly Row[] } {
  const payload = (data ?? {}) as { ticker?: unknown; rows?: unknown };
  const ticker = typeof payload.ticker === 'string' ? payload.ticker : '';
  const rows = Array.isArray(payload.rows) ? (payload.rows as Row[]) : [];
  return {
    ticker: ticker === '' && typeof rows[0]?.['ts_code'] === 'string'
      ? (rows[0]['ts_code'] as string).split('.')[0] ?? ''
      : ticker,
    rows,
  };
}

/**
 * `tushare:financials`（利润表）→ `instrument:financials`。
 * @param data - dataset 载荷。
 * @returns 场景载荷。
 */
export function toFinancialsScene(data: unknown): { ticker: string; rows: Array<Record<string, unknown>> } {
  const { ticker, rows } = rowsOf(data);
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const period = day(row['end_date']) ?? day(row['f_ann_date']) ?? day(row['ann_date']);
    if (period === undefined) continue;
    const revenue = num(row['total_revenue']) ?? num(row['revenue']);
    const netProfit = num(row['n_income_attr_p']) ?? num(row['n_income']);
    const eps = num(row['basic_eps']);
    out.push({
      period,
      ...(revenue === undefined ? {} : { revenue }),
      ...(netProfit === undefined ? {} : { netProfit }),
      ...(eps === undefined ? {} : { eps }),
    });
  }
  return { ticker, rows: out };
}

/**
 * `tushare:dividend` → `instrument:dividend`。
 * @param data - dataset 载荷。
 * @returns 场景载荷。
 */
export function toDividendScene(data: unknown): { ticker: string; rows: Array<Record<string, unknown>> } {
  const { ticker, rows } = rowsOf(data);
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const exDate = day(row['ex_date']);
    const date = exDate ?? day(row['end_date']) ?? day(row['ann_date']);
    if (date === undefined) continue;
    const perShare = num(row['cash_div_tax']) ?? num(row['cash_div']);
    out.push({
      date,
      ...(exDate === undefined ? {} : { exDate }),
      ...(perShare === undefined ? {} : { dividendPerShare: perShare }),
    });
  }
  return { ticker, rows: out };
}


/**
 * `tushare:holder-number` → `instrument:shareholder-count`。
 *
 * 上游按公告日给户数；场景按日期升序，并算环比。缺日期/户数的行丢掉。
 * @param data - dataset 载荷。
 * @returns 场景载荷。
 */
export function toHolderCountScene(data: unknown): { ticker: string; rows: Array<Record<string, unknown>> } {
  const { ticker, rows } = rowsOf(data);
  const points: Array<{ date: string; holderNum: number }> = [];
  for (const row of rows) {
    const date = day(row['end_date']) ?? day(row['ann_date']);
    const holderNum = num(row['holder_num']);
    if (date === undefined || holderNum === undefined) continue;
    points.push({ date, holderNum });
  }
  points.sort((a, b) => a.date.localeCompare(b.date));
  return {
    ticker,
    rows: points.map((point, index) => {
      const previous = points[index - 1];
      const changeRatio = previous !== undefined && previous.holderNum > 0
        ? ((point.holderNum - previous.holderNum) / previous.holderNum) * 100
        : undefined;
      return { ...point, ...(changeRatio === undefined ? {} : { changeRatio }) };
    }),
  };
}
