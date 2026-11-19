/**
 * 插件页(Plugins 设置页)上的三块投资贡献。
 *
 * 这一页是用户装完 workbench 最先看到的地方,而 workbench 自己**没有运行期
 * 代码**;所以「打开投资」「数据源总览」「每个 provider 的配置行页」都由核心以
 * 席位贡献的方式挂上去 —— 不为这一页新增一个包,也不让 workbench 变成有
 * client 半的组合包。
 *
 * 三条判据(与 `docs/architecture/24-workbench-plugin-page.md` 一致):
 *  1. **只在该去的时候画**:按钮要求 subject 是含内核行的 bundle、已启用,并且
 *     此刻真的能打开(有 `layout` 能力)—— 不画按下去没反应的按钮;
 *  2. **行页复用同一份表单**:`ProviderConfigEditor` 就是提供商配置页那一份,
 *     secret 留空不改、视图里永远没有 secret 值;
 *  3. **行页只给真有字段的源开**:今天注册了配置后端的是 binance / ccxt /
 *     longbridge / fmp / coingecko,其余源没有可配项,宿主不该给它们画齿轮。
 *
 * @module dsh-invest/client/plugin-page
 */

import { createElement, useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { NAMESPACE, PANEL_ID } from './constants.ts';
import { describeError } from '../shared/errors.ts';
import type { ProviderConfigApi, ProviderConfigList } from './provider-config-api.ts';
import type { ProviderStatusApi } from './provider-status-api.ts';
import type { ProviderStatusEntry, ProviderStatusList } from '../shared/provider-status.ts';
import type { ProviderConfigView } from '../shared/provider-config.ts';
import { ProviderConfigEditor } from './components/provider-settings.tsx';
import { currentInvestService } from './invest/current.ts';
import type { InvestSettingsStore } from './settings.ts';
import type { LocaleSource } from './locale-source.ts';
import { entrySeated, slotsOf } from './services.ts';
import { getShell } from './shell.ts';
import { readLastPath } from './path-storage.ts';
import { withSessionHeader } from './session.ts';
import type { ClientCtx } from './types.ts';
import { useInvestKit } from './viewkit.ts';

/** 头部动作的席位 id。 */
const ACTIONS_ID = 'dsh-invest/open-invest';

/** 开箱装的组合包;它是 workbench 页的 keyed 席位 key。 */
export const WORKBENCH_BUNDLE = 'dsh-invest-workbench';

/**
 * 注册了配置后端的 provider 包。
 *
 * 行页的 key 是 `<bundle>#<rowId>`,而宿主要求「先有这个 key 才画齿轮」;所以
 * 这份名单必须与真正注册 `provideProviderConfig` 的包一致。没有字段的源不登记,
 * 免得齿轮打开是一张空页 —— 名单的守卫见 `tests/client/plugin-page.spec.tsx`。
 */
export const CONFIGURABLE_PROVIDERS = [
  'dsh-invest-provider-binance',
  'dsh-invest-provider-ccxt',
  'dsh-invest-provider-longbridge',
  'dsh-invest-provider-fmp',
  'dsh-invest-provider-coingecko',
] as const;

/** `/health` 里这一页用得上的三项。 */
export interface PluginHealth {
  readonly venues?: number;
  readonly storage?: 'ready' | 'uninitialized' | 'unavailable' | string;
  readonly version?: string;
}

/** 打开投资页的能力面。 */
export interface OpenInvestSeat {
  subscribe(listener: () => void): () => void;
  /** 此刻能不能打开;不能时按钮不画。 */
  getSnapshot(): boolean;
  open(): void;
}

/** 组件需要的环境能力(测试注入用,生产由 `installPluginPage` 组装)。 */
export interface PluginPageBindings {
  readonly localeSource: LocaleSource;
  readonly settings: InvestSettingsStore;
  readonly open: OpenInvestSeat;
  /** 缺省取壳上的客户端。 */
  readonly providerConfigs?: ProviderConfigApi;
  /** 缺省取壳上的状态客户端。 */
  readonly providerStatus?: ProviderStatusApi;
  /** 缺省请求 `/dsh-invest/health`。 */
  readonly health?: () => Promise<PluginHealth>;
  readonly warn?: (message: string) => void;
}

/** 宿主 detail 槽传进来的 subject(只读我们需要的字段)。 */
interface SubjectLike {
  readonly kind?: string;
  readonly pkg?: {
    readonly name?: string;
    readonly enabled?: boolean;
    readonly rows?: readonly { readonly rowId?: string; readonly moduleName?: string }[];
  };
}

/** 从 subject 里取 bundle;不是 bundle 页就没有可画的。 */
function bundleOf(subject: unknown): SubjectLike['pkg'] | undefined {
  if (typeof subject !== 'object' || subject === null) return undefined;
  const candidate = subject as SubjectLike;
  return candidate.kind === 'bundle' ? candidate.pkg : undefined;
}

/** 这一包的行里有没有内核 —— 用行判定,不硬编码 workbench 包名。 */
function carriesCore(pkg: NonNullable<SubjectLike['pkg']>): boolean {
  return pkg.rows?.some((row) => row.rowId === NAMESPACE || row.moduleName === NAMESPACE) === true;
}

/**
 * 宿主 `layout` 面里我们会用到的那一部分。
 *
 * 只认 `selectPanel`:插件页占着主列,离开它、回到对话是打开投资的第一步。
 */
interface LayoutFace {
  selectPanel(panelId: string | null): void;
}

/** 形状再证:证不过就当没有这个能力。 */
function layoutFaceOf(value: unknown): LayoutFace | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const face = value as { selectPanel?: unknown };
  return typeof face.selectPanel === 'function'
    ? face as unknown as LayoutFace
    : undefined;
}

/**
 * 造一个「打开投资」的能力。
 *
 * 落位顺序(见 24 §3.1):
 *  1. 左栏全局面板已固定 → `layout.selectPanel(PANEL_ID)`(不依赖在屏会话);
 *  2. 否则先 `layout.selectPanel(null)` 回到对话,再 `shell.navigate(上次那页)`;
 *  3. 没有 `layout` 就不提供这个能力 —— 按钮不画。
 * @param ctx - 客户端 context(`layout` 走动态注入)。
 * @param settings - 偏好(读 `pinToSidebar`)。
 * @param warn - 诊断出口。
 * @returns 能力面。
 */
export function createOpenInvest(
  ctx: ClientCtx,
  settings: InvestSettingsStore,
  warn: (message: string) => void,
): OpenInvestSeat {
  let layout: LayoutFace | undefined;
  const listeners = new Set<() => void>();
  const publish = (): void => {
    for (const listener of [...listeners]) listener();
  };
  if (typeof ctx.inject === 'function') {
    ctx.inject(['layout'], (injected) => {
      layout = layoutFaceOf(injected.get('layout'));
      publish();
      return () => {
        layout = undefined;
        publish();
      };
    });
  }
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => layout !== undefined && getShell() !== undefined,
    open() {
      const face = layout;
      const shell = getShell();
      if (face === undefined || shell === undefined) return;
      if (settings.getSnapshot().pinToSidebar) {
        try {
          face.selectPanel(PANEL_ID);
          return;
        } catch (error) {
          // 面板这一刻没注册(偏好刚关、席位被占):退回 tab,而不是什么都不做。
          warn(`打开左栏投资面板失败,改走 tab:${describeError(error)}`);
        }
      }
      try {
        face.selectPanel(null);
      } catch (error) {
        warn(`离开插件页失败,无法打开投资:${describeError(error)}`);
        return;
      }
      const last = readLastPath();
      shell.navigate(last !== undefined && shell.paths().includes(last) ? last : 'chart');
    },
  };
}

/** 默认的健康读取:与 provider-config 同一条同源路由。 */
async function fetchHealth(): Promise<PluginHealth> {
  const response = await globalThis.fetch('/dsh-invest/health', {
    method: 'GET',
    headers: withSessionHeader(),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await response.json() as Record<string, unknown>;
  const venues = typeof body['venues'] === 'object' && body['venues'] !== null
    ? (body['venues'] as Record<string, unknown>)['count']
    : undefined;
  const storage = typeof body['storage'] === 'object' && body['storage'] !== null
    ? (body['storage'] as Record<string, unknown>)['state']
    : undefined;
  return {
    ...(typeof venues === 'number' ? { venues } : {}),
    ...(typeof storage === 'string' ? { storage } : {}),
    ...(typeof body['version'] === 'string' ? { version: body['version'] } : {}),
  };
}

/** 一次读取的落地状态;没有「永恒的转圈」,也没有假装读到的零。 */
type Read<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'unavailable' }
  | { readonly status: 'failed'; readonly message: string };

/** 读一次 health。 */
function useHealth(bindings: PluginPageBindings): { read: Read<PluginHealth>; reload: () => void } {
  const [read, setRead] = useState<Read<PluginHealth>>({ status: 'loading' });
  const [revision, setRevision] = useState(0);
  const run = bindings.health ?? fetchHealth;
  useEffect(() => {
    let live = true;
    setRead({ status: 'loading' });
    run().then(
      (value) => { if (live) setRead({ status: 'ready', value }); },
      (error: unknown) => { if (live) setRead({ status: 'failed', message: describeError(error) }); },
    );
    return () => { live = false; };
  }, [run, revision]);
  return { read, reload: () => { setRevision((count) => count + 1); } };
}

/** 读一次 provider 配置列表。 */
function useProviderList(bindings: PluginPageBindings): { read: Read<ProviderConfigList>; reload: () => void } {
  const api = bindings.providerConfigs ?? getShell()?.providerConfigs;
  const [read, setRead] = useState<Read<ProviderConfigList>>(
    api === undefined ? { status: 'unavailable' } : { status: 'loading' },
  );
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => { setRevision((count) => count + 1); }, []);
  useEffect(() => {
    if (api === undefined) {
      setRead({ status: 'unavailable' });
      return undefined;
    }
    let live = true;
    setRead({ status: 'loading' });
    api.list().then(
      (value) => { if (live) setRead({ status: 'ready', value }); },
      (error: unknown) => { if (live) setRead({ status: 'failed', message: describeError(error) }); },
    );
    return () => { live = false; };
  }, [api, revision]);
  return { read, reload };
}

/** 读一次 provider 状态表(总览卡的「数据源」用它)。 */
function useStatusList(bindings: PluginPageBindings): Read<ProviderStatusList> {
  const api = bindings.providerStatus ?? getShell()?.providerStatus;
  const [read, setRead] = useState<Read<ProviderStatusList>>(api === undefined ? { status: 'unavailable' } : { status: 'loading' });
  useEffect(() => {
    if (api === undefined) {
      setRead({ status: 'unavailable' });
      return undefined;
    }
    let live = true;
    setRead({ status: 'loading' });
    api.list().then(
      (value) => { if (live) setRead({ status: 'ready', value }); },
      (error: unknown) => { if (live) setRead({ status: 'failed', message: describeError(error) }); },
    );
    return () => { live = false; };
  }, [api]);
  return read;
}

/** 一行统计:标签 + 值(值可能还在读)。 */
function Stat(props: { label: string; value: string | undefined; pending: boolean }): ReactElement {
  return createElement('div', { className: 'dsh-invest-settings-row' },
    createElement('span', { className: 'dsh-invest-settings-label' }, props.label),
    createElement('span', { className: 'dsh-invest-settings-value' }, props.pending ? '…' : props.value ?? '—'));
}

/** 一条可重试的失败说明。 */
function ReadFailure(props: { message: string; label: string; t: (key: string, params?: Record<string, string | number>) => string; onRetry: () => void }): ReactElement {
  return createElement('div', { className: 'dsh-invest-provider-config-note', role: 'status' },
    createElement('p', { className: 'dsh-invest-dialog-error' }, props.t(props.label, { message: props.message })),
    createElement(Button, { variant: 'ghost', size: 'sm', icon: createElement(RefreshCw, { size: 13, 'aria-hidden': true }), onClick: props.onRetry }, props.t('pluginPage.retry')));
}

/**
 * 头部动作:打开投资。
 *
 * 宿主把它渲染在更新/卸载/开关之前;不是自己这包、没启用、或此刻打不开时返回
 * null —— 页面不会出现一个按下去没反应的按钮。
 * @param props.subject - 宿主给的页面 subject。
 * @param props.bindings - 环境能力。
 * @returns 按钮或 null。
 */
export function OpenInvestAction({ subject, bindings }: { readonly subject?: unknown; readonly bindings: PluginPageBindings }): ReactElement | null {
  const kit = useInvestKit(bindings.localeSource, NAMESPACE);
  const canOpen = useSyncExternalStore(bindings.open.subscribe, bindings.open.getSnapshot, bindings.open.getSnapshot);
  const pkg = bundleOf(subject);
  if (pkg === undefined || pkg.enabled !== true || !carriesCore(pkg) || !canOpen) return null;
  return createElement(Button, {
    variant: 'outline',
    size: 'sm',
    icon: createElement(TrendingUp, { size: 13, 'aria-hidden': true }),
    onClick: () => { bindings.open.open(); },
  }, kit.t('pluginPage.openInvest'));
}

/**
 * workbench 页的配置区:数据源总览 + 两个入口。
 *
 * 刻意**不**放逐源开关与密钥:开关是宿主那一列行自己的,密钥属于某个源的行页。
 * 这里只回答「装了什么、能用多少、去哪里」。
 * @param props.view - 宿主只请求 `page`。
 * @param props.bindings - 环境能力。
 * @returns 卡片。
 */
export function WorkbenchOverview({ view, bindings }: { readonly view?: string; readonly bindings: PluginPageBindings }): ReactElement | null {
  const kit = useInvestKit(bindings.localeSource, NAMESPACE);
  const health = useHealth(bindings);
  const providers = useProviderList(bindings);
  const statuses = useStatusList(bindings);
  const canOpen = useSyncExternalStore(bindings.open.subscribe, bindings.open.getSnapshot, bindings.open.getSnapshot);
  if (view !== undefined && view !== 'page') return null;

  const listed = providers.read.status === 'ready' ? providers.read.value.providers : undefined;
  const configured = listed?.filter((entry) => entry.configured).length;
  const total = listed?.length;
  const storage = health.read.status === 'ready' ? health.read.value.storage : undefined;
  const storageLabel = storage === 'ready' ? kit.t('pluginPage.storageReady')
    : storage === 'uninitialized' ? kit.t('pluginPage.storageUninitialized')
      : storage === 'unavailable' ? kit.t('pluginPage.storageUnavailable')
        : storage === undefined ? undefined : kit.t('pluginPage.storageUnknown');
  const onboarding = currentInvestService()?.onboarding;

  return createElement('div', { className: 'dsh-invest-settings', 'data-testid': 'plugin-overview' },
    createElement('div', { className: 'dsh-invest-settings-group' },
      createElement('span', { className: 'dsh-invest-settings-group-label' }, kit.t('pluginPage.overviewTitle')),
      createElement('p', { className: 'dsh-invest-settings-lede' }, kit.t('pluginPage.overviewDesc')),
      createElement(Stat, {
        label: kit.t('pluginPage.statVenues'),
        pending: health.read.status === 'loading',
        value: health.read.status === 'ready' && health.read.value.venues !== undefined
          ? kit.t('pluginPage.venuesValue', { count: health.read.value.venues })
          : undefined,
      }),
      createElement(Stat, {
        label: kit.t('pluginPage.statSources'),
        pending: statuses.status === 'loading',
        value: statuses.status === 'ready'
          ? kit.t('pluginPage.sourcesValue', {
            count: statuses.value.providers.length,
            configured: statuses.value.providers.filter((entry) => entry.configured).length,
          })
          : undefined,
      }),
      createElement(Stat, {
        label: kit.t('pluginPage.statProviders'),
        pending: providers.read.status === 'loading',
        value: total === undefined ? undefined
          : total === 0 ? kit.t('pluginPage.providersEmpty')
            : kit.t('pluginPage.providersValue', { configured: configured ?? 0, total }),
      }),
      createElement(Stat, { label: kit.t('pluginPage.statStorage'), pending: health.read.status === 'loading', value: storageLabel }),
      health.read.status === 'failed'
        ? createElement(ReadFailure, { message: health.read.message, label: 'pluginPage.healthFailed', t: kit.t, onRetry: health.reload })
        : null,
      providers.read.status === 'failed'
        ? createElement(ReadFailure, { message: providers.read.message, label: 'pluginPage.providersFailed', t: kit.t, onRetry: providers.reload })
        : null,
      createElement('div', { className: 'dsh-invest-dialog-actions' },
        canOpen
          ? createElement(Button, {
            variant: 'primary',
            size: 'sm',
            icon: createElement(TrendingUp, { size: 13, 'aria-hidden': true }),
            onClick: () => { bindings.open.open(); },
          }, kit.t('pluginPage.openInvest'))
          : null,
        onboarding === undefined
          ? null
          : createElement(Button, {
            variant: 'outline',
            size: 'sm',
            onClick: () => { onboarding.request(); },
          }, kit.t('pluginPage.onboarding'))),
      createElement('p', { className: 'dsh-invest-settings-hint' }, kit.t('pluginPage.sourcesHint'))));
}

/** 一个包当前的运行归属与用量。 */
interface ProviderUsage {
  readonly state: 'loading' | 'ready' | 'missing' | 'failed' | 'unavailable';
  readonly entry?: ProviderStatusEntry;
  readonly message?: string;
}

/**
 * 读这个包的 venue 归属与「被几张图使用」。
 *
 * 「在用」只数图库文档里的标的:`FMP:AAPL` 的前缀就是 venue。读不到图表列表时
 * 只是不显示这个数字,不把整行状态判成失败 —— 配置表单仍然可用。
 * @param packageName - 行页对应的 provider 包名。
 * @param bindings - 环境能力。
 * @returns 状态与重试入口。
 */
function useProviderUsage(packageName: string, bindings: PluginPageBindings): { usage: ProviderUsage; reload: () => void } {
  const api = bindings.providerStatus ?? getShell()?.providerStatus;
  const [usage, setUsage] = useState<ProviderUsage>(api === undefined ? { state: 'unavailable' } : { state: 'loading' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (api === undefined) {
      setUsage({ state: 'unavailable' });
      return undefined;
    }
    let live = true;
    setUsage({ state: 'loading' });
    void (async () => {
      try {
        const list = await api.list();
        if (!live) return;
        const entry = list.providers.find((one) => one.package === packageName);
        if (entry === undefined) {
          setUsage({ state: 'missing' });
          return;
        }
        if (live) setUsage({ state: 'ready', entry });
      } catch (error) {
        if (live) setUsage({ state: 'failed', message: describeError(error) });
      }
    })();
    return () => { live = false; };
  }, [api, packageName, revision]);
  return { usage, reload: () => { setRevision((count) => count + 1); } };
}

/** 一行运行归属:几个源、几张图在用、配置好没有。 */
function UsageLine({ usage, kit, onRetry }: {
  readonly usage: ProviderUsage;
  readonly kit: { t: (key: string, params?: Record<string, string | number>) => string };
  readonly onRetry: () => void;
}): ReactElement | null {
  if (usage.state === 'unavailable' || usage.state === 'loading') return null;
  if (usage.state === 'failed') {
    return createElement(ReadFailure, {
      message: usage.message ?? '',
      label: 'providerPage.statusFailed',
      t: kit.t,
      onRetry,
    });
  }
  if (usage.state === 'missing' || usage.entry === undefined) {
    return createElement('p', {
      className: 'dsh-invest-provider-config-note',
      'data-testid': 'plugin-provider-status',
      'data-state': 'missing',
    }, kit.t('providerPage.statusMissing'));
  }
  const entry = usage.entry;
  const parts = [
    entry.venues.length === 0 ? undefined : kit.t('providerPage.statusVenues', { count: entry.venues.length }),
    entry.inUse.charts === 0 ? undefined : kit.t('providerPage.statusInUseCharts', { count: entry.inUse.charts }),
    entry.inUse.watchlist === 0 ? undefined : kit.t('providerPage.statusInUseWatchlist', { count: entry.inUse.watchlist }),
    entry.configured ? kit.t('providerPage.statusConfigured') : kit.t('providerPage.statusNotConfigured'),
  ].filter((part): part is string => part !== undefined);
  const clock = entry.health?.lastSuccess === undefined
    ? undefined
    : new Date(entry.health.lastSuccess).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return createElement('div', { className: 'dsh-invest-provider-status' },
    createElement('p', {
      className: 'dsh-invest-provider-config-note',
      'data-testid': 'plugin-provider-status',
      'data-state': entry.configured ? 'configured' : 'missing',
    }, parts.join(' · ')),
    entry.health?.lastError === undefined
      ? clock === undefined
        ? null
        : createElement('p', { className: 'dsh-invest-provider-config-note', 'data-state': 'configured' },
          kit.t('providerPage.statusLastSuccess', { time: clock }))
      : createElement('p', {
        className: 'dsh-invest-provider-config-note dsh-invest-dialog-error',
        'data-state': 'failed',
        'data-testid': 'plugin-provider-last-error',
      }, kit.t('providerPage.statusLastError', {
        venue: entry.health.lastError.venue,
        message: entry.health.lastError.message,
      })));
}

/**
 * 一个 provider 包的行页:该包注册的全部配置视图。
 *
 * 页头(标题、描述、行 id)由宿主画,这里只画「能配什么」;保存复用
 * {@link ProviderConfigEditor},与投资面板里的提供商配置页是同一份实现。
 * @param props.view - 宿主只请求 `page`。
 * @param props.packageName - 这个行页对应的 provider 包名(注册时闭包给定)。
 * @param props.bindings - 环境能力。
 * @returns 行页。
 */
export function ProviderRowPage({ view, packageName, bindings }: { readonly view?: string; readonly packageName: string; readonly bindings: PluginPageBindings }): ReactElement | null {
  const kit = useInvestKit(bindings.localeSource, NAMESPACE);
  const { read, reload } = useProviderList(bindings);
  const usage = useProviderUsage(packageName, bindings);
  const api = bindings.providerConfigs ?? getShell()?.providerConfigs;
  if (view !== undefined && view !== 'page') return null;

  if (api === undefined || read.status === 'unavailable') {
    return createElement('p', { className: 'dsh-invest-settings-note', role: 'status' }, kit.t('prefs.providers.unavailable'));
  }
  if (read.status === 'loading') {
    return createElement('p', { className: 'dsh-invest-settings-note', role: 'status' }, kit.t('providerPage.loading'));
  }
  if (read.status === 'failed') {
    return createElement(ReadFailure, { message: read.message, label: 'providerPage.error', t: kit.t, onRetry: reload });
  }
  const views = read.value.providers.filter((entry) => entry.plugin === packageName);
  if (views.length === 0) {
    return createElement('p', { className: 'dsh-invest-settings-note', role: 'status' }, kit.t('providerPage.empty'));
  }
  const panels = currentInvestService()?.providerConfigPanels.list();
  return createElement('div', { className: 'dsh-invest-provider-config', 'data-testid': `plugin-provider-${packageName}` },
    createElement(UsageLine, { usage: usage.usage, kit, onRetry: usage.reload }),
    ...views.map((entry) => createElement('section', {
      key: entry.id,
      className: 'dsh-invest-provider-config-form',
      'data-provider': entry.id,
    },
    createElement('h4', { className: 'dsh-invest-provider-config-title' }, kit.text(entry.label)),
    statusLine(entry, kit),
    createElement(ProviderConfigEditor, {
      view: entry,
      api,
      t: kit.t,
      testIdPrefix: `plugin-provider-${entry.id}`,
      ...(panels === undefined ? {} : { panels }),
    }))));
}

/** 一条 provider 配置的状态行:已配置(带掩码)或未配置(说明会从哪个环境变量读)。 */
function statusLine(
  entry: ProviderConfigView,
  kit: { t: (key: string, params?: Record<string, string | number>) => string },
): ReactElement {
  const masked = Object.values(entry.secrets).find((secret) => secret.configured)?.masked;
  const env = entry.fields.find((field) => field.kind === 'secret' && field.env !== undefined)?.env;
  const text = entry.configured
    ? masked === undefined ? kit.t('providerPage.configured') : kit.t('providerPage.configuredMasked', { masked })
    : env === undefined ? kit.t('providerPage.notConfigured') : kit.t('providerPage.envFallback', { env });
  return createElement('p', {
    className: 'dsh-invest-provider-config-note',
    'data-state': entry.configured ? 'configured' : 'missing',
  }, text);
}

/** 一次安装需要的东西。 */
export interface InstallPluginPageDeps {
  readonly localeSource: LocaleSource;
  readonly settings: InvestSettingsStore;
  readonly warn: (message: string) => void;
  /** 测试注入:provider 配置客户端。 */
  readonly providerConfigs?: ProviderConfigApi;
  /** 测试注入:provider 状态客户端。 */
  readonly providerStatus?: ProviderStatusApi;
  /** 测试注入:健康读取。 */
  readonly health?: () => Promise<PluginHealth>;
}

/** 一个包 × 一个 bundle 的 row 页 key。 */
function rowKey(bundle: string, packageName: string): string {
  return `${bundle}#${packageName}`;
}

/**
 * 把三块贡献挂到插件页上;每一块都是 effect/席位注册,卸载时自动撤。
 * @param ctx - 客户端 context。
 * @param deps - 语言面、偏好与可注入的测试面。
 */
export function installPluginPage(ctx: ClientCtx, deps: InstallPluginPageDeps): void {
  const slots = slotsOf(ctx);
  if (slots === undefined) return;
  const open = createOpenInvest(ctx, deps.settings, deps.warn);
  const bindings: PluginPageBindings = {
    localeSource: deps.localeSource,
    settings: deps.settings,
    open,
    ...(deps.providerConfigs === undefined ? {} : { providerConfigs: deps.providerConfigs }),
    ...(deps.providerStatus === undefined ? {} : { providerStatus: deps.providerStatus }),
    ...(deps.health === undefined ? {} : { health: deps.health }),
    warn: deps.warn,
  };
  /*
   * 头部动作。`entrySeated` 必须在注入回调**内部**再判一次:同一次挂载里可能
   * 已经有别的实例先注册了(与窗口层同一条理由)。
   */
  ctx.effect(() => slots.inject('plugins.detail.actions', () => {
    if (entrySeated(ctx, 'plugins.detail.actions', ACTIONS_ID)) return undefined;
    return slots.register(
      { name: 'plugins.detail.actions', id: ACTIONS_ID, locale: NAMESPACE },
      (props?: { subject?: unknown }) => createElement(OpenInvestAction, { subject: props?.subject, bindings }),
    );
  }), 'dsh-invest: plugin page action');

  /* workbench 的配置区:只放总览与入口。 */
  ctx.effect(() => slots.inject('plugins.bundle.config', () => {
    if (entrySeated(ctx, 'plugins.bundle.config', WORKBENCH_BUNDLE)) return undefined;
    return slots.register(
      { name: 'plugins.bundle.config', key: WORKBENCH_BUNDLE, locale: NAMESPACE },
      (props?: { view?: string }) => createElement(WorkbenchOverview, { view: props?.view, bindings }),
    );
  }), 'dsh-invest: workbench overview');

  /*
   * 每个可配置 provider 的行页。两种宿主组合都要覆盖:
   *  · 装 workbench(行属于 workbench 的 patch);
   *  · 单独装某个 provider(它的 patch 自己声明同名行)。
   * 其余源没有配置后端,不登记 —— 没有字段就不该有齿轮。
   */
  for (const packageName of CONFIGURABLE_PROVIDERS) {
    for (const bundle of new Set([WORKBENCH_BUNDLE, packageName])) {
      const key = rowKey(bundle, packageName);
      ctx.effect(() => slots.inject('plugins.row.config', () => {
        if (entrySeated(ctx, 'plugins.row.config', key)) return undefined;
        return slots.register(
          { name: 'plugins.row.config', key, locale: NAMESPACE },
          (props?: { view?: string }) => createElement(ProviderRowPage, { view: props?.view, packageName, bindings }),
        );
      }), `dsh-invest: provider page ${key}`);
    }
  }
}
