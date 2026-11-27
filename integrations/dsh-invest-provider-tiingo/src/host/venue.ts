/** Tiingo history 切面：Token header → 闸 → prices → 裁窗口留尾部。 */

import type { CredentialSeam, HistoryFacet, HistoryQuery } from 'dsh-invest';
import { CREDENTIAL_ENV, TIMEFRAMES } from '../shared/descriptor.ts';
import type { TiingoAuth } from './auth.ts';
import type { TokenGate } from './gate.ts';
import { barsOf } from './parse.ts';
import { tiingoSymbolOf } from './symbol.ts';
import { pricesUrl } from './url.ts';

const DAY = 86_400_000;

/**
 * 按「接缝 → 嵌入方注入」取 Key，交给 auth 折成 header。
 *
 * 接缝自己会走工作区 `.env` → 启动环境 → 官方凭据域；取不到才回退 `q.credentials`。
 */
async function suppliedKey(
  options: { readonly credentials?: () => CredentialSeam | undefined },
  q: HistoryQuery,
): Promise<Readonly<Record<string, string>> | undefined> {
  try {
    const resolved = await options.credentials?.()?.resolve(CREDENTIAL_ENV);
    const value = resolved?.value?.trim();
    if (value !== undefined && value !== '') return { [CREDENTIAL_ENV]: value };
  } catch {
    // 凭据域坏了就退回注入值/环境变量：缺 Key 的错误由 auth 统一给出。
  }
  return q.credentials;
}

function barMsOf(timeframe: string): number {
  if (timeframe === '1d') return DAY;
  return Number(timeframe.replace('m', '')) * 60_000;
}

export function tiingoHistoryFacet(options: {
  readonly auth: TiingoAuth;
  readonly gate: TokenGate;
  /**
   * 宿主的凭据接缝（`ctx.invest.credentials`）。
   *
   * facet 的入参里没有工作区根，所以只能按接缝的默认根解析；`q.credentials`
   * 保留给嵌入方显式注入。
   */
  readonly credentials?: () => CredentialSeam | undefined;
  readonly base?: string;
  readonly now?: () => number;
}): HistoryFacet {
  const now = options.now ?? (() => Date.now());
  return {
    caps: { timeframes: [...TIMEFRAMES], pageSize: 5000, adjust: ['none'], planes: { stock: 'stock:us' } },
    async fetch(q: HistoryQuery, port) {
      const symbol = tiingoSymbolOf(q.series.symbol);
      if (symbol === undefined) throw new Error(`${q.series.symbol} 不是美股代码`);
      const timeframe = q.series.timeframe;
      if (!(TIMEFRAMES as readonly string[]).includes(timeframe)) {
        throw new Error(`tiingo 不支持周期 ${String(timeframe)}`);
      }
      const headers = options.auth.headers(await suppliedKey(options, q));
      if (headers === undefined) throw new Error('缺少 TIINGO_API_KEY：在工作区凭据或启动环境里配置');
      await options.gate.take();

      const to = Number.isFinite(q.to) ? (q.to as number) : now();
      const limit = q.limit ?? 300;
      const from = Number.isFinite(q.from) ? (q.from as number) : to - limit * barMsOf(timeframe);
      const response = await port.fetchJson(pricesUrl({
        symbol, timeframe, from, to,
        ...(options.base === undefined ? {} : { base: options.base }),
      }), { headers });
      if (response.status === 429) throw new Error('HTTP 429');
      if (response.status === 401 || response.status === 403) {
        throw new Error(`Tiingo 拒绝了这个 Key（HTTP ${response.status}）`);
      }
      if (response.status < 200 || response.status >= 300) throw new Error(`Tiingo 返回 HTTP ${response.status}`);
      const inside = barsOf(response.body, timeframe).filter((bar) => bar.eventTime >= from && bar.eventTime <= to);
      return { bars: inside.length > limit ? inside.slice(inside.length - limit) : inside };
    },
    classifyError(error) {
      if (error instanceof Error && /HTTP 429|rate-limited/.test(error.message)) return 'rate-limited';
      if (error instanceof Error && /HTTP 40[13]/.test(error.message)) return 'not-covered';
      return undefined;
    },
  };
}
