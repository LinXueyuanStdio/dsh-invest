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
 * 从标的里取宿主 venue(`BINANCE.HOST:BTCUSDT` → `binance`)。
 * @param symbol - 文档里的标的。
 * @returns venue;不是宿主标的(或认不出 venue)时 undefined。
 */
export function hostVenueOf(symbol: string): HostVenue | undefined {
  if (!symbol.includes(HOST_MARK)) return undefined;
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
  /** 一次性的告警文本(初始化失败、画线没保存、恢复失败);比文档来源更该被看见。 */
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ChartController | undefined>(undefined);

  useEffect(() => {
    const shell = getShell();
    // 没有壳(组件被单独挂载,或壳已卸载)时只画框架:这不是可重试的错误。
    if (shell === undefined) return undefined;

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
      actions: shell.actions,
      engines: shell.engines,
      controller: () => controllerRef.current,
      documents: shell.documents,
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
        // 画布能画但画不回文档内容:这不是"页面挂了",只该是一条告警。
        setNotice(`图上的画线/指标未能恢复:${describeError(error)}`);
      }
    }

    void (async () => {
      let read: ReadResult;
      let degraded = false;
      try {
        read = await shell.documents.read();
      } catch {
        // 读失败不是错误页:默认文档 + 降级标记(见文件头)。
        degraded = true;
        read = { document: DEFAULT_CHART_DOCUMENT, revision: 0, source: 'default' };
      }

      const document = read.document;
      let created: ChartController;
      try {
        const vela = await import('../chart/vela-controller.ts');
        if (disposed) return;
        setHostProviders(vela.hostProviders);
        setDocumentState({
          symbol: document.symbol,
          timeframe: document.timeframe,
          source: read.source,
          degraded,
        });

        // 容器由本组件同步渲染,effect 运行时一定在。
        const canvas = canvasRef.current!;
        created = vela.createVelaController(canvas, {
          theme: vela.readDocumentTheme(),
          providers: vela.createVelaProviders(),
          engines: engineFactories(shell.engines),
          symbol: document.symbol,
          timeframe: document.timeframe,
          engine: shell.engines.get('pine'),
        });
        created.mount(canvas);
      } catch (error) {
        /*
         * 初始化失败(WebGL/Canvas 被禁用、CSP 挡了动态 import、Vela 构造抛错)也必须
         * 停在一个**有文本**的状态上:留在"加载中"就是一个永恒的转圈,而用户能做的
         * 只有重试或看说明。
         */
        setStatus({ kind: 'unavailable', message: `图表未能初始化:${describeError(error)}` });
        setNotice(`图表未能初始化:${describeError(error)}`);
        return;
      }

      controller = created;
      controllerRef.current = created;
      unsubscribeStatus = created.onStatus((next) => { setStatus(next); });

      /*
       * 画线先起同步器、再铺文档:铺图走 `setDrawings`,它**不**触发变化订阅,
       * 所以顺序不影响"读入不被当成用户编辑"这条。先起同步器是为了让挂载与
       * 订阅之间不留 await 窗口(否则快速卸载会在一个已销毁的控制器上订阅)。
       */
      sync = createDrawingSync({
        controller: created,
        documents: shell.documents,
        onError: (error) => { setNotice(`画线未能保存:${error.message}`); },
      });
      sync.start();

      void restore(created, document.drawings, document.studies);
    })();

    return () => {
      disposed = true;
      disposeActions();
      unsubscribeStatus?.();
      controllerRef.current = undefined;
      void (async () => {
        /*
         * **先落盘再停**:`stop()` 会丢掉未提交的变化(见 drawings.ts),而拖动后的
         * 1 秒内正好是"最容易被卸载打断"的窗口 —— 最多 1 秒的编辑不该随切页消失。
         */
        await sync?.flush();
        sync?.stop();
        controller?.destroy();
      })();
    };
  }, []);

  // 徽标的判据是后缀本身:`BINANCE.HOST:` 就是"来自宿主"的承诺,即使 venue 认不出。
  const isHost = documentState.symbol.includes(HOST_MARK);
  const venue = isHost ? hostVenueOf(documentState.symbol) : undefined;
  const asOf = venue === undefined ? undefined : hostProviders?.[venue].lastAsOf();
  const source = isHost ? t('chart.source.host') : t('chart.source.direct');
  // 告警优先于文档来源:它说的是"刚才那次操作没成",而来源只是背景信息。
  const note = notice ?? documentNote(documentState, t);
  const retryable = status.kind === 'unavailable' || status.kind === 'unresolved';

  return (
    <div className="dsh-invest-chart-root">
      <div className="dsh-invest-chart-status" role="status" data-state={status.kind}>
        <span className="dsh-invest-chart-source">
          {source}
          {asOf === undefined ? '' : t('chart.source.asOf', { asOf: new Date(asOf).toISOString() })}
        </span>
        <span className="dsh-invest-chart-state">{statusText(status, t)}</span>
        {note === undefined ? null : <span className="dsh-invest-chart-note">{note}</span>}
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
