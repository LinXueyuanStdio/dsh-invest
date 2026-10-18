/**
 * 图表页:两阶段渲染 —— **先画框架,再等数据**。
 *
 * ## 为什么框架不等文档
 *
 * 文档要过一次 HTTP(读盘 + 校验 + 版本)。如果整页等它,打开过程的第一秒是一块
 * 空白 —— 用户无法判断"在加载"还是"坏了"。所以页面同步画出框架、状态行与画布容器,
 * 状态行自己说"加载中";文档到了才把市场、画线、指标交给控制器。
 *
 * ## 失败面
 *
 * 文档读失败**不**是错误页:用内置默认文档继续画,状态行标"文档损坏,已用默认值"。
 * 一个坏文件不该让用户看不到图 —— 他要的是一张能用的图,而且此时最好的动作是
 * 让他在图上继续工作,而不是面对一个重试按钮。
 *
 * ## 为什么 Vela 是动态 import
 *
 * `ChartPage` 在 `apply` 时就进了模块图,而 Vela 是整包(~2MB)的图表库。顶层
 * import 会让**每次**插件激活都执行它,包括用户永远不打开图表的会话(以及
 * `scripts/verify.mjs` 那个只有替身 window 的产物验证环境)。所以端口工厂在
 * effect 里 `await import`:只有真的要画图时 Vela 才进入执行。
 *
 * @module dsh-invest/client/components/chart-page
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { ScriptingEngine } from '@luxalgo/vela';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument } from '../../shared/document.ts';
import { describeError } from '../../shared/errors.ts';
import { registerChartActions } from '../chart/actions.ts';
import type { ChartController, ChartStatus } from '../chart/controller.ts';
import { createDrawingSync, type DrawingSync } from '../chart/drawings.ts';
import type { HostProvider } from '../chart/host-provider.ts';
import type { HostVenue } from '../chart/vela-controller.ts';
import { fallbackTranslate, type Translate } from '../i18n.ts';
import { getShell, type ReadResult } from '../shell.ts';

/** 页面入参。语言面由 tab 根传下来;单独挂载时可以不给(走默认语言字典)。 */
export interface ChartPageProps {
  /** 界面装饰词的翻译函数。 */
  readonly t?: Translate;
}

/** 页面自己记住的文档摘要(只留渲染需要的字段,不把整份文档塞进 state)。 */
interface PageDocument {
  readonly symbol: string;
  readonly timeframe: string;
  readonly source: ReadResult['source'];
  /** 读失败(不是"读到了一份默认文档")。 */
  readonly degraded: boolean;
}

/** 文档还没回来时的替身:框架已经画出去了,徽标先用默认市场。 */
const INITIAL_DOCUMENT: PageDocument = {
  symbol: DEFAULT_CHART_DOCUMENT.symbol,
  timeframe: DEFAULT_CHART_DOCUMENT.timeframe,
  source: 'file',
  degraded: false,
};

/** 宿主标的的后缀。文档里的 `BINANCE.HOST:BTCUSDT` 表示"数据来自本地文件"。 */
const HOST_MARK = '.HOST:';

/**
 * 数据源下拉里的选项。
 *
 * 直连与宿主是两条**不同**的数据路径(见设计 §05):直连由 Vela 自己的 provider
 * 取数,宿主由 `/dsh-invest/data` 取数并缓存。两者都列出来,让用户能明确选择;
 * 哪条路不可用由状态行回答,而不是从下拉里偷偷藏掉。
 */
const SOURCE_OPTIONS: readonly { readonly provider: string; readonly label: string; readonly ticker: string }[] = [
  { provider: 'BINANCE.HOST', label: 'BINANCE.HOST · 宿主', ticker: 'BTCUSDT' },
  { provider: 'COINBASE.HOST', label: 'COINBASE.HOST · 宿主', ticker: 'BTC-USD' },
  { provider: 'HYPERLIQUID.HOST', label: 'HYPERLIQUID.HOST · 宿主', ticker: 'BTC' },
  { provider: 'BINANCE', label: 'BINANCE · 直连', ticker: 'BTCUSDT' },
  { provider: 'COINBASE', label: 'COINBASE · 直连', ticker: 'BTC-USD' },
  { provider: 'HYPERLIQUID', label: 'HYPERLIQUID · 直连', ticker: 'BTC' },
];

/** 标的的 provider 段(`BINANCE.HOST:BTCUSDT` → `BINANCE.HOST`)。 */
function providerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? symbol : symbol.slice(0, at);
}

/** 标的的 ticker 段。 */
function tickerOf(symbol: string): string {
  const at = symbol.indexOf(':');
  return at < 0 ? '' : symbol.slice(at + 1);
}

/**
 * 卸载时等画线落盘的上限。
 *
 * `flush()` 是一次真实的 POST:磁盘慢/网络挂住时它可能永远不 resolve,而卸载路径
 * 里还排着 `stop()` 与 `destroy()` —— 不能为了最多 1 秒的编辑把整棵 Vela 留在
 * 内存里(它的 ResizeObserver/事件订阅会一直活着)。
 */
const FLUSH_TIMEOUT_MS = 1000;

/**
 * 从标的里取宿主 venue(`BINANCE.HOST:BTCUSDT` → `binance`)。
 * @param symbol - 文档里的标的。
 * @returns venue;不是宿主标的(或认不出 venue)时 undefined。
 */
export function hostVenueOf(symbol: string): HostVenue | undefined {
  // provider 段的大小写由用户/文档决定(`BINANCE.HOST:` 与 `binance.host:` 都合法),
  // 所以先归一化再判;Vela 的 provider 解析本身也是大小写不敏感的。
  if (!symbol.toUpperCase().includes(HOST_MARK)) return undefined;
  // `:` 之前的段是 provider 名,`BINANCE.HOST` 的主段是 venue。
  const venue = symbol.slice(0, symbol.indexOf('.')).toLowerCase();
  // 认不出的 venue 仍算"宿主缓存"(后缀就是承诺),只是没有 lastAsOf 可读。
  return venue === 'binance' || venue === 'coinbase' || venue === 'hyperliquid'
    ? venue
    : undefined;
}

/**
 * 把注册表里带 Vela 适配器的引擎收成工厂表。
 *
 * 只收有 `velaEngine` 的那些:一个纯批处理引擎(只有 `run`)塞进 `engines` 会让
 * 图表在加指标时拿到一个形状不符的对象,而失败点会离原因很远。
 * @param engines - 客户端引擎注册表。
 * @returns 语言 → Vela 引擎工厂。
 */
function engineFactories(engines: {
  list(): readonly { readonly language: string }[];
  get(language: string): { velaEngine?(): unknown } | undefined;
}): Record<string, () => ScriptingEngine> {
  const factories: Record<string, () => ScriptingEngine> = {};
  for (const info of engines.list()) {
    // list() 就是从同一张表投影出来的,所以 get 一定命中(命中不了说明注册表坏了)。
    const engine = engines.get(info.language)!;
    if (engine.velaEngine !== undefined) {
      const factory = engine.velaEngine.bind(engine);
      factories[info.language] = () => factory() as ScriptingEngine;
    }
  }
  return factories;
}

/** 状态行的一句话。 */
function statusText(status: ChartStatus, t: Translate): string {
  switch (status.kind) {
    case 'loading':
      return t('chart.status.loading');
    case 'ready':
      return t('chart.status.ready');
    case 'unavailable':
      return t('chart.status.unavailable');
    case 'unresolved':
      return t('chart.status.unresolved');
  }
}

/** 文档来源的说明;正常读到文件时不加噪音。 */
function documentNote(document: PageDocument, t: Translate): string | undefined {
  if (document.degraded) return t('chart.document.degraded');
  if (document.source === 'backup') return t('chart.document.backup');
  if (document.source === 'default') return t('chart.document.default');
  return undefined;
}

/**
 * 图表页。
 * @param props - 见 {@link ChartPageProps}。
 * @returns 框架 + 状态行 + 画布容器。
 */
export function ChartPage({ t = fallbackTranslate }: ChartPageProps): ReactElement {
  const [status, setStatus] = useState<ChartStatus>({ kind: 'loading' });
  const [documentState, setDocumentState] = useState<PageDocument>(INITIAL_DOCUMENT);
  const [hostProviders, setHostProviders] = useState<Record<HostVenue, HostProvider> | undefined>(
    undefined,
  );
  /** 一次性的告警文本(画线没保存、内容没恢复);比文档来源更该被看见。 */
  const [notice, setNotice] = useState<string | undefined>(undefined);
  /**
   * 工具栏换市场最终没保存。
   *
   * 与 `notice` 分开、也不用 `onStatus` 的 ready 清理:换市场会触发一次重载,
   * 而那条 ready 几乎一定在提交失败之后到 —— 用一次性告警就等于让它自己消失。
   * 只有下一次**成功**的保存才清掉它。
   */
  const [marketFailed, setMarketFailed] = useState(false);
  /** 初始化失败的**翻译后**明细;技术原因留在 `status.message` 里,不直接上屏。 */
  const [detail, setDetail] = useState<string | undefined>(undefined);
  /** 控制器真的挂上了没有:没有控制器时"重试"是个死按钮,不该画出来。 */
  const [canRetry, setCanRetry] = useState(false);
  /** 数据源/标的输入框的草稿;提交前不打扰当前图。 */
  const [draftSource, setDraftSource] = useState(providerOf(INITIAL_DOCUMENT.symbol));
  const [draftTicker, setDraftTicker] = useState(tickerOf(INITIAL_DOCUMENT.symbol));
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ChartController | undefined>(undefined);
  /**
   * 页面**当前**的市场身份。`setDocumentState` 是异步的,而 `market:changed` 可能在
   * 同一帧里连续到达 —— 用它比较"这次事件是不是真的换了市场",而不是拿 state 闭包。
   */
  const documentStateRef = useRef<PageDocument>(INITIAL_DOCUMENT);

  // 文档里的市场变化(动作、工具栏、另一个标签页)都要把输入框拉回真实值。
  useEffect(() => {
    setDraftSource(providerOf(documentState.symbol));
    setDraftTicker(tickerOf(documentState.symbol));
  }, [documentState.symbol]);

  useEffect(() => {
    const shell = getShell();
    // 没有壳(组件被单独挂载,或壳已卸载)时只画框架:这不是可重试的错误。
    if (shell === undefined) return undefined;
    /*
     * 先把三个面取出来:嵌套函数(restore/persistMarket)里 TypeScript 不再沿用
     * `shell !== undefined` 的窄化,而这三个 const 在声明处就已经是确定形状。
     */
    const actions = shell.actions;
    const engines = shell.engines;
    const documents = shell.documents;

    let disposed = false;
    let controller: ChartController | undefined;
    let sync: DrawingSync | undefined;
    let unsubscribeStatus: (() => void) | undefined;

    /*
     * 动作必须**同步**注册:宿主在页面 ready 之后才会下发动作,而 ready 由 tab 根的
     * effect 发出 —— 它排在页面的 effect 之后。异步注册会让第一秒里的动作全是
     * `action-unknown`,而那是"这个插件没有这个能力"的意思。
     */
    const disposeActions = registerChartActions({
      actions,
      engines,
      controller: () => controllerRef.current,
      documents,
    });

    /** 把文档里的画线/指标铺回图上;失败只上报,不推翻已经画出来的图。 */
    async function restore(
      target: ChartController,
      drawings: ChartDocument['drawings'],
      studies: ChartDocument['studies'],
    ): Promise<void> {
      try {
        target.setDrawings(drawings);
        for (const study of studies) await target.addStudy(study);
      } catch (error) {
        setNotice(t('chart.notice.restoreFailed', { reason: describeError(error) }));
      }
    }

    /**
     * 用户在 **Vela 自己的工具栏**里换了市场:文档要跟上,否则刷新一次就丢。
     *
     * 先读文档比较一次:动作(`chart.set_symbol`)是**先提交再动画布**的,所以由动作
     * 驱动的市场变化在这里读到的文档已经是新值,不该再提交一遍(那会凭空多一个版本)。
     *
     * 撞车(stale-revision)只重读重提**一次**(与画线同步同一条纪律):另一个标签页
     * 在被接管前仍可能写一手,无限重试会变成两个页面互相顶掉对方。第二次仍失败就
     * 在状态行说明 —— 否则这次工具栏操作会静默消失。
     */
    async function persistMarket(symbol: string, timeframe: string): Promise<void> {
      /** 最终失败:开发日志 + 一条用户看得见的说明。 */
      const failed = (reason: string): void => {
        console.warn(`[dsh-invest] 图表市场变更未能保存:${reason}`);
        setMarketFailed(true);
      };
      try {
        for (let attempt = 0; ; attempt += 1) {
          const current = await documents.read();
          if (
            current.document.symbol === symbol
            && current.document.timeframe === timeframe
          ) {
            setMarketFailed(false);
            return;
          }
          const result = await documents.commit({ symbol, timeframe }, current.revision);
          if (result.ok) {
            setMarketFailed(false);
            return;
          }
          if (attempt === 0 && result.code === 'stale-revision' && 'revision' in result) {
            // 重读而不是用失败结果里的 revision:那一份是"拒绝时的快照",重读拿到的
            // 才是"现在能写进去的锚"。
            continue;
          }
          failed('message' in result ? result.message : result.code);
          return;
        }
      } catch (error) {
        // 保存失败不是画布故障:图已经是新市场,下一次读取会把它纠正回来。
        failed(describeError(error));
      }
    }

    void (async () => {
      let read: ReadResult;
      let degraded = false;
      try {
        read = await documents.read();
      } catch {
        // 读失败不是错误页:默认文档 + 降级标记(见文件头)。
        degraded = true;
        read = { document: DEFAULT_CHART_DOCUMENT, revision: 0, source: 'default' };
      }

      const document = read.document;
      let created: ChartController | undefined;
      try {
        const vela = await import('../chart/vela-controller.ts');
        if (disposed) return;
        setHostProviders(vela.hostProviders);
        documentStateRef.current = {
          symbol: document.symbol,
          timeframe: document.timeframe,
          source: read.source,
          degraded,
        };
        setDocumentState(documentStateRef.current);

        // 容器由本组件同步渲染,effect 运行时一定在。
        const canvas = canvasRef.current!;
        created = vela.createVelaController(canvas, {
          theme: vela.readDocumentTheme(),
          providers: vela.createVelaProviders(),
          engines: engineFactories(engines),
          symbol: document.symbol,
          timeframe: document.timeframe,
          engine: engines.get('pine'),
          onMarketChange: (symbol, timeframe) => {
            const previous = documentStateRef.current;
            documentStateRef.current = { ...previous, symbol, timeframe };
            setDocumentState(documentStateRef.current);
            /*
             * 页面自己的 `retry()` 走 `setMarket({data: []})`,Vela 会补发一个
             * **市场没变**的 `market:changed`。那种事件不能落盘:降级启动(读失败 →
             * 默认文档)时点重试,它会把默认的 `BINANCE:BTCUSDT` 写成文档内容,盖掉
             * 真正的那份。所以只有"确实换了市场"才提交。
             */
            if (previous.symbol === symbol && previous.timeframe === timeframe) return;
            void persistMarket(symbol, timeframe);
          },
        });
        /*
         * 先挂引用再 `mount`:mount 可能抛(WebGL/Canvas 被禁用、CSP)。那时控制器
         * 内部已经造了一半的 workspace,必须能从引用上拆掉 —— 否则每次重开页面都
         * 泄漏一棵 Vela(它的 ResizeObserver 与事件订阅会一直活着)。
         */
        controller = created;
        controllerRef.current = created;
        created.mount(canvas);
      } catch (error) {
        created?.destroy();
        controller = undefined;
        controllerRef.current = undefined;
        /*
         * 初始化失败也必须停在一个**有文本**的状态上:留在"加载中"就是一个永恒的
         * 转圈。明细走 detail(翻译过),`status.message` 只留技术原因,不直接上屏。
         */
        const reason = describeError(error);
        setStatus({ kind: 'unavailable', message: reason });
        setDetail(t('chart.notice.initFailed', { reason }));
        return;
      }

      // 控制器真的挂上了,重试才有对象;init 失败时按钮不该出现(点了也没反应)。
      setCanRetry(true);
      unsubscribeStatus = created.onStatus((next) => {
        setStatus(next);
        // 一次成功装载之后,上一条"没保存/没恢复"的告警就过期了 —— 它不该继续盖住
        // 文档来源,否则用户会把一次已恢复的失败当成当前状态。
        if (next.kind === 'ready') {
          setNotice(undefined);
          setDetail(undefined);
        }
      });

      /*
       * 画线先起同步器、再铺文档:铺图走 `setDrawings`,它**不**触发变化订阅,
       * 所以顺序不影响"读入不被当成用户编辑"这条。先起同步器是为了让挂载与
       * 订阅之间不留 await 窗口(否则快速卸载会在一个已销毁的控制器上订阅)。
       *
       * 但**读失败的文档不能起同步器**:它会在提交前重读一次 revision(那时网络
       * 可能已经恢复),然后把整块 drawings 提交进一份从没读到过的文档 —— 真实的
       * 画线被静默覆盖。降级启动只画图,状态行会一直说明画线暂不保存。
       */
      if (!degraded) {
        sync = createDrawingSync({
          controller: created,
          documents,
          onError: (error) => {
            setNotice(t('chart.notice.saveFailed', { message: error.message }));
          },
        });
        sync.start();
      }

      void restore(created, document.drawings, document.studies);
    })();

    return () => {
      disposed = true;
      disposeActions();
      unsubscribeStatus?.();
      controllerRef.current = undefined;
      void (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          /*
           * **先落盘再停**:`stop()` 会丢掉未提交的变化(见 drawings.ts),而拖动后的
           * 1 秒内正好是"最容易被卸载打断"的窗口。但 flush 是一次真实 POST ——
           * 挂住时不能让它把整棵 Vela 留在内存里,所以与一个上限赛跑;无论谁先到,
           * `finally` 里都一定 stop + destroy。
           */
          await Promise.race([
            (async () => { await sync?.flush(); })(),
            new Promise<void>((resolve) => { timer = setTimeout(resolve, FLUSH_TIMEOUT_MS); }),
          ]);
        } finally {
          if (timer !== undefined) clearTimeout(timer);
          sync?.stop();
          controller?.destroy();
        }
      })();
    };
  }, []);

  // 徽标的判据是后缀本身:大小写的 `.HOST:` 都表示"来自宿主"(Vela 的 provider
  // 解析也是大小写不敏感的),即使 venue 认不出。
  const isHost = documentState.symbol.toUpperCase().includes(HOST_MARK);
  const venue = isHost ? hostVenueOf(documentState.symbol) : undefined;
  const asOf = venue === undefined ? undefined : hostProviders?.[venue].lastAsOf();
  const source = isHost ? t('chart.source.host') : t('chart.source.direct');
  // 顺序:最近一次失败的告警 > 初始化明细 > 文档来源(它只是背景信息)。
  const note = notice
    ?? (detail === undefined ? undefined : t('chart.status.detail', { message: detail }))
    ?? documentNote(documentState, t);
  // 降级启动时同步器没有起(见 effect)。这条必须**一直在**,不能被一次成功装载
  // 清掉:它描述的是"这次页面不会保存画线",不是一次已经过期的失败。
  const drawingsDisabled = documentState.degraded;
  // 没有控制器时重试没有对象(init 失败),按钮藏起来而不是给一个死按钮。
  const retryable = canRetry && (status.kind === 'unavailable' || status.kind === 'unresolved');

  /** 把下拉/输入框的选择交给画布;持久化由 `onMarketChange` 统一做。 */
  const switchMarket = async (): Promise<void> => {
    const ticker = draftTicker.trim().toUpperCase();
    if (ticker === '') {
      setNotice(t('chart.notice.switchEmpty'));
      return;
    }
    const symbol = `${draftSource.trim().toUpperCase()}:${ticker}`;
    if (symbol === documentState.symbol) return;
    const target = controllerRef.current;
    if (target === undefined) return;
    try {
      await target.setSymbol(symbol);
    } catch (error) {
      setNotice(t('chart.notice.switchFailed', { reason: describeError(error) }));
    }
  };

  return (
    <div className="dsh-invest-chart-root">
      <div className="dsh-invest-chart-toolbar">
        <label className="dsh-invest-chart-field">
          <span>{t('chart.toolbar.source')}</span>
          <select
            className="dsh-invest-chart-source-select"
            value={draftSource}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setDraftSource(next);
              const option = SOURCE_OPTIONS.find((candidate) => candidate.provider === next);
              if (option !== undefined) setDraftTicker(option.ticker);
            }}
          >
            {SOURCE_OPTIONS.map((option) => (
              <option key={option.provider} value={option.provider}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="dsh-invest-chart-field dsh-invest-chart-field-grow">
          <span>{t('chart.toolbar.symbol')}</span>
          <input
            className="dsh-invest-chart-symbol-input"
            value={draftTicker}
            spellCheck={false}
            onChange={(event) => { setDraftTicker(event.currentTarget.value); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void switchMarket();
              }
            }}
          />
        </label>
        <button
          type="button"
          className="dsh-invest-chart-apply"
          onClick={() => { void switchMarket(); }}
          disabled={!canRetry}
        >
          {t('chart.toolbar.apply')}
        </button>
      </div>
      <div className="dsh-invest-chart-status" role="status" data-state={status.kind}>
        <span className="dsh-invest-chart-source">
          {source}
          {asOf === undefined ? '' : t('chart.source.asOf', { asOf: new Date(asOf).toISOString() })}
        </span>
        <span className="dsh-invest-chart-state">{statusText(status, t)}</span>
        {note === undefined ? null : <span className="dsh-invest-chart-note">{note}</span>}
        {drawingsDisabled ? (
          <span className="dsh-invest-chart-note">{t('chart.notice.drawingsDisabled')}</span>
        ) : null}
        {marketFailed ? (
          <span className="dsh-invest-chart-note">{t('chart.notice.marketFailed')}</span>
        ) : null}
        {retryable ? (
          <button
            type="button"
            className="dsh-invest-chart-retry"
            onClick={() => { controllerRef.current?.retry(); }}
          >
            {t('chart.status.retry')}
          </button>
        ) : null}
      </div>
      <div className="dsh-invest-chart-canvas" ref={canvasRef} />
    </div>
  );
}
