/**
 * 一张卡的**数据面**:把 `ctx.invest.data` 的推送折成 {@link HomeCardData} 五态。
 *
 * 六条纪律:
 *
 * 1. **只在真的需要时订阅。** 网格卡片挂载后先等 300ms(一屏 10 张卡同时订阅会在连接建立
 *    瞬间打一串请求);卡片可见(IntersectionObserver)且页面可见才订阅;离开视口、
 *    `active` 为假、scene 变了、组件卸载都退订 —— 滚过去的卡不能继续挂着订阅。
 *    滚动抖动由 store 的 1s 宽限吸收。占位卡没有 scene,一次都不订阅。
 * 2. **身份用 canonical key。** scene 的 `params` 键序不同不算换了一份数据 ——
 *    否则每次父组件重建对象都会退订再订阅。
 * 3. **没有帧要说出来。** 10s 没收到第一帧就转 `error` 并给 `retry`;订阅**不**拆,
 *    下一帧到达时自己恢复。`retry` 走 `data.scene.refresh`(同一条订阅,不新开)。
 * 4. **错误只报一次。** store 的 `onError` 与 `onStatus('down')` 走同一个出口;
 *    `down` 只在还没有数据时生效,不把已经画出来的数据抹掉。
 * 5. **旧数据要自己说出来。** 订阅 `retrying`/`down` 之后画面保留,但同时标
 *    `stale`;没有任何状态帧时,`asOf` 超过 {@link staleAfterMs} 也由本地定时器
 *    翻成 `stale`。别把「断线前最后一帧」冒充成刚取到的行情(spec §8.7/§9.2)。
 * 6. **先吃快照,再等推送。** 网格重开时订阅要从 300ms 防抖之后才开始,而核心的
 *    缓存里存着上次看到的那一份数据;`ready` 之后先把它画出来(标 `cached`/`stale`),
 *    第一帧到了就覆盖。缓存不是第二条读路径:取数仍然只有推送。
 *
 * 这里不轮询、不直接向上游取数。
 *
 * @module dsh-invest-home/client/discover/use-card-data
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardData, HomeCardResolved } from '../../shared/cards.ts';
import { HOME_CARD_SCENES } from '../../shared/card-scenes.ts';
import { NEWS_SCENES } from '../../shared/news.ts';

const cacheValidators = new Map([...HOME_CARD_SCENES, ...NEWS_SCENES].map(scene => [scene.id, scene.validate]));

/** 挂载防抖:首屏一屏内的卡不必在同一毫秒一起订阅。 */
export const SUBSCRIBE_DEBOUNCE_MS = 300;

/** 第一帧的等待上限;超时只把状态标成 error,订阅继续。 */
export const FRAME_TIMEOUT_MS = 10_000;

/** 旧值阈值的地板:协议 5s 地板的 3 倍(spec §9.1);每次被标旧的下限。 */
export const STALE_FLOOR_MS = 15_000;

/** 旧值阈值 = 有效刷新间隔的几倍(spec §9.1 的「3× 地板」)。 */
export const STALE_INTERVAL_FACTOR = 3;

/**
 * 一条 scene 的旧值阈值:3× 有效刷新间隔,地板 {@link STALE_FLOOR_MS}。
 *
 * 有效间隔由宿主按当前注册表现算(核心已取过 5s 地板)并随 `HomeCardView` 下来。
 * 60s 轮询的卡在 15s 就标旧,等于每分钟有 45 秒把刚取到的数据说成过期;10s 的
 * 新浪快照同理(15s 只有 1.5×)。缺元数据(静态卡/旧宿主)时按 5s 地板算 ——
 * 也就是保持 15s 的旧阈值,不悄悄放宽。
 * @param minIntervalMs - 有效刷新间隔;非有限数/非正数按没有声明处理。
 * @returns 毫秒。
 */
export function staleAfterMs(minIntervalMs: number | undefined): number {
  if (minIntervalMs === undefined || !Number.isFinite(minIntervalMs) || minIntervalMs <= 0) {
    return STALE_FLOOR_MS;
  }
  return Math.max(STALE_FLOOR_MS, STALE_INTERVAL_FACTOR * minIntervalMs);
}

/** 这条 scene 订阅自己的状态(与核心 `StreamStatus` 结构相同,不引值)。 */
type DatasetStatus = 'live' | 'retrying' | 'down';

/** 一帧推送(与核心 `DatasetEvent` 结构相同)。 */
interface Frame {
  readonly data: unknown;
  readonly asOf: number;
  readonly stale?: true;
  readonly source?: string;
  readonly degraded?: true;
}

/** hook 选项。 */
export interface UseCardDataOptions {
  /** 浏览器数据面(只有推送)。 */
  readonly data: InvestDataApi;
  /** 宿主解析后的实际订阅身份。 */
  readonly resolved?: HomeCardResolved;
  /** 发现 tab 是否活跃;为假时不订阅并释放已有订阅。 */
  readonly active: boolean;
  /** 详情页可立即切源，必须在菜单可操作时接住宿主推来的新帧。 */
  readonly immediate?: boolean;
  /** 观察这个元素是否在视口内;缺省视为在视野内(无 DOM 的探针)。 */
  readonly targetRef?: { readonly current: Element | null };
  /** 超时/上游不可用时消息的语言;缺省中文。 */
  readonly locale?: string;
  /**
   * 这条 scene 的有效刷新间隔(宿主已取过地板);缺省按 5s 地板算,
   * 也就是 {@link STALE_FLOOR_MS} 的旧值阈值。
   */
  readonly minIntervalMs?: number;
}

/**
 * scene 的身份键:同 id、同参数(键序无关)就是同一份订阅。
 * @param scene - 卡片声明的 scene。
 * @returns 稳定的键。
 */
export function canonicalSceneKey(scene: Pick<HomeCardResolved, 'id' | 'params'>): string {
  return `${scene.id}\u0000${canonicalParamsOf(scene.params ?? {})}`;
}

/** 参数的稳定文本：键排序、丢 `undefined`，非法值折成 null（只用于身份比较）。 */
function canonicalValueOf(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((one) => canonicalValueOf(one)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Readonly<Record<string, unknown>>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalValueOf(record[key])}`).join(',')}}`;
  }
  return 'null';
}

function canonicalParamsOf(params: unknown): string {
  return canonicalValueOf(params === undefined || params === null ? {} : params);
}

/** 把一帧折成 ready/empty。 */
function cardDataOf(frame: Frame | undefined): HomeCardData {
  if (frame === undefined || frame.data === null || frame.data === undefined) {
    return { status: 'empty', ...(frame?.source === undefined ? {} : { source: frame.source }) };
  }
  const asOf = typeof frame.asOf === 'number' && Number.isFinite(frame.asOf) ? frame.asOf : Date.now();
  return {
    status: 'ready',
    value: frame.data,
    asOf,
    ...(frame.stale === true ? { stale: true as const } : {}),
    ...(frame.source === undefined ? {} : { source: frame.source }),
    ...(frame.degraded === true ? { degraded: true as const } : {}),
  };
}

/**
 * 从 store 的上一帧折出**立刻可渲染**的视图。
 *
 * 新订阅者拿不到重放:store 只把之后的帧推给它。卡槽是首屏订阅、之后一直在,所以
 * 感觉不到;详情栈是打开时才建 demand,若不先吃这一帧,详情会先闪「正在读取」,
 * 安静的数据源上甚至会走到 10s 超时 —— 而卡片明明有数据。`peek` 是同步的缓存读,
 * 不发请求、不算一条订阅。
 * @param data - 浏览器数据面。
 * @param scene - 这条 demand 的 scene;没有 scene 的卡是 `static`。
 * @returns 可立即用的视图;store 里没有这一帧时为 undefined。
 */
function seedOf(
  data: InvestDataApi,
  scene: HomeCardResolved | undefined,
): HomeCardData | undefined {
  if (scene === undefined) return { status: 'static' };
  let event: unknown;
  try {
    event = data.scene.peek(scene.id, scene.params ?? {});
    const validate = cacheValidators.get(scene.id);
    if (validate && event && validate((event as Frame).data) !== true) return undefined;
  } catch {
    return undefined;
  }
  if (typeof event !== 'object' || event === null) return undefined;
  const record = event as Readonly<Record<string, unknown>>;
  if (!('data' in record)) return undefined;
  const seeded = cardDataOf({
    data: record['data'],
    asOf: typeof record['asOf'] === 'number' && Number.isFinite(record['asOf']) ? record['asOf'] : Date.now(),
    ...(record['stale'] === true ? { stale: true as const } : {}),
    ...(typeof record['source'] === 'string' ? { source: record['source'] } : {}),
    ...(record['degraded'] === true ? { degraded: true as const } : {}),
  });
  // 挂载时 peek 到的只能是别的时刻留下的帧，不是这一轮订阅取到的。
  return seeded.status === 'ready' ? { ...seeded, cached: true } : seeded;
}

/** 把任意失败折成可读的 code/message。 */
function asErrorDetail(error: unknown): { code: string; message: string } {
  if (typeof error === 'object' && error !== null) {
    const record = error as Readonly<Record<string, unknown>>;
    const code = typeof record['code'] === 'string' && record['code'] !== '' ? record['code'] : 'unknown';
    const message = typeof record['message'] === 'string' && record['message'] !== ''
      ? record['message']
      : error instanceof Error && error.message !== '' ? error.message : code;
    return { code, message };
  }
  if (typeof error === 'string' && error !== '') return { code: 'unknown', message: error };
  return { code: 'unknown', message: String(error) };
}

/** 超时/上游不可用的消息(不查字典:它是运行期诊断,不是装饰词)。 */
function messageFor(kind: 'no-frame' | 'upstream-down', locale: string | undefined): string {
  const en = locale !== undefined && locale.toLowerCase().startsWith('en');
  if (kind === 'no-frame') return en ? 'No data arrived within 10 seconds' : '数据在 10 秒内没有到达';
  return en ? 'The data source is unavailable' : '数据源不可用';
}

/** 文档此刻是否可见(无 document 时按可见处理)。 */
function readDocumentVisibility(): boolean {
  try {
    if (typeof document === 'undefined') return true;
    return document.visibilityState !== 'hidden';
  } catch {
    return true;
  }
}

/** 是否需要用 IntersectionObserver 等元素进入一屏范围。 */
function observeTarget(targetRef: UseCardDataOptions['targetRef']): boolean {
  return targetRef !== undefined && typeof IntersectionObserver !== 'undefined';
}

/**
 * 订阅一张卡的数据。
 * @param options - 数据面、scene、活跃标记、观察目标与语言。
 * @returns 五态数据视图。
 */
export function useCardData(options: UseCardDataOptions): HomeCardData {
  const { data, active, targetRef, locale, minIntervalMs, immediate } = options;
  const target = options.resolved?.via === 'scene' ? options.resolved : undefined;
  const key = target === undefined ? '' : canonicalSceneKey(target);
  const staleAfter = staleAfterMs(minIntervalMs);

  // retry 与定时器回调都读最新的 data/scene/locale;不捕获旧闭包。
  const dataRef = useRef(data);
  const dataTargetRef = useRef(target);
  const localeRef = useRef(locale);

  const seedCard = (): HomeCardData | undefined => seedOf(data, target);

  const [state, setState] = useState<HomeCardData>(() =>
    seedCard() ?? (target === undefined ? { status: 'static' } : { status: 'loading' }));
  const stateRef = useRef(state);
  /*
   * 换 scene 时**在渲染期**重置(React 的「跟随 props 调整 state」模式):
   * 用 effect 会先提交一帧旧状态,详情打开的第一帧就可能是「正在读取」。store 里
   * 已有这一帧时直接渲染 ready/empty,没有才回 loading。
   */
  const [rendered, setRendered] = useState({ key, data });
  if (rendered.key !== key || rendered.data !== data) {
    setRendered({ key, data });
    setState(seedCard() ?? (target === undefined ? { status: 'static' } : { status: 'loading' }));
  }

  // 每个 commit 同步一次 ref。放在所有其它 effect 之前:订阅 effect 与 retry 在
  // 同一次 commit 里读到的都是刚提交的值,而不是尚未生效的下一次渲染。
  useEffect(() => {
    dataRef.current = data;
    dataTargetRef.current = target;
    localeRef.current = locale;
    stateRef.current = state;
  });

  /*
   * 先吃缓存里的上一份数据，再等推送。页面账本从 IndexedDB 读旧数据是异步的；
   * `ready` 完成后 `peek` 才有种子。已经在画的实时帧优先，绝不用更旧的快照覆盖它。
   */
  useEffect(() => {
    if (target === undefined || !active) return undefined;
    let cancelled = false;
    const apply = (): void => {
      if (cancelled) return;
      const current = stateRef.current;
      if (current.status === 'ready' || current.status === 'empty'
        || (current.status === 'error' && current.code === 'unconfigured')) return;
      const seed = seedCard();
      if (seed === undefined) return;
      const next = current.status === 'error' && seed.status === 'ready' ? { ...seed, stale: true as const } : seed;
      stateRef.current = next;
      setState(next);
    };
    // 旧宿主没有持久层：直接按「已就绪」画当前能拿到的种子。
    try {
      if (typeof data.ready === 'function') void data.ready().then(apply, apply);
      else apply();
    } catch { /* 无持久层时仍可订阅。 */ }
    return () => { cancelled = true; };
  }, [data, key, active]);

  const [visible, setVisible] = useState<boolean>(() => !observeTarget(targetRef));
  const [docVisible, setDocVisible] = useState<boolean>(readDocumentVisibility);

  /** 当前订阅 effect 里重新武装超时的方法;retry 用它给下一帧再等 10s。 */
  const armRef = useRef<(() => void) | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  const subscribed = useRef(false);

  const retry = useCallback((): void => {
    const current = dataTargetRef.current;
    if (current === undefined) return;
    // 刷新缓存或过期帧时继续展示已有内容。
    if (stateRef.current.status !== 'ready') {
      const loading: HomeCardData = { status: 'loading' };
      // 先更新 ref:同一 tick 内紧跟的 onStatus('down') 不该把刚点下的重试又判成错误。
      stateRef.current = loading;
      setState(loading);
    }
    if (!subscribed.current) {
      setAttempt(n => n + 1);
      return;
    }
    armRef.current?.();
    try {
      const api = dataRef.current;
      api.scene.refresh(current.id, current.params ?? {});
    } catch {
      setAttempt(n => n + 1);
    }
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onChange = (): void => { setDocVisible(readDocumentVisibility()); };
    document.addEventListener('visibilitychange', onChange);
    return () => { document.removeEventListener('visibilitychange', onChange); };
  }, []);

  /*
   * 没有新帧时,用 `asOf` 自己把值标旧:一帧数据超过 staleAfter 就不再是
   * 「刚取到的」。只挂一个定时器(不是轮询),新帧/换卡/卸载都会重挂或清掉。
   * 上限 2^31-1 是 setTimeout 的容量;超过它浏览器会把延迟当成 0。
   */
  useEffect(() => {
    if (state.status !== 'ready' || state.stale === true) return undefined;
    const wait = Math.min(2_147_483_647, Math.max(0, state.asOf + staleAfter - Date.now()));
    const timer = setTimeout(() => {
      const current = stateRef.current;
      if (current.status !== 'ready' || current.stale === true) return;
      // 期间可能已经有新帧把 asOf 推后;以最新值再判一次。
      if (Date.now() - current.asOf < staleAfter) return;
      const next: HomeCardData = { ...current, stale: true };
      stateRef.current = next;
      setState(next);
    }, wait);
    return () => { clearTimeout(timer); };
  }, [state, staleAfter]);

  useEffect(() => {
    if (!observeTarget(targetRef)) {
      setVisible(true);
      return undefined;
    }
    const node = targetRef?.current;
    if (node === null || node === undefined) {
      // 元素还没挂上:宁可先订阅,也不要让卡片永远停在 loading。
      setVisible(true);
      return undefined;
    }
    let observer: IntersectionObserver | undefined;
    try {
      observer = new IntersectionObserver((entries) => {
        const latest = entries[entries.length - 1];
        if (latest === undefined) return;
        /*
         * 双向跟随,而且不 disconnect:卡槽是常驻的,只认第一次进入的那版会让
         * 滚过去的卡一直挂着 scene 订阅。不给 rootMargin —— 预取一屏等于让
         * 不可见的卡也订阅,而 store 的 1s 宽限已经够吸收抖动。
         */
        setVisible(latest.isIntersecting);
      }, { root: null, threshold: 0 });
      observer.observe(node);
    } catch {
      setVisible(true);
      return undefined;
    }
    return () => { observer?.disconnect(); };
    /*
     * `active` / `docVisible` 在依赖里:tab 面板是横滑进来的,整页也会被隐藏;
     * 重新观察一次,拿到的首个通知才是当前真实的可见性(旧观察只记着离场那一刻)。
     */
  }, [targetRef, active, docVisible]);

  useEffect(() => {
    const current = dataTargetRef.current;
    if (current === undefined || !active || !visible || !docVisible) {
      armRef.current = undefined;
      return undefined;
    }

    let off: (() => void) | undefined;
    let closed = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    const clearWatchdog = (): void => {
      if (watchdog !== undefined) {
        clearTimeout(watchdog);
        watchdog = undefined;
      }
    };
    const fail = (code: string, message: string): void => {
      if (closed) return;
      clearWatchdog();
      const current = stateRef.current;
      /*
       * 已经有可画的数据(实时帧或缓存)时,订阅失败只把它标旧,不抹掉画面:
       * 「断线前最后一帧」比「整张卡变成错误」对用户更有用,也和 `onStatus('down')`
       * 对已有数据的处理保持一致。
       */
      // 缺凭据时必须让出缓存画面，保留订阅等待保存后的新帧。
      if (current.status === 'ready' && code !== 'unconfigured') {
        if (current.stale !== true) {
          const next: HomeCardData = { ...current, stale: true };
          stateRef.current = next;
          setState(next);
        }
        return;
      }
      const next: HomeCardData = { status: 'error', code, message, retry };
      stateRef.current = next;
      setState(next);
    };
    const arm = (): void => {
      clearWatchdog();
      // 从激活那一刻起算,300ms 防抖也算在 10s 里 —— 否则「打开 10 秒还没有帧」的
      // 判定会被防抖悄悄变成 10.3s。
      watchdog = setTimeout(() => {
        if (stateRef.current.status === 'loading') fail('no-frame', messageFor('no-frame', localeRef.current));
      }, FRAME_TIMEOUT_MS);
    };
    armRef.current = arm;
    /*
     * 已经有数据(例如详情从 store 的上一帧 seed 出来)就不武装超时:安静的数据源
     * 不该在 10s 后把一张有数据的详情翻成错误。retry 会显式重新武装。
     */
    if (stateRef.current.status !== 'ready' && stateRef.current.status !== 'empty') arm();

    const subscribe = (): void => {
      try {
        off = data.scene.subscribe(
          current.id,
          current.params ?? {},
          (frame: Frame) => {
            if (closed) return;
            const previous = stateRef.current;
            if (frame.stale && previous.status === 'ready' && frame.asOf < previous.asOf) return;
            clearWatchdog();
            const next = cardDataOf(frame);
            stateRef.current = next;
            setState(next);
          },
          (error: unknown) => {
            const detail = asErrorDetail(error);
            fail(detail.code, detail.message);
          },
          (status: DatasetStatus) => {
            if (closed) return;
            // 只有「还没拿到任何帧」时才把 down 说成错误;已有数据时保留画面。
            const current = stateRef.current;
            if (status === 'down' && current.status === 'loading') {
              fail('upstream-down', messageFor('upstream-down', localeRef.current));
              return;
            }
            /*
             * 断线/上游重试:画面不抹,但这份值立刻变成「旧」。宿主用 `last` 重放
             * 同一帧时不会带 stale,所以只靠帧字段会把它冒充成新数据。
             */
            if ((status === 'retrying' || status === 'down')
              && current.status === 'ready' && current.stale !== true) {
              const next: HomeCardData = { ...current, stale: true };
              stateRef.current = next;
              setState(next);
            }
          },
        );
        subscribed.current = true;
      } catch (error) {
        const detail = asErrorDetail(error);
        fail('subscribe-failed', detail.message);
      }
    };
    if (immediate) subscribe();
    else debounce = setTimeout(subscribe, SUBSCRIBE_DEBOUNCE_MS);

    return () => {
      closed = true;
      subscribed.current = false;
      armRef.current = undefined;
      if (debounce !== undefined) clearTimeout(debounce);
      clearWatchdog();
      off?.();
    };
  }, [data, key, active, visible, docVisible, retry, attempt, immediate]);

  return useMemo(() => state.status === 'ready' && (state.cached || state.stale)
    ? { ...state, retry }
    : state, [state, retry]);
}
