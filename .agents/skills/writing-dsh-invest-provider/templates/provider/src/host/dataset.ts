/**
 * 热度榜读取样例。注册 hotListDataset(pacedFetch)，再按 scene-binding.ts 绑定业务场景。
 * 动态首页卡片还需注册元数据和组件。接入前按全链路规范确定配额，交付前核对 D1–D9。
 */
import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';

/**
 * 本包实现并跨接口共享。按实际额度排队，响应 ctx.signal，获准后走 ctx.port.fetchJson。
 * 在释放名额前处理 429 等频控响应，进入共享冷却。拒绝或等待超限抛 code: 'rate-limited'。
 */
export type PacedFetch = (
  ctx: DatasetReadContext,
  url: string,
) => ReturnType<DatasetReadContext['port']['fetchJson']>;

interface HotRow {
  readonly ticker: string;
  readonly name: string;
  readonly changePct: number;
}

function rowsOf(body: unknown): HotRow[] {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows)) throw new Error('Invalid hot list');
  // 空榜合法，缺字段或畸形行不能伪装成空榜进入缓存。
  return rows.map((raw: unknown) => {
    if (typeof raw !== 'object' || raw === null) throw new Error('Invalid hot row');
    const row = raw as Record<string, unknown>;
    const ticker = row['code'];
    const name = row['name'];
    const changePct = row['pct'];
    if (typeof ticker !== 'string' || !ticker.trim() || typeof name !== 'string'
      || typeof changePct !== 'number' || !Number.isFinite(changePct)) {
      throw new Error('Invalid hot row');
    }
    return { ticker, name, changePct };
  });
}

/** 替换真实端点、刷新周期、参数边界与上游字段。 */
export function hotListDataset(pacedFetch: PacedFetch): DatasetProvider {
  return {
    id: '__slug__:hot-list',
    plugin: 'dsh-invest-provider-__slug__',
    title: { zh: '__display_zh__ 热度榜', en: '__display_en__ hot list' },
    description: { zh: '按成交额排序', en: 'Ranked by turnover' },
    // 单个订阅节奏与读缓存新鲜期。总配额由 pacedFetch 控制。
    minIntervalMs: 60_000,
    cacheTtlMs: 60_000,
    params: {
      market: { type: 'string', description: 'cn | hk | us' },
      limit: { type: 'number', description: '行数，1–100，缺省 20' },
    },
    async read(ctx) {
      const { market = 'cn', limit = 20 } = ctx.params;
      if (typeof market !== 'string' || !['cn', 'hk', 'us'].includes(market)
        || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw Object.assign(new Error('Invalid market or limit'), { code: 'bad-args' });
      }
      const url = `https://api.example.com/hot?market=${market}&limit=${String(limit)}`;
      const { status, body } = await pacedFetch(ctx, url);
      if (status === 429) throw Object.assign(new Error('Rate limited'), { code: 'rate-limited' });
      if (status !== 200) throw new Error(`HTTP ${status}`);
      return { market, rows: rowsOf(body) };
    },
    // Reader 识别结构化 code。仅在有额外协议错误时补 classifyError，未知值返回 undefined。
  };
}
