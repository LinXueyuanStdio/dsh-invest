import type { DatasetProvider } from 'dsh-invest';
import { resolveToken } from './auth.ts';
import type { DatasetOptions } from './datasets.ts';
import { missingTokenError, TushareError } from './errors.ts';
import { createTushareClient } from './http.ts';
import { latestTradingRows } from './latest.ts';
import { optionalNumberOf } from './parse.ts';

export const BOARD_FLOW = 'tushare:board-flow';
const types = { industry: '行业', concept: '概念', region: '地域' } as const;

function boardQuery(params: unknown) {
  if (!params || typeof params !== 'object') return;
  const { boardType, period, limit = 100 } = params as Record<string, unknown>;
  if (period !== 'today' || typeof boardType !== 'string' || !Object.hasOwn(types, boardType)
    || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) return;
  return { boardType: boardType as keyof typeof types, period, limit };
}

export const supportsBoardFlow = ({ params }: { params: unknown }) => !!boardQuery(params);

/** TuShare 转发的东财日表。主力净额单位为元，净占比和涨跌幅均为百分数。 */
export function createBoardFlow(options: DatasetOptions = {}): DatasetProvider {
  const client = options.client ?? createTushareClient({ origin: options.origin });
  return {
    id: BOARD_FLOW,
    title: { zh: '板块主力资金流（东财盘后）', en: 'Board flows (Eastmoney close)' },
    description: { zh: 'TuShare 转发的行业、概念与地域日资金流，需 6000 积分', en: 'Daily board flows via TuShare (6000 points)' },
    minIntervalMs: 300_000, cacheTtlMs: 300_000,
    params: {
      boardType: { type: 'string', enum: Object.keys(types) },
      period: { type: 'string', enum: ['today'] },
      limit: { type: 'number', description: '1–100' },
    },
    classifyError: error => error instanceof TushareError && error.code !== 'bad-args' ? error.code : undefined,
    async read({ port, params, signal, workspace }) {
      const query = boardQuery(params);
      if (!query) throw new TushareError('not-covered', 'Unsupported board type or period');
      const token = await resolveToken({ ...options, workspaceRoot: workspace ?? options.workspaceRoot });
      if (!token) throw missingTokenError();
      const { boardType, period, limit } = query;
      const content_type = types[boardType];
      const table = await latestTradingRows(client, port, {
        api: 'moneyflow_ind_dc', token, signal, params: { content_type }, now: options.now,
      });
      const day = table.rows[0]?.trade_date;
      if (typeof day !== 'string' || !/^\d{8}$/.test(day)) throw new TushareError('not-covered', 'No board data');
      const rows = table.rows.flatMap(row => {
        if (row.trade_date !== day || row.content_type !== content_type || typeof row.ts_code !== 'string'
          || !row.ts_code.trim() || typeof row.name !== 'string' || !row.name.trim()) return [];
        const changePct = optionalNumberOf(row.pct_change, 'pct_change');
        const mainNet = optionalNumberOf(row.net_amount, 'net_amount');
        const mainPct = optionalNumberOf(row.net_amount_rate, 'net_amount_rate');
        if (mainNet === undefined || changePct === undefined) return [];
        return [{ code: row.ts_code.replace(/\.DC$/i, ''), name: row.name, changePct, mainNet, mainPct }];
      }).sort((a, b) => b.mainNet - a.mainNet).slice(0, limit);
      if (!rows.length) throw new TushareError('not-covered', 'No matching board flows');
      return { boardType, period, tradeDate: day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6), rows };
    },
  };
}
