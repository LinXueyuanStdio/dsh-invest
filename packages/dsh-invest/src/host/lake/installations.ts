/**
 * 安装状态读模型。
 *
 * 产品页的首屏单位是 venue × marketType，不是 Intent × series。旧路径为了画 5 张卡
 * 要解析上万条覆盖段（实测 6s+），这里直接读缓存里的 series_state 水位，按市场聚合
 * 成几行；精确的缺口/标的明细仍由 /series、/storage 在用户展开时按需读取。
 *
 * 它不是权威：intents / settlements / series 文件才是；缓存丢了可以重建。
 *
 * @module dsh-invest/host/lake/installations
 */

import type { IntentsFile } from './intents.ts';
import { parseSeriesId } from './paths.ts';
import type { LakeRouteDeps } from './routes.ts';

/** 一个市场的安装状态。 */
export interface InstallationView {
  readonly id: string;
  readonly venue: string;
  readonly marketType: string;
  readonly state: 'installing' | 'installed' | 'incomplete' | 'failed' | 'paused';
  readonly coveragePct: number;
  readonly symbolsTotal: number;
  readonly symbolsDone: number;
  readonly seriesTotal: number;
  readonly seriesDone: number;
  readonly bytes: number;
  readonly latestAt?: number;
  readonly intentCount: number;
  readonly paperExecutorId: string;
  readonly updatedAt: number;
}

interface MarketAgg {
  readonly venue: string;
  readonly marketType: string;
  readonly symbols: Set<string>;
  readonly doneSymbols: Set<string>;
  readonly series: Set<string>;
  readonly doneSeries: Set<string>;
  bytes: number;
  latestAt: number | undefined;
}


/**
 * 从缓存水位聚合市场安装状态。
 *
 * `done` 的口径只要求该 series 有落盘水位且覆盖到最近 2 天；完整缺口由详情页的
 * `resolveCoverage` 回答。这样首屏不会为了一个百分比读上万个 part。
 *
 * 口径：
 * - **标的规模** = 市场名录（`cache.instrumentMarkets`）的标的数，不是已经下过盘的标的数；
 * - **应下载序列** = 标的 × kinds × timeframes（市场能力），覆盖率的分母；
 * - **已就绪序列** = 最近 2 天内有落盘水位的序列，覆盖率的分子。
 *
 * @param deps - 湖读取依赖（cache / market / intents）。
 * @param intents - 当前 Intent 集合。
 * @param now - 当前时间。
 * @returns 按 venue/marketType 聚合的安装状态。
 */
export function listInstallations(
  deps: Pick<LakeRouteDeps, 'cache' | 'market'>,
  intents: IntentsFile,
  settledIntentIds: ReadonlySet<string>,
  now: number,
  implementationOf?: (venue: string) => string | undefined,
): InstallationView[] {
  const catalog = new Map<string, number>();
  for (const row of deps.cache.instrumentMarkets()) catalog.set(`${row.venue}:${row.marketType}`, row.count);
  const markets = new Map<string, MarketAgg>();
  const recentFloor = now - 2 * 24 * 60 * 60 * 1_000;
  for (const state of deps.cache.allSeries()) {
    let key;
    try { key = parseSeriesId(state.seriesId); } catch { continue; }
    const id = `${key.venue}:${key.marketType}`;
    let agg = markets.get(id);
    if (agg === undefined) {
      agg = { venue: key.venue, marketType: key.marketType, symbols: new Set(), doneSymbols: new Set(), series: new Set(), doneSeries: new Set(), bytes: 0, latestAt: undefined };
      markets.set(id, agg);
    }
    agg.symbols.add(key.symbol);
    agg.series.add(state.seriesId);
    agg.bytes += Number.isFinite(state.bytes) ? state.bytes : 0;
    if (state.lastTs > 0) agg.latestAt = Math.max(agg.latestAt ?? 0, state.lastTs);
    if (state.lastTs >= recentFloor) {
      agg.doneSymbols.add(key.symbol);
      agg.doneSeries.add(state.seriesId);
    }
  }

  const grouped = new Map<string, {
    readonly venue: string;
    readonly marketType: string;
    count: number;
    settled: boolean;
    readonly symbols: Set<string>;
    readonly kinds: Set<string>;
    readonly tfs: Set<string>;
  }>();
  for (const intent of intents.intents) {
    const id = `${intent.venue}:${intent.marketType}`;
    let entry = grouped.get(id);
    if (entry === undefined) {
      entry = { venue: intent.venue, marketType: intent.marketType, count: 0, settled: false, symbols: new Set(), kinds: new Set(), tfs: new Set() };
      grouped.set(id, entry);
    }
    entry.count += 1;
    if (settledIntentIds.has(intent.id)) entry.settled = true;
    for (const symbol of intent.selector.symbols) entry.symbols.add(symbol);
    for (const kind of intent.kinds) entry.kinds.add(kind);
    for (const tf of intent.tfs) entry.tfs.add(tf);
  }

  const result: InstallationView[] = [];
  for (const [id, entry] of grouped) {
    const agg = markets.get(id);
    const market = deps.market(entry.venue, entry.marketType);
    // 名录还没建索引时退回 Intent 声明的标的；「标的规模」不能因为索引没跑就成了 0。
    const catalogSymbols = catalog.get(id) ?? 0;
    const symbolsTotal = catalogSymbols > 0 ? catalogSymbols : entry.symbols.size;
    const symbolsDone = agg?.doneSymbols.size ?? 0;
    const kinds = (market?.kinds.length ?? 0) > 0 ? market!.kinds.length : entry.kinds.size;
    const tfs = (market?.timeframes.length ?? 0) > 0 ? market!.timeframes.length : entry.tfs.size;
    const expectedSeries = symbolsTotal * kinds * tfs;
    // 市场能力还读不到时退回已落盘序列，至少不把「未知」写成 0 分母。
    const seriesTotal = expectedSeries > 0 ? expectedSeries : (agg?.series.size ?? 0);
    const seriesDone = agg?.doneSeries.size ?? 0;
    const coveragePct = seriesTotal === 0 ? 0 : Math.min(100, Math.floor((seriesDone / seriesTotal) * 100));
    const settled = entry.settled;
    result.push({
      id,
      venue: entry.venue,
      marketType: entry.marketType,
      state: settled ? (coveragePct >= 95 ? 'installed' : 'incomplete') : 'installing',
      coveragePct,
      symbolsTotal,
      symbolsDone,
      seriesTotal,
      seriesDone,
      bytes: agg?.bytes ?? 0,
      ...(agg?.latestAt === undefined ? {} : { latestAt: agg.latestAt }),
      intentCount: entry.count,
      paperExecutorId: implementationOf?.(entry.venue) === undefined
        ? `paper:${entry.venue}:${entry.marketType}`
        : `paper:${implementationOf(entry.venue)!}:${entry.venue}:${entry.marketType}`,
      updatedAt: now,
    });
  }
  return result.sort((left, right) => `${left.venue}:${left.marketType}`.localeCompare(`${right.venue}:${right.marketType}`));
}
