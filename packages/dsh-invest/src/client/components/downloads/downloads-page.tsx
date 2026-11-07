/**
 * 行情湖「下载历史数据」页壳:标题、返回、只读提示与四个面板 tab,外加任务列表。
 *
 * 它是投资策略 tab 正文里的**局部视图**,不是 shell 路由(策略 tab 只注册了
 * `page`,切路由就没有回到策略的入口)。面板内容由后续任务填进来,这一层只定
 * 页面的骨架、tab 语义与可断言的落点。
 *
 * ### 数据加载
 *
 * 一条 Intent 可能带 533 个标的,而序列行是按标的、按 `(kind,tf)` 的 —— 卡片上的
 * 进度只能从**这页真拿到的序列行**算。所以顺序是:先 `listIntents()`(只读标记与
 * 版本也在这里),再按 `intentId` 用 `limit=200` + `cursor` 翻完每条 Intent 的序列,
 * 合并后交给 `projectTasks`。不拿 Intent 自带的百分比冒充卡片进度:同一标的在两条
 * Intent 下的分母不同。
 *
 * ### 失败与空
 *
 * 读失败落到一句可重试的说明(重试点跟着失败点走,不让用户刷新页面 —— 刷新会丢
 * tab 与搜索条件);一条 Intent 都没有时落到「下载最近 90 天」模板 —— 它**打开**
 * 新建表单并预填那 90 天,提交仍由用户点。永不落进永恒的转圈。
 *
 * 单条 Intent 的序列读失败**不**把整页压成错误:其余任务照常画,上方给一条「这些
 * 卡的进度不完整」的提醒。翻页撞到上限时同理给提醒 —— 静默截断会被读成「下完了」。
 * 市场表(`listMarkets()`)读失败只挡住「新建」入口,理由与重试点同上。
 *
 * @module dsh-invest/client/components/downloads/downloads-page
 */

import { ArrowLeft } from 'lucide-react';
import { InstallationsView } from './installations-view.tsx';
import { Button, SegmentedTabs, type SegmentedTab } from '@deepseek-ai/dsh-client-ui-primitives';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  createDownloadsApi,
  DownloadsRequestError,
  type CoverageSegmentView,
  type CoverageStatus,
  type CreateDownloadInput,
  type DownloadsApi,
  type IntentView,
  type MarketView,
  type SeriesView,
  type SeriesWantView,
  type SuppressionView,
} from '../../downloads-api.ts';
import { projectTasks, type TaskView } from '../../downloads-workspace.ts';
import type { Translate } from '../../i18n.ts';
import { CoveragePanel } from './coverage-panel.tsx';
import { addDays, startOfDay } from './date-picker-dialog.tsx';
import { MarketHealthPanel } from './market-health-panel.tsx';
import { NewDownloadDialog, type NewDownloadPrefill } from './new-download-dialog.tsx';
import { StoragePanel } from './storage-panel.tsx';
import { TaskDetail } from './task-detail.tsx';
import { TaskList } from './task-list.tsx';

/** 四个面板;顺序就是 tab 的显示顺序。 */
const TABS = ['tasks', 'coverage', 'markets', 'storage'] as const;
/** 一个 tab 的 id。 */
type TabId = (typeof TABS)[number];

/** 序列行每页多少:host 的上限,也是它一次愿意算的最大页。 */
const SERIES_PAGE = 200;
/**
 * 翻页上限。
 *
 * 翻页单位是**标的**(每页最多 200 个,每个标的再乘 kind×tf 行),不是 (kind,tf) 行;
 * 50 页 = 一万个标的,远超声明过的规模。`nextCursor` 是 host 给的,客户端不能假设
 * 它一定收敛(一个坏掉的 cursor 会让循环永远转下去),所以到顶要**停下来并说出来**,
 * 不能把「只读了一部分」当成 ready 静默画出去。
 */

/** 「最近 90 天」模板的窗口。 */
const TEMPLATE_DAYS = 90;

/** 页面的加载态。 */
type LoadState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'ready';
      readonly readOnly: boolean;
      readonly intents: readonly IntentView[];
      readonly suppressions: readonly SuppressionView[];
      readonly tasks: readonly TaskView[];
      readonly cursors: Readonly<Record<string, string | null>>;
      readonly complete: ReadonlySet<string>;
      /** 序列读失败的 Intent 数：卡片保留，但进度不完整。 */
      readonly skipped: number;
      /**
       * `listMarkets()` 的结果:新建下载表单的市场下拉靠它。
       *
       * 读失败**不**把整页压成错误(任务列表不需要市场表),但「新建」入口必须停手:
       * 拿一个空市场表去开表单,等于对用户说「没有可用市场」,而真相是一次读失败。
       */
      readonly markets: readonly MarketView[];
      readonly marketsError: string | undefined;
      /**
       * 合并后的序列行(覆盖面板与详情的数据)。
       *
       * 它们已经为了算卡片进度读回来过,存下来是为了不让覆盖面板再读一遍 —— 同一份
       * 事实两个快照会让两个面板说两种话。
       */
      readonly series: readonly SeriesView[];
      /** 最近一轮轮询测出的序列完成速率（序列/分钟），按 Intent id。 */
      readonly rates: ReadonlyMap<string, number>;
    }
  | { readonly kind: 'error'; readonly message: string };

/** 下载页入参。 */
export interface DownloadsPageProps {
  readonly t: Translate;
  /**
   * 行情湖客户端;缺省由页面自己取。
   *
   * 它是测试唯一能把假 API 送进来的方式,生产路径必须自己造一个 —— 否则下载页在
   * 真实部署里永远是空的。
   */
  readonly api?: DownloadsApi;
  readonly onBack: () => void;
}

/**
 * 覆盖段的优先级(小的先赢):两条行对同一段时间给出不同说法时取更保守的那个。
 *
 * 顺序逐条照 `host/lake/coverage.ts` 的 `unknown` > `covered` > `verified-empty` >
 * `closed` > `missing`(spec §4.3)。`unknown` 排最前不是"更有数据",而是**读不出来
 * 的那一段不能被画成已覆盖**:host 判不出来时会整段回 `unknown`,客户端要是让
 * `covered` 赢,一条旧行的乐观说法就会把 host 的「不知道」盖掉,卡片进度凭空涨上去。
 * `missing` 排最后(它只是"查过的缺口",比核对过的空档弱),但它在段上仍然可见,
 * 不会因此消失。
 */
const STATUS_RANK: Readonly<Record<CoverageStatus, number>> = {
  unknown: 0,
  covered: 1,
  'verified-empty': 2,
  closed: 3,
  missing: 4,
};

/**
 * 把同一 `seriesId` 的多行合成一行。
 *
 * ### 为什么必须合成
 *
 * `GET /lake/series?intentId=` 是**按 Intent 裁剪**的:两条 Intent 要同一条序列时,
 * host 回两行,各自带着自己窗口的覆盖段与 `wantedBy:[自己]`。直接拼起来交给
 * `projectTasks`,同一条序列只会保留第一行 —— 第二条 Intent 的成员资格、它的
 * paused/blocked 事实、以及它那段窗口就全丢了(表现:follow all/rank 的卡消失或状态
 * 不对,进度只算一条 Intent 的窗口)。
 *
 * 合并口径:
 * - `wantedBy` 按 intentId 并集(每条 Intent 对一条序列只回一行,所以只是去重)。
 * - `blockedBy` 并集。
 * - `segments` 按所有端点切片,每个子区间取覆盖它的行里**优先级最高**的状态,相邻同状态
 *   再合并。
 * - `from`/`to` 取端点并集;`parts`/`tailRows`/`bytes` 取各行最大值 —— 它们是「这条序列有
 *   没有事实」的判据,不是可相加的窗口量,相加会把同一条序列算两遍。
 *
 * 只有一行时原样返回(没有需要合并的事实)。
 * @param rows - 分页读回来的序列行,可含同一 `seriesId` 的多行。
 * @returns 每个 `seriesId` 一行。
 */
export function mergeSeriesRows(rows: readonly SeriesView[]): readonly SeriesView[] {
  const groups = new Map<string, SeriesView[]>();
  for (const row of rows) {
    const group = groups.get(row.seriesId);
    if (group === undefined) groups.set(row.seriesId, [row]);
    else group.push(row);
  }
  return [...groups.values()].map((group) => (group.length === 1 ? group[0]! : mergeSeriesGroup(group)));
}

function mergeSeriesGroup(group: readonly SeriesView[]): SeriesView {
  const first = group[0]!;
  const wanted = new Map<string, SeriesWantView>();
  const blocked: string[] = [];
  const blockedSeen = new Set<string>();
  const segments: CoverageSegmentView[] = [];
  let parts = 0;
  let tailRows = 0;
  let bytes = 0;
  let firstTs: number | undefined;
  let lastTs: number | undefined;

  for (const row of group) {
    // `?intentId=` 的口径是「一条 Intent 对一条序列回一行」,所以这里只需要按 intentId
    // 去重;同一条 Intent 的窗口合并不存在需要处理的输入。
    for (const want of row.wantedBy) {
      if (!wanted.has(want.intentId)) wanted.set(want.intentId, want);
    }
    for (const intentId of row.blockedBy ?? []) {
      if (blockedSeen.has(intentId)) continue;
      blockedSeen.add(intentId);
      blocked.push(intentId);
    }
    parts = Math.max(parts, row.parts);
    tailRows = Math.max(tailRows, row.tailRows);
    bytes = Math.max(bytes, row.bytes);
    if (row.firstTs !== undefined) firstTs = firstTs === undefined ? row.firstTs : Math.min(firstTs, row.firstTs);
    if (row.lastTs !== undefined) lastTs = lastTs === undefined ? row.lastTs : Math.max(lastTs, row.lastTs);
    segments.push(...row.segments);
  }

  return {
    ...first,
    ...(firstTs === undefined ? {} : { firstTs }),
    ...(lastTs === undefined ? {} : { lastTs }),
    parts,
    tailRows,
    bytes,
    segments: mergeSegments(segments),
    wantedBy: [...wanted.values()],
    ...(blocked.length === 0 ? {} : { blockedBy: blocked }),
  };
}

/**
 * 按端点切片后逐个子区间取最高优先级状态。
 *
 * 只合并**真的被某一行覆盖**的子区间:两条行窗口之间的空档没有谁表过态,捏一个
 * `missing` 出来等于替 host 编事实。空档仍然计入进度分母(它确实没被覆盖)。
 */
function mergeSegments(segments: readonly CoverageSegmentView[]): readonly CoverageSegmentView[] {
  if (segments.length === 0) return [];
  const bounds = [...new Set(segments.flatMap((segment) => [segment.from, segment.to]))]
    .sort((left, right) => left - right);
  const merged: CoverageSegmentView[] = [];
  for (let index = 0; index < bounds.length - 1; index += 1) {
    const from = bounds[index]!;
    const to = bounds[index + 1]!;
    if (to <= from) continue;
    let best: CoverageSegmentView | undefined;
    for (const segment of segments) {
      // 端点已经切过片,所以「覆盖子区间」就是两端都包住。
      if (segment.from > from || segment.to < to) continue;
      if (best === undefined || STATUS_RANK[segment.status] < STATUS_RANK[best.status]) best = segment;
    }
    if (best === undefined) continue;
    const last = merged[merged.length - 1];
    if (last !== undefined && last.to === from && last.status === best.status && last.reason === best.reason) {
      merged[merged.length - 1] = {
        from: last.from,
        to,
        status: best.status,
        ...(best.reason === undefined ? {} : { reason: best.reason }),
      };
      continue;
    }
    merged.push({
      from,
      to,
      status: best.status,
      ...(best.reason === undefined ? {} : { reason: best.reason }),
    });
  }
  return merged;
}

/**
 * 一条 Intent 的全部序列行。
 *
 * 按 `cursor` 翻到 `nextCursor === null`;同一次翻页里同一 `seriesId` 只留第一行
 * (分页边界上的重复不该让卡片把同一条序列算两次)。**跨 Intent** 的同一序列不在这里
 * 去重 —— 它们要先合并窗口与成员,见 {@link mergeSeriesRows}。
 * @param api - 行情湖客户端。
 * @param intentId - 要拉序列的 Intent。
 * @returns 合并后的序列行与「是否被翻页上限截断」。
 */
async function firstSeriesPageOf(api: DownloadsApi, intentId: string): Promise<{ rows: readonly SeriesView[]; nextCursor: string | null }> {
  const result = await api.listSeries({ intentId, limit: SERIES_PAGE });
  return { rows: result.series, nextCursor: result.nextCursor };
}

/** 把 Intent 的 selector 收窄到「当前已加载的序列」；否则 projectTasks 会为 5224 个
 * 未加载标的也建卡，分页等于没做。 */
function taskIntentsOf(
  intents: readonly IntentView[],
  series: readonly SeriesView[],
  complete: ReadonlySet<string>,
): readonly IntentView[] {
  const loaded = new Map<string, Set<string>>();
  for (const row of series) {
    for (const want of row.wantedBy) {
      const set = loaded.get(want.intentId) ?? new Set<string>();
      set.add(row.symbol);
      loaded.set(want.intentId, set);
    }
  }
  return intents.map((intent) => {
    if (complete.has(intent.id)) return intent;
    const symbols = loaded.get(intent.id);
    return {
      ...intent,
      selector: {
        ...intent.selector,
        symbols: symbols === undefined ? [] : intent.selector.symbols.filter((symbol) => symbols.has(symbol)),
      },
    };
  });
}

/** 一次加载的全部结果;`skipped` 是给界面的提醒计数。 */
interface LoadedDownloads {
  readonly readOnly: boolean;
  readonly intents: readonly IntentView[];
  readonly suppressions: readonly SuppressionView[];
  readonly tasks: readonly TaskView[];
  readonly skipped: number;
  readonly markets: readonly MarketView[];
  readonly marketsError: string | undefined;
  readonly series: readonly SeriesView[];
  readonly cursors: Readonly<Record<string, string | null>>;
  readonly complete: ReadonlySet<string>;
}

/**
 * 读一次页面需要的全部事实。
 *
 * 单条 Intent 的序列读失败用 `allSettled` 跳过而不是整页失败:一条坏掉的 Intent 不该
 * 让另外 532 个标的一起消失。市场表同理:它只服务新建表单,读失败不该让任务卡消失。
 * @param api - 行情湖客户端。
 * @returns 只读标记、投影后的任务卡与两类提醒计数。
 */
/** 给一个读请求加上限时；超时按失败处理，页面拿到可重试的提示而不是永久转圈。 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`${label} 超时`)); }, ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

async function loadDownloads(api: DownloadsApi): Promise<LoadedDownloads> {
  // 市场和 Intent 并行读;市场表的失败（含超时）就地折成一个可说的字符串。
  const marketRead = withTimeout(api.listMarkets(), 5_000, '市场列表').then(
    (list) => ({ markets: list.markets as readonly MarketView[], error: undefined as string | undefined }),
    (error: unknown) => ({ markets: [] as readonly MarketView[], error: messageOf(error) }),
  );
  const [intents, suppressions] = await Promise.all([api.listIntents(), api.listSuppressions()]);
  /*
   * 任务列表只拉**第一页序列**。5224 个标的一次拉完是 27 次串行分页，8s 内必然
   * 超时，整条 Intent 被跳过后页面看起来就是「卡住」。第一页 200 个标足够画第一屏；
   * 其余由任务列表的「加载更多」按 cursor 续拉。
   *
   * 每条 Intent 一次序列读、并发发出；单条限时：一个超大/卡住的 Intent 只变成
   * skipped 提示，不把整页按在 loading 里。
   */
  const results = await Promise.allSettled(intents.intents.map((intent) =>
    withTimeout(firstSeriesPageOf(api, intent.id), 8_000, `序列 ${intent.id}`)));
  const rows: SeriesView[] = [];
  const cursors: Record<string, string | null> = {};
  const complete = new Set<string>();
  let skipped = 0;
  for (let index = 0; index < intents.intents.length; index += 1) {
    const intent = intents.intents[index]!;
    const result = results[index]!;
    if (result.status === 'rejected') {
      skipped += 1;
      cursors[intent.id] = null;
      continue;
    }
    rows.push(...result.value.rows);
    cursors[intent.id] = result.value.nextCursor;
    if (result.value.nextCursor === null) complete.add(intent.id);
  }
  // 每条 Intent 的行是按它自己的窗口裁过的;同一条序列的多行必须先合并,否则
  // projectTasks 会丢成员资格与另一段窗口。
  const series = mergeSeriesRows(rows);
  const { markets, error } = await marketRead;
  return {
    readOnly: intents.readOnly,
    intents: intents.intents,
    suppressions,
    tasks: projectTasks(taskIntentsOf(intents.intents, series, complete), series, suppressions),
    skipped,
    markets,
    marketsError: error,
    series,
    cursors,
    complete,
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 下载历史数据页。
 * @param props - 见 {@link DownloadsPageProps}。
 * @returns 页面。
 */
export function DownloadsPage({ t, api, onBack }: DownloadsPageProps): ReactElement {
  const [tab, setTab] = useState<TabId>('tasks');
  /*
   * 没有注入客户端时自己造一个:生产路径上没有谁来传 api,一个永远不读数据的页面
   * 等同于坏了。`globalThis.fetch` 在调用时才取,测试替身仍能整体替换。
   */
  const client = useMemo(
    () => api ?? createDownloadsApi((input, init) => globalThis.fetch(input, init)),
    [api],
  );
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const lastProgress = useRef<{ at: number; done: Map<string, number> } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  /** 当前是否有一轮 loadDownloads 在飞；轮询不能取消它。 */
  const loadInFlight = useRef(false);
  const [actionError, setActionError] = useState<string | undefined>(undefined);
  const [moreLoading, setMoreLoading] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | undefined>(undefined);
  const [coverageFocus, setCoverageFocus] = useState<{
    readonly market?: { readonly venue: string; readonly marketType: string };
    readonly seriesId?: string;
  }>({});
  const [storageFocus, setStorageFocus] = useState<{ readonly venue: string; readonly marketType: string } | undefined>(undefined);
  /** 非 undefined 表示新建表单开着;值就是它的预填。 */
  const [creating, setCreating] = useState<NewDownloadPrefill | undefined>(undefined);
  const [installations, setInstallations] = useState<readonly import('../../downloads-api.ts').InstallationView[]>([]);
  const [installLoading, setInstallLoading] = useState(true);
  const [installError, setInstallError] = useState<string | undefined>(undefined);
  const [installReadOnly, setInstallReadOnly] = useState(false);
  const [fastMarkets, setFastMarkets] = useState<readonly MarketView[]>([]);
  const [advanced, setAdvanced] = useState(false);
  const readOnly = state.kind === 'ready' && state.readOnly;
  const markets = state.kind === 'ready' ? state.markets : [];
  const marketsError = state.kind === 'ready' ? state.marketsError : undefined;
  /**
   * 有活时 5s 轮询，全部 done/paused/failed 时 30s。
   * 调度器每 60s 一拍，闲时没必要每 5s 把整页事实重读一遍。
   */
  const activeWork = state.kind === 'ready'
    && state.tasks.some((task) => task.state === 'queued' || task.state === 'running' || task.state === 'live');
  /**
   * 能不能新建:非只读、市场表已读到。
   *
   * 「还没读到」与「读失败」都算不能 —— 拿空市场表开出来的表单只会说一句
   * 「没有可用市场」,而真相是我们还不知道。页头按钮、空态模板与 `openNew` 三处
   * 用的是同一个判据,不能有哪一处只挡 readOnly。
   */
  const canCreate = state.kind === 'ready' && !readOnly && marketsError === undefined;

  const reload = useCallback((): void => { setReloadKey((count) => count + 1); }, []);

  /* 新建表单只需要市场目录；市场表 50ms 级，不应被 Intent/series 挡住。 */
  useEffect(() => {
    let cancelled = false;
    void client.listMarkets().then(
      (list) => { if (!cancelled) setFastMarkets(list.markets as readonly MarketView[]); },
      () => { if (!cancelled) setFastMarkets([]); },
    );
    return () => { cancelled = true; };
  }, [client]);

  /*
   * 首屏只读安装状态投影；旧的 Intent/series 读取仍在后台为「高级维护」准备，
   * 但不再阻塞市场卡渲染。
   */
  useEffect(() => {
    let cancelled = false;
    setInstallLoading(true);
    setInstallError(undefined);
    const read = client.listInstallations;
    if (typeof read !== 'function') {
      setInstallLoading(false);
      setInstallations([]);
      return undefined;
    }
    void read.call(client).then(
      (result) => {
        if (cancelled) return;
        setInstallations(result.installations);
        setInstallReadOnly(result.readOnly);
        setInstallLoading(false);
      },
      (error: unknown) => {
        if (cancelled) return;
        setInstallError(error instanceof Error ? error.message : String(error));
        setInstallLoading(false);
      },
    );
    return () => { cancelled = true; };
  }, [client, reloadKey]);

  /*
   * 有活时 5s 轮询，闲时 30s。慢读（市场 5s / 单序列 8s 超时）比间隔长：
   * 在飞时再 reload 会 cleanup 掉上一轮，页面永远停在 loading，所以先看 loadInFlight。
   */
  useEffect(() => {
    const timer = setInterval(() => {
      if (!loadInFlight.current && document.visibilityState === 'visible') reload();
    }, activeWork ? 5_000 : 30_000);
    return () => { clearInterval(timer); };
  }, [reload, activeWork]);

  useEffect(() => {
    if (!advanced) return undefined;
    let cancelled = false;
    // 只在还没有数据时画「读取中」:写操作后的重读若把列表卸载掉,用户会看到整页闪一下,
    // 搜索词与展开的详情也跟着丢。有旧数据就让它留到新数据到达。
    setState((current) => (current.kind === 'ready' ? current : { kind: 'loading' }));
    loadInFlight.current = true;
    void loadDownloads(client).then(
      (result) => {
        if (cancelled) return;
        const at = Date.now();
        const done = new Map(result.intents.map((intent) => [intent.id, intent.seriesDone] as const));
        const previous = lastProgress.current;
        const rates = new Map<string, number>();
        if (previous !== null) {
          const minutes = (at - previous.at) / 60_000;
          if (minutes > 0) {
            for (const [id, value] of done) {
              const before = previous.done.get(id);
              // 序列完成数只增不减；读面的抖动/删除不产生负速度。
              if (before !== undefined && value > before) rates.set(id, (value - before) / minutes);
            }
          }
        }
        lastProgress.current = { at, done };
        setState({ kind: 'ready', ...result, rates });
      },
      (error: unknown) => { if (!cancelled) setState({ kind: 'error', message: messageOf(error) }); },
    ).finally(() => { if (!cancelled) loadInFlight.current = false; });
    return () => { cancelled = true; };
  }, [advanced, client, reloadKey]);

  /**
   * 跑一个写入口,失败折成一句可读的话,成功与否都重读事实。
   *
   * 不乐观改写本地状态:暂停/重试的结果由 host 投影,客户端猜一个只会让卡片先对后错。
   */
  const act = useCallback((run: (target: DownloadsApi) => Promise<unknown>): Promise<boolean> => {
    return (async () => {
      try {
        await run(client);
        setActionError(undefined);
        return true;
      } catch (error) {
        setActionError(
          error instanceof DownloadsRequestError && error.readOnly
            ? t('downloads.readonly')
            : t('downloads.actionError', { message: messageOf(error) }),
        );
        return false;
      } finally {
        reload();
      }
    })();
  }, [client, reload, t]);

  /**
   * 一张卡的动作一次作用于它的全部成员 Intent:顺序发、一次重读。
   *
   * 并发发 N 个写会有 N 次重读与 N 个错误竞态;第一条失败后仍继续发完(一条卡住的
   * Intent 不该让另一条也没救),但**第一条错误要留住** —— 后面的成功不能把已经发生的
   * 失败抹掉。
   */
  const writeAll = useCallback((
    intentIds: readonly string[],
    one: (target: DownloadsApi, intentId: string) => Promise<unknown>,
  ): Promise<boolean> => {
    return act(async (target) => {
      let firstError: unknown;
      for (const intentId of intentIds) {
        try {
          await one(target, intentId);
        } catch (error) {
          if (firstError === undefined) firstError = error;
        }
      }
      if (firstError !== undefined) throw firstError;
    });
  }, [act]);

  /**
   * 新建入口:一个对话框,不是一次写。
   *
   * 空态模板只是把对话框**预填**成近 90 天(起点 preset + 今天的结束日期),提交仍要
   * 用户点一下。F4 曾经在这里直接建任务,和「新建下载」并排放会变成两套入口。
   */
  const openNew = useCallback((prefill?: NewDownloadPrefill): void => {
    if (!canCreate) return;
    setCreating(prefill ?? {});
  }, [canCreate]);

  /**
   * 提交新建:先把对话框收起来,再走 `act` 发写请求。
   *
   * 失败时错误条落在页面上(409 只读也走同一条),对话框不重开 —— 用户刚填的东西
   * 已经发出去了,重新打开一个表单只会让人以为没提交。
   */
  const createDownload = useCallback((input: CreateDownloadInput): void => {
    setCreating(undefined);
    act((target) => (input.action === 'static'
      ? target.createStatic(input)
      : input.action === 'latest'
        ? target.createLatest(input)
        : target.subscribe(input)));
  }, [act]);

  const tasks = state.kind === 'ready' ? state.tasks : [];

  const openCoverage = useCallback((focus: {
    readonly market?: { readonly venue: string; readonly marketType: string };
    readonly seriesId?: string;
  } = {}): void => {
    setCoverageFocus(focus);
    setTab('coverage');
  }, []);

  const openStorage = useCallback((market?: { readonly venue: string; readonly marketType: string }): void => {
    setStorageFocus(market);
    setTab('storage');
  }, []);

  const openIntent = useCallback((intentId: string): void => {
    const task = tasks.find((one) => one.intentIds.includes(intentId));
    if (task !== undefined) setDetailTaskId(task.taskId);
    setTab('tasks');
  }, [tasks]);

  const switchTab = useCallback((next: TabId): void => {
    setTab(next);
    if (next !== 'coverage') setCoverageFocus({});
    if (next !== 'storage') setStorageFocus(undefined);
  }, []);
  const allSeries = state.kind === 'ready' ? state.series : [];
  const detail = detailTaskId === undefined ? undefined : tasks.find((task) => task.taskId === detailTaskId);
  const detailSeries = detail === undefined
    ? []
    : allSeries.filter((row) => row.venue === detail.venue
      && row.marketType === detail.marketType
      && row.symbol === detail.symbol);

  /**
   * 删除一张卡:先把详情收起来,再按成员 Intent 逐条删。
   *
   * 先收再删是刻意的 —— 删除成功后这张卡不再存在,详情留在一个已经不存在的任务上
   * 只能变成空白弹窗;失败时错误条落在页面上,信息不会跟着弹窗一起消失。
   */
  const deleteTask = useCallback(async (intentIds: readonly string[]): Promise<void> => {
    // 删除失败时详情留在原地：用户能看到错误条，也能再按一次；成功才收起。
    if (await writeAll(intentIds, (target, intentId) => target.deleteIntent(intentId))) {
      setDetailTaskId(undefined);
    }
  }, [writeAll]);

  /**
   * 任务列表的「加载更多」：按每条 Intent 的 cursor 再拉一页序列，追加后重新投影。
   * 第一页之外的加载不阻塞页面，也不再受 8s 的整页超时保护 —— 失败只把 skipped
   * 加一，按钮仍可再点。
   */
  const loadMore = useCallback(async (): Promise<void> => {
    if (state.kind !== 'ready' || moreLoading) return;
    const pending = Object.entries(state.cursors).filter((entry): entry is [string, string] => entry[1] !== null);
    if (pending.length === 0) return;
    setMoreLoading(true);
    try {
      const results = await Promise.allSettled(pending.map(([intentId, cursor]) =>
        client.listSeries({ intentId, limit: SERIES_PAGE, cursor })));
      const rows = [...state.series];
      const cursors = { ...state.cursors };
      const complete = new Set(state.complete);
      let skipped = state.skipped;
      for (let index = 0; index < pending.length; index += 1) {
        const [intentId] = pending[index]!;
        const result = results[index]!;
        if (result.status === 'rejected') { skipped += 1; continue; }
        rows.push(...result.value.series);
        cursors[intentId] = result.value.nextCursor;
        if (result.value.nextCursor === null) complete.add(intentId);
      }
      const series = mergeSeriesRows(rows);
      setState({
        ...state,
        series,
        tasks: projectTasks(taskIntentsOf(state.intents, series, complete), series, state.suppressions),
        cursors,
        complete,
        skipped,
      });
    } finally {
      setMoreLoading(false);
    }
  }, [client, moreLoading, state]);

  const hasMore = state.kind === 'ready' && Object.values(state.cursors).some((cursor) => cursor !== null);

  const tasksPanel = (
    <>
      {state.kind === 'loading' ? (
        <p className="dsh-invest-downloads-placeholder" data-testid="downloads-task-loading">{t('downloads.loading')}</p>
      ) : null}
      {state.kind === 'error' ? (
        <div className="dsh-invest-downloads-error" data-testid="downloads-task-error" role="alert">
          <p>{t('downloads.loadError')} {state.message}</p>
          <Button size="sm" variant="outline" data-action="retry-load" onClick={reload}>
            {t('error.retry')}
          </Button>
        </div>
      ) : null}
      {state.kind === 'ready' ? (
        <>
          <TaskList
            t={t}
            tasks={tasks}
            readOnly={readOnly}
            onPause={(intentIds) => { writeAll(intentIds, (target, intentId) => target.pauseIntent(intentId)); }}
            onResume={(intentIds) => { writeAll(intentIds, (target, intentId) => target.resumeIntent(intentId)); }}
            onRetry={(intentIds) => { writeAll(intentIds, (target, intentId) => target.retryIntent(intentId)); }}
            onDetail={setDetailTaskId}
            canCreate={canCreate}
            hasMore={hasMore}
            loadingMore={moreLoading}
            rates={state.rates}
            intents={state.intents}
            onOpenCoverage={(market) => { openCoverage({ market }); }}
            onOpenStorage={(market) => { openStorage(market); }}
            onLoadMore={() => { void loadMore(); }}
            onNew={() => {
              // 模板 = 预填最近 90 个**完整**日历日:结束取昨天,今天那根日线还没收线。
              openNew({ fromDays: TEMPLATE_DAYS, to: addDays(startOfDay(Date.now()), -1) });
            }}
          />
          {detail === undefined ? null : (
            <TaskDetail
              t={t}
              task={detail}
              series={detailSeries}
              readOnly={readOnly}
              onClose={() => { setDetailTaskId(undefined); }}
              onPause={(intentIds) => { writeAll(intentIds, (target, intentId) => target.pauseIntent(intentId)); }}
              onResume={(intentIds) => { writeAll(intentIds, (target, intentId) => target.resumeIntent(intentId)); }}
              onRetry={(intentIds) => { writeAll(intentIds, (target, intentId) => target.retryIntent(intentId)); }}
              onDelete={deleteTask}
              onOpenCoverage={(seriesId) => { setDetailTaskId(undefined); openCoverage({ seriesId }); }}
            />
          )}
        </>
      ) : null}
      {actionError === undefined ? null : (
        <p className="dsh-invest-downloads-action-error" data-testid="downloads-action-error" role="alert">{actionError}</p>
      )}
    </>
  );

  const tabItems = TABS.map((one) => ({
    value: one,
    label: t(`downloads.tabs.${one}`),
    id: `downloads-tab-${one}`,
    panelId: `downloads-panel-${one}`,
  })) as unknown as [SegmentedTab<TabId>, ...SegmentedTab<TabId>[]];

  if (!advanced) {
    return (
      <>
        <InstallationsView
          t={t}
          rows={installations}
          loading={installLoading}
          error={installError}
          readOnly={installReadOnly}
          canInstall={!installReadOnly && fastMarkets.length > 0}
          onBack={onBack}
          onInstall={() => { setCreating({}); }}
          onAdvanced={() => { setAdvanced(true); }}
        />
        {creating === undefined ? null : (
          <NewDownloadDialog
            t={t}
            api={client}
            markets={fastMarkets}
            readOnly={installReadOnly}
            initial={creating}
            onCancel={() => { setCreating(undefined); }}
            onSubmit={createDownload}
          />
        )}
      </>
    );
  }
  return (
    <section className="dsh-invest-downloads-page" data-testid="downloads-page" aria-label={t('downloads.title')}>
      <div className="dsh-invest-downloads-head">
        <Button
          size="sm"
          variant="outline"
          data-action="back"
          icon={<ArrowLeft size={12} aria-hidden="true" />}
          onClick={onBack}
        >
          {t('downloads.back')}
        </Button>
        <h2 className="dsh-invest-downloads-title">{t('downloads.title')}</h2>
        {/*
          * 唯一的「新建」入口:空态那块模板也只是打开这个对话框,不再是第二条写路径。
          * 只读与「市场表还没读到 / 读失败」都禁用:前者是权限,后者是拿不到可选市场
          * —— 把「还不知道」画成一个能点的按钮,只会让用户点开一个空下拉。
          */}
        <Button
          size="sm"
          variant="outline"
          className="dsh-invest-downloads-new"
          data-action="new-download"
          disabled={!canCreate}
          onClick={() => { openNew(); }}
        >
          {t('downloads.new.open')}
        </Button>
      </div>
      {/*
        * 只读是写操作的禁用条件:黄条只在 `listIntents()` 明确回报 readOnly 时画。
        * 读之前不画 —— 把「还不知道」画成「只读」会让人以为按钮坏了。文案本身必须
        * 可断言:只靠颜色在测试里读不出来。
        */}
      {readOnly ? (
        <p className="dsh-invest-downloads-readonly" data-testid="downloads-readonly" role="status">
          {t('downloads.readonly')}
        </p>
      ) : null}
      {/*
        * 跳过是**读失败**,不是空结果:它必须自带重试入口(重试点跟着失败点走),
        * 否则用户只能刷新整页 —— 那会连搜索条件与 tab 一起丢掉。
        */}
      {state.kind === 'ready' && state.skipped > 0 ? (
        <div className="dsh-invest-downloads-notice" data-testid="downloads-skipped" role="alert">
          <span>{t('downloads.skipped', { count: state.skipped })}</span>
          <Button size="sm" variant="outline" data-action="retry-skipped" onClick={reload}>
            {t('error.retry')}
          </Button>
        </div>
      ) : null}
      {/*
        * 市场表读失败只影响「新建」与市场面板:任务列表照常画,但表单不能拿一个空市场表
        * 开出来 —— 那会把一次读失败说成「没有可用市场」。
        */}
      {state.kind === 'ready' && state.marketsError !== undefined ? (
        <div className="dsh-invest-downloads-notice" data-testid="downloads-markets-error" role="alert">
          <span>{t('downloads.new.marketsError')} {state.marketsError}</span>
          <Button size="sm" variant="outline" data-action="retry-markets" onClick={reload}>
            {t('error.retry')}
          </Button>
        </div>
      ) : null}
      <SegmentedTabs
        items={tabItems}
        value={tab}
        onChange={switchTab}
        label={t('downloads.title')}
      />
      {/*
        * 四个面板都渲染,非当前 tab 用 `hidden`:aria-controls 永远指得到真实元素,
        * 切 tab 也不销毁另一个面板里的滚动位置与状态。
        */}
      {TABS.map((one) => (
        <div
          key={one}
          className="dsh-invest-downloads-panel"
          role="tabpanel"
          id={`downloads-panel-${one}`}
          data-testid={`downloads-panel-${one}`}
          aria-labelledby={`downloads-tab-${one}`}
          hidden={tab !== one}
        >
          {one === 'tasks'
            ? tasksPanel
            : state.kind === 'ready'
              ? one === 'coverage'
                ? (
                  <CoveragePanel
                    t={t}
                    series={allSeries}
                    {...(coverageFocus.market === undefined ? {} : { focusMarket: coverageFocus.market })}
                    {...(coverageFocus.seriesId === undefined ? {} : { focusSeriesId: coverageFocus.seriesId })}
                    onOpenIntent={openIntent}
                    onOpenStorage={(market) => { openStorage(market); }}
                    onClearFocus={() => { setCoverageFocus({}); }}
                    hasMore={hasMore}
                    loadingMore={moreLoading}
                    onLoadMore={() => { void loadMore(); }}
                  />
                )
                : one === 'markets'
                  ? (
                    <MarketHealthPanel
                      t={t}
                      markets={state.markets}
                      marketsError={state.marketsError}
                      onRetry={reload}
                      onOpenCoverage={(market) => { openCoverage({ market }); }}
                    />
                  )
                  : <StoragePanel
                    t={t}
                    api={client}
                    active={tab === 'storage'}
                    {...(storageFocus === undefined ? {} : { focusMarket: storageFocus })}
                    onClearFocus={() => { setStorageFocus(undefined); }}
                    onOpenCoverage={(market) => { openCoverage({ market }); }}
                    onOpenSeries={(seriesId) => { openCoverage({ seriesId }); }}
                  />
              : (
                // 面板的数据都来自同一次页面加载:读失败时它们没有可画的事实,说清楚
                // 比画一堆「没有覆盖」更像实话(空与读不到是两件事)。重试跟到这里,
                // 用户不必先切回任务 tab 才能重读。
                <div
                  className="dsh-invest-downloads-placeholder"
                  data-testid="downloads-panel-unavailable"
                  role={state.kind === 'error' ? 'alert' : undefined}
                >
                  <span>{state.kind === 'loading' ? t('downloads.loading') : t('downloads.panelError')}</span>
                  {state.kind === 'error' ? (
                    <Button size="sm" variant="outline" data-action="retry-panels" onClick={reload}>
                      {t('error.retry')}
                    </Button>
                  ) : null}
                </div>
              )}
        </div>
      ))}
      {creating === undefined ? null : (
        <NewDownloadDialog
          t={t}
          api={client}
          markets={markets}
          readOnly={readOnly}
          initial={creating}
          onCancel={() => { setCreating(undefined); }}
          onSubmit={createDownload}
        />
      )}
    </section>
  );
}
