/**
 * 在任意页面里打开核心自己的标的搜索弹窗，并等用户选一行。
 *
 * 与图表的 `openSymbolSearch` 复用同一个 `createSymbolSearch` 弹窗，区别只在
 * 数据源和结果去向：这里按调用方给的 venue 读 `/catalog/search`，选中后把 ticker
 * 交回 Promise，不改当前图表标的。弹窗仍然挂到 `document.body`（页面/侧栏都可能
 * 带 `container-type`，会变成 fixed 后代的包含块）。
 *
 * @module dsh-invest/client/symbol-picker
 */

import type { SymbolRow } from './chart/symbol-search/model.ts';
import { createSymbolSearch } from './chart/symbol-search/dialog.ts';
import { reportToHost } from './diagnostics.ts';
import type { Translate } from './i18n.ts';
import { withSessionHeader } from './session.ts';

/** 一次选择需要的上下文。 */
export interface SymbolPickerOptions {
  /** 只读这个市场（executor 的 pluginId / venue id）。 */
  readonly venue: string;
  /** 当前标的；弹窗会标出这一行。 */
  readonly current?: string;
  /** 票据品种：用来把行分到 加密/期货/股票 页签。 */
  readonly kind?: string;
  /** 当前语言的翻译函数。 */
  readonly t: Translate;
  /** 可注入的 fetch（测试用）。 */
  readonly fetch?: typeof fetch;
}

/** catalog 行：只取展示需要的字段。 */
function rowsOf(value: unknown): readonly Record<string, unknown>[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
  const rows = (value as { rows?: unknown }).rows;
  if (Array.isArray(rows)) return rows.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row));
  const symbols = (value as { symbols?: unknown }).symbols;
  return Array.isArray(symbols)
    ? symbols.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object' && !Array.isArray(row))
    : [];
}

/** 行类型：票据品种 → 弹窗页签类型。 */
function rowTypeOf(kind: string | undefined): string {
  if (kind === 'perp') return 'futures';
  if (kind === 'spot') return 'crypto';
  if (kind === 'hk' || kind === 'ashare') return 'stock';
  if (kind === 'prediction') return 'prediction';
  return '';
}

/** 一次目录查询最多取多少行；宿主上限是 2000。 */
const PAGE_LIMIT = 2000;

/** 最多翻多少页；40k 行足够覆盖单 venue 的目录，也挡住坏 total 的无限翻页。 */
const MAX_PAGES = 20;

/** 索引预热进度（宿主 `/catalog/*` 的 warming 切面）。 */
interface CatalogWarming {
  readonly running: boolean;
  readonly done: number;
  readonly total: number;
}

/** 一次目录读取的结果：行 + 可选的预热状态。 */
interface CatalogSnapshot {
  readonly rows: readonly SymbolRow[];
  readonly warming?: CatalogWarming;
}

/**
 * 把 wire 上的 warming 收窄成弹窗需要的形状。
 * @param value - `/catalog/search` 或 `/catalog/status` 的 warming 字段。
 * @returns 可用的进度；形状不对时 undefined。
 */
function warmingOf(value: unknown): CatalogWarming | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  if (typeof row['running'] !== 'boolean') return undefined;
  return {
    running: row['running'],
    done: typeof row['done'] === 'number' ? row['done'] : 0,
    total: typeof row['total'] === 'number' ? row['total'] : 0,
  };
}

/**
 * 目录行 → 弹窗行。票据只有一个 venue，所以 provider 固定是它。
 * @param options - 市场与品种。
 * @param row - 宿主返回的一行。
 * @returns 弹窗行；缺 ticker 时 undefined。
 */
function rowOf(options: SymbolPickerOptions, row: Record<string, unknown>): SymbolRow | undefined {
  const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
  if (ticker === '') return undefined;
  const description = typeof row['description'] === 'string'
    ? row['description']
    : typeof row['name'] === 'string' ? row['name'] : undefined;
  const kindType = rowTypeOf(options.kind);
  const type = kindType !== ''
    ? kindType
    : typeof row['market'] === 'string' ? row['market'] : '';
  return {
    ticker,
    provider: options.venue,
    ...(description === undefined ? {} : { description }),
    ...(type === '' ? {} : { type }),
  };
}

/**
 * 读一个市场的目录。先走聚合搜索（带描述），按 offset 翻完；空/失败再看该
 * venue 的 symbols。两条路都失败时抛错：弹窗要能区分「目录为空」与「读取失败」。
 * @param options - 市场、翻译与 fetch。
 * @returns 去重后的行与预热状态。
 */
async function catalogOf(options: SymbolPickerOptions): Promise<CatalogSnapshot> {
  const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
  const headers = withSessionHeader();
  let failure: unknown;
  let warming: CatalogWarming | undefined;
  const collected: SymbolRow[] = [];
  let offset = 0;
  let total = 0;
  let lastPage = '';

  for (let page = 0; page < MAX_PAGES; page += 1) {
    const params = new URLSearchParams({
      venues: options.venue,
      limit: String(PAGE_LIMIT),
      offset: String(offset),
    });
    try {
      const response = await doFetch(`/dsh-invest/catalog/search?${params.toString()}`, { headers });
      if (!response.ok) {
        failure = new Error(`目录搜索 HTTP ${response.status}`);
        break;
      }
      const body = await response.json() as Record<string, unknown>;
      const rows = rowsOf(body);
      warming = warmingOf(body['warming']) ?? warming;
      const mapped = rows.flatMap((row) => {
        const entry = rowOf(options, row);
        return entry === undefined ? [] : [entry];
      });
      const pageKey = `${rows[0]?.ticker ?? ''}:${rows[rows.length - 1]?.ticker ?? ''}:${rows.length}`;
      if (offset > 0 && pageKey === lastPage) break;
      lastPage = pageKey;
      collected.push(...mapped);
      total = typeof body['total'] === 'number' ? body['total'] : offset + rows.length;
      offset += rows.length;
      if (rows.length === 0 || offset >= total) break;
    } catch (error) {
      failure = error;
      break;
    }
  }

  if (collected.length > 0) {
    return { rows: dedupe(collected), ...(warming === undefined ? {} : { warming }) };
  }

  try {
    const response = await doFetch(`/dsh-invest/data/${encodeURIComponent(options.venue)}/symbols`, { headers });
    if (!response.ok) throw new Error(`目录读取 HTTP ${response.status}`);
    const mapped = rowsOf(await response.json()).flatMap((row) => {
      const entry = rowOf(options, row);
      return entry === undefined ? [] : [entry];
    });
    if (mapped.length === 0 && failure !== undefined) throw failure;
    return { rows: dedupe(mapped), ...(warming === undefined ? {} : { warming }) };
  } catch (error) {
    throw failure ?? error;
  }
}

/** 按 ticker 去重；保留第一次出现的描述。 */
function dedupe(rows: readonly SymbolRow[]): readonly SymbolRow[] {
  const seen = new Set<string>();
  const out: SymbolRow[] = [];
  for (const row of rows) {
    const key = row.ticker.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

/**
 * 打开弹窗并等待选择。
 * @param options - 市场、当前标的、品种与翻译。
 * @returns 选中的 ticker；取消/关闭为 undefined。
 */
export function openSymbolPicker(options: SymbolPickerOptions): Promise<string | undefined> {
  let rows: readonly SymbolRow[] = [];
  let failed = false;
  let warming: CatalogWarming | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  let search: ReturnType<typeof createSymbolSearch> | undefined;
  let closed = false;
  let settled = false;
  let resolvePick: ((value: string | undefined) => void) | undefined;
  const picked = new Promise<string | undefined>((resolve) => { resolvePick = resolve; });
  const finish = (value: string | undefined): void => {
    if (settled) return;
    settled = true;
    resolvePick?.(value);
  };
  function stopPoll(): void {
    if (poll === undefined) return;
    clearInterval(poll);
    poll = undefined;
  }
  function startPoll(): void {
    if (poll !== undefined || warming?.running !== true) return;
    const doFetch = options.fetch ?? ((input: string, init?: RequestInit) => fetch(input, init));
    poll = setInterval(() => {
      void (async () => {
        try {
          const response = await doFetch('/dsh-invest/catalog/status', { headers: withSessionHeader() });
          if (!response.ok) return;
          const body = await response.json() as Record<string, unknown>;
          if (warmingOf(body['warming'])?.running === true) return;
          stopPoll();
          await load();
        } catch {
          /* 下一拍再试 */
        }
      })();
    }, 1_500);
  }
  async function load(): Promise<void> {
    failed = false;
    try {
      const snapshot = await catalogOf(options);
      rows = snapshot.rows;
      warming = snapshot.warming;
    } catch (error) {
      failed = true;
      rows = [];
      warming = undefined;
      reportToHost('ui.symbol_picker', { message: error instanceof Error ? error.message : String(error) });
    }
    if (closed) return;
    if (warming?.running === true) startPoll();
    else stopPoll();
    search?.refresh();
  }
  const ready = load();
  /*
   * 票据的 current 是裸 ticker，行现在带 provider；把 current 补成
   * `venue:ticker` 才能命中当前行。commit 仍然交回裸 ticker，票据契约不变。
   */
  const current = options.current ?? '';
  const currentWithVenue = current === '' || current.startsWith(`${options.venue}:`)
    ? current
    : `${options.venue}:${current}`;
  search = createSymbolSearch({
    t: () => options.t,
    source: () => rows,
    ready: () => ready,
    error: () => failed,
    retry: load,
    notice: () => (warming?.running === true ? options.t('symbolSearch.indexing') : undefined),
    current: () => currentWithVenue,
    commit: (row) => row.ticker,
    compact: () => typeof window !== 'undefined' && window.innerWidth <= 560,
    onSelect: (symbol) => { finish(symbol); },
    onOpenChange: (open) => {
      if (open) {
        closed = false;
        return;
      }
      closed = true;
      stopPoll();
      finish(undefined);
    },
    warn: (message) => { reportToHost('ui.symbol_picker', { message }); },
  });
  search.open();
  return picked;
}
