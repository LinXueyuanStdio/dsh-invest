/**
 * 1.0 插件作为消费者编译。只从 package.json 的公开入口解析刚生成的声明。
 * 这里的调用形状独立于实现，不能从待验证的方法反推 Parameters / ReturnType。
 */
import type { ReactNode } from 'react';
import type { ActionRegistry, InvestMarketSeam, InvestReadsService, InvestSeam, VenueManifest } from 'dsh-invest';
import type { InvestWorkbenchServiceLike } from 'dsh-invest/client/service';
import { currentColorScheme, subscribeColorScheme, upDownColorsOf } from 'dsh-invest/client';

type Off = () => void;
type Text = { zh: string; en: string };
type Params = Readonly<Record<string, unknown>>;
// 也保护可选成员。仅用结构赋值时，移除可选属性可能仍然通过。
type Keep<T, Keys extends keyof T> = Pick<T, Keys>;
type Client = Keep<InvestWorkbenchServiceLike,
  'version' | 'features' | 'sessionPanel' | 'session' | 'charts' | 'chart' | 'data' | 'quotes' | 'portfolios' | 'colorScheme'
  | 'alerts' | 'watchlistDocument' | 'history' | 'pages' | 'openInstrument' | 'watchlist' | 'nav'
  | 'onboarding' | 'preferences' | 'report' | 'update' | 'instrumentDetail' | 'registerWindowType'
  | 'registerWidget' | 'registerDataView' | 'providerConfigPanels' | 'openWindow' | 'closeWindow'
  | 'focusWindow' | 'updateWindow' | 'setActiveInstrument' | 'getSnapshot' | 'subscribe'>;
type Host = Keep<InvestSeam,
  'provideVenue' | 'provideVenues' | 'venues' | 'features' | 'credentialStore' | 'provideProviderConfig'
  | 'providerConfigs' | 'credentials' | 'provideDataset' | 'provideDatasets' | 'datasets' | 'homeDir'
  | 'provideScene' | 'provideSceneBinding' | 'scenes' | 'fetchBytes'>;
type Env = {
  t: (key: string, values?: Record<string, string | number>) => string;
  locale?: 'zh' | 'en';
  workspace?: string;
  sessionId?: string;
};
type Frame = {
  data: unknown; asOf: number; source?: string; version?: number; degraded?: true; stale?: true;
};
type Failure = { code: string; message: string; retryable: boolean; pendingFirstFrame?: boolean };
type Scene = {
  subscribe: (id: string, params: unknown, receive: (event: Frame) => void, error?: (error: Failure) => void,
    status?: (state: 'live' | 'retrying' | 'down') => void) => Off;
  peek: (id: string, params?: unknown) => Frame | undefined;
  refresh: (id: string, params?: unknown) => void;
};

declare const client: Client;
client satisfies {
  version: string;
  features: readonly string[];
  nav: {
    register: (entry: {
      id: string; title: string | (() => string); order?: number; keepAlive?: boolean;
      description?: string | (() => string); icon?: (size: number, selected: boolean) => ReactNode;
      component: (props: Env & { seat?: 'tab' | 'main' }) => ReactNode;
    }) => Off;
    show: (id: string) => boolean;
  };
  openInstrument: (target: { venue?: string; ticker: string; market?: string; name?: string },
    template?: string, name?: string) => boolean;
};
// 可选能力可缺席，但删除属性本身或收窄其能力会让已有插件编译失败。
client.data!.scene satisfies Scene;
client.pages! satisfies {
  register: <P>(registration: {
    kind: string; title?: (params: P, env: Env) => string;
    component: (props: Env & { params: P; back: Off }) => ReactNode;
  }) => Off;
  open: <P>(args: { kind: string; params: P; title?: string; sharedId?: string }) => string;
  back: () => boolean;
  closeAll: Off;
};

declare const host: Host;
host satisfies {
  features: readonly string[];
  provideVenue: (entry: VenueManifest) => Off & { replace: (entry: VenueManifest) => void };
  provideVenues: (entries: readonly VenueManifest[]) => Off;
  provideScene: (scene: {
    id: string; version: number; title: Text; validate: (data: unknown) => true | string;
    accept?: readonly string[]; order?: readonly string[]; push?: boolean; budgetMs?: number; minIntervalMs?: number;
  }) => Off;
  provideSceneBinding: (binding: {
    scene: string; sceneVersion: number; source: string; plugin?: string;
    available?: () => boolean | Promise<boolean>;
    supports?: (query: { params: unknown; workspace?: string }) => boolean | Promise<boolean>;
    adapt?: (data: unknown) => unknown;
  }) => Off;
  provideDataset: (provider: {
    id: string; title: Text; plugin?: string; minIntervalMs?: number; cacheTtlMs?: number;
    read: (ctx: { params: Params; signal: AbortSignal; workspace?: string }) => Promise<unknown>;
  }) => Off;
};

declare const actions: ActionRegistry;
actions.register satisfies (action: {
  name: string; side: 'client' | 'host'; title: string; args: Record<string, unknown>;
  idempotency: 'pure' | 'mutable'; run: (args: unknown) => Promise<unknown>;
}) => Off;
// 产业链按市场与标的查询目录。服务及目录可先后到达。
declare const market: InvestMarketSeam;
market.venues satisfies () => readonly { id: string }[];
market.catalog! satisfies () => undefined | {
  search: (query: {
    q: string; market?: string; classes?: readonly 'equity'[]; venues?: readonly string[];
    tickers?: readonly string[]; alternatives?: readonly string[]; industryCode?: string; limit?: number; cursor?: string;
  }) => {
    rows: readonly { venue: string; ticker: string; market?: string }[];
    revision: number; staleSlots: readonly string[]; nextCursor?: string;
  };
};
declare const reads: InvestReadsService;
type Result = { ok: true; data: unknown; asOf?: number; stale?: boolean }
  | { ok: false; code: string; message: string; retryable?: boolean };
type Options = { workspace?: string; signal?: AbortSignal };
reads satisfies {
  dataset: (id: string, params?: Params, options?: Options) => Promise<Result>;
  detail: (section: 'news' | 'announcements' | 'profile', query: {
    venue: string; ticker: string; market?: string; locale?: 'zh' | 'en'; limit?: number; cursor?: string;
  }, options?: Options) => Promise<Result>;
  hasDataset: (id: string) => boolean;
};

// 已发布的旧应用仍在浏览器入口读取这些值。
type Scheme = 'cn' | 'intl';
client.colorScheme! satisfies {
  getSnapshot: () => { scheme: Scheme; up: string; down: string };
  subscribe: (notify: Off) => Off;
};
currentColorScheme satisfies () => Scheme;
subscribeColorScheme satisfies (notify: Off) => Off;
upDownColorsOf satisfies (scheme?: Scheme) => { up: string; down: string };
