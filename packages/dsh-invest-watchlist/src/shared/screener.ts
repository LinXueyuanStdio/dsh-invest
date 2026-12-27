/** 用本地目录执行的结构化筛选。定义随动态分组保存，可重复编辑和定时重跑。 */
export const SCREEN_ENGINE = { provider: 'dsh-invest-watchlist', model: 'screen_instrument' } as const;
export const SCREEN_FIELDS = ['price', 'change_pct', 'turnover', 'volume', 'market_cap', 'float_market_cap'] as const;
export const SCREEN_OPERATORS = ['>=', '<=', '>', '<', '='] as const;
export const SCREEN_MAX_RULES = 8;
export const SCREEN_MAX_ITEMS = 60;
export type ScreenField = typeof SCREEN_FIELDS[number];
export interface ScreenRule {
  field: ScreenField;
  operator: typeof SCREEN_OPERATORS[number];
  value: number;
}
export interface ScreenDefinition {
  slot: string;
  rules: ScreenRule[];
  sort: ScreenField | 'ticker';
  order: 'asc' | 'desc';
  limit: number;
}
export interface ScreenSlot {
  readonly id: string;
  readonly venue: string;
  readonly market: string;
  readonly title: { zh: string; en: string };
  readonly rows: number;
  readonly stale?: boolean;
}
export interface ScreenMatch {
  readonly ticker: string;
  readonly name?: string;
  readonly price?: number;
  readonly changePct?: number;
  readonly volume?: number;
  readonly turnover?: number;
  readonly marketCap?: number;
  readonly floatMarketCap?: number;
}

export function isScreen(input: { provider: string; model: string }): boolean {
  return input.provider === SCREEN_ENGINE.provider && input.model === SCREEN_ENGINE.model;
}

export function screenDefinition(raw: unknown): ScreenDefinition | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const screen = raw as ScreenDefinition;
  if (typeof screen.slot !== 'string' || !screen.slot || screen.slot.length > 200
    || !Array.isArray(screen.rules) || !screen.rules.length || screen.rules.length > SCREEN_MAX_RULES
    || !screen.rules.every((r: ScreenRule) => r && SCREEN_FIELDS.includes(r.field)
      && SCREEN_OPERATORS.includes(r.operator) && Number.isFinite(r.value))
    || !(screen.sort === 'ticker' || SCREEN_FIELDS.includes(screen.sort))
    || !(screen.order === 'asc' || screen.order === 'desc')
    || !Number.isInteger(screen.limit) || screen.limit < 1 || screen.limit > SCREEN_MAX_ITEMS) return undefined;
  return screen;
}

export function parseScreen(prompt: string): ScreenDefinition | undefined {
  try { return screenDefinition(JSON.parse(prompt)); } catch { return undefined; }
}
