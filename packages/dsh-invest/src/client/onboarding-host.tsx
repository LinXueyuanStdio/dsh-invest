/**
 * 首跑引导的容器：状态读取、自动弹出、工作区选择与预填。
 *
 * 弹窗本身是纯展示组件（`onboarding-dialog.tsx`）；这里负责把宿主服务接进来。
 * 服务在 `apply` 里用 `ctx.inject` 动态注入，再通过模块级 face 交给组件树 ——
 * 组件不能调用 `ctx.inject`，也不该为了四个可选服务把整页的 props 链加宽。
 *
 * 失败开放：服务缺席时照常画界面，只是弹不出「开始引导」；读取状态失败按
 * `new` 处理（宁可多弹一次，也不假装引导过）。
 *
 * @module dsh-invest/client/onboarding-host
 */

import {
  createElement, Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  OnboardingAnswers,
  OnboardingGoal,
  OnboardingMarket,
} from '../shared/onboarding.ts';
import { currentInvestService } from './invest/current.ts';
import type { InvestPagesApi } from './invest/pages.ts';
import type { PageSeat } from '../shared/pages.ts';
import { ONBOARDING_PAGE } from '../shared/pages.ts';
import { buildOnboardingPrompt } from './onboarding-prompt.ts';
import { prefillOnboardingSession, type OnboardingServices } from './onboarding-flow.ts';
import { createOnboardingApi, type OnboardingApi, type OnboardingSnapshot } from './onboarding-api.ts';
import { coachSeen, markCoachSeen, touchCoachActive } from './coach-storage.ts';
import {
  clearOnboardingFlow,
  setOnboardingFlow,
  type OnboardingFlowValue,
} from './onboarding-surface.ts';
import type { Translate } from './i18n.ts';
import { OnboardingDialog } from './components/onboarding-dialog.tsx';

/** 运行期依赖；`apply` 注入服务后填上。 */
export interface OnboardingRuntime {
  readonly api: OnboardingApi;
  readonly services: OnboardingServices;
}

let runtime: OnboardingRuntime | undefined;
/** 草稿面可能比基础面先到（反过来也可能），先存着等另一边。 */
let pendingDraft: { conversation: unknown; sessions: unknown } | undefined;
/** 两个席位可能同时挂载，弹窗只允许一个实例自动弹。 */
let dialogClaimed = false;
/** 两个席位只允许一条「继续上手」提示。 */
let resumeClaimed = false;
const RESUME_KEY = 'dsh-invest:onboarding:resume:v1';
const runtimeListeners = new Set<() => void>();

/** 运行期依赖变化时通知（注入可能晚于组件挂载）。 */
function notifyRuntime(): void {
  for (const listener of [...runtimeListeners]) listener();
}

/** 订阅「运行期依赖是否已接上」。 */
export function subscribeOnboardingRuntime(listener: () => void): () => void {
  runtimeListeners.add(listener);
  return () => { runtimeListeners.delete(listener); };
}

/** 运行期依赖是否已接上（快照）。 */
export function onboardingRuntimeReady(): boolean {
  return runtime !== undefined;
}

/**
 * 形状再证：四个服务缺一个就当没有引导能力。
 * @param values - 按服务名取到的值。
 * @returns 收窄后的服务面，或 undefined。
 */
export function onboardingServicesOf(values: {
  uiWorkspace: unknown;
  workspaces: unknown;
  conversation?: unknown;
  sessions?: unknown;
}): OnboardingServices | undefined {
  const uiWorkspace = values.uiWorkspace as {
    startSession?: unknown;
    pickDirectory?: unknown;
  } | undefined;
  const workspaces = values.workspaces as {
    list?: { getSnapshot?: unknown };
    initializeDefault?: unknown;
    create?: unknown;
  } | undefined;
  const missing: string[] = [];
  if (typeof uiWorkspace?.startSession !== 'function') missing.push('uiWorkspace.startSession');
  if (typeof workspaces?.list?.getSnapshot !== 'function'
    || typeof workspaces.initializeDefault !== 'function'
    || typeof workspaces.create !== 'function') missing.push('workspaces');
  if (missing.length > 0) return undefined;
  const conversation = values.conversation as {
    input?: { requestDraftInitialization?: unknown };
  } | undefined;
  const sessions = values.sessions as { retain?: unknown } | undefined;
  return {
    uiWorkspace: uiWorkspace as OnboardingServices['uiWorkspace'],
    workspaces: workspaces as OnboardingServices['workspaces'],
    ...(typeof conversation?.input?.requestDraftInitialization === 'function'
      ? { conversation: conversation as NonNullable<OnboardingServices['conversation']> }
      : {}),
    ...(typeof sessions?.retain === 'function'
      ? { sessions: sessions as NonNullable<OnboardingServices['sessions']> }
      : {}),
  };
}

/**
 * 草稿初始化面可能比基础服务晚到（它属于会话 UI 的层）：到了就补进当前 runtime，
 * 让「预填」自愈，无需刷新页面。
 * @param values - conversation / sessions 两个服务。
 * @returns 撤销增量；基础 runtime 不在时是空操作。
 */
export function attachOnboardingDraft(values: { conversation: unknown; sessions: unknown }): () => void {
  pendingDraft = values;
  if (runtime === undefined) {
    return () => { if (pendingDraft === values) pendingDraft = undefined; };
  }
  const merged = onboardingServicesOf({
    uiWorkspace: runtime.services.uiWorkspace,
    workspaces: runtime.services.workspaces,
    conversation: values.conversation,
    sessions: values.sessions,
  });
  if (merged === undefined) return () => { /* 形状不符 */ };
  const previous = runtime;
  runtime = { ...previous, services: merged };
  notifyRuntime();
  return () => {
    if (runtime !== undefined && runtime.services === merged) runtime = previous;
    notifyRuntime();
  };
}

/**
 * 接上运行期依赖。
 * @param values - 注入到的四个服务。
 * @param api - `/onboarding` 客户端。
 * @returns 撤销函数；形状不符时不写 face。
 */
export function attachOnboardingRuntime(values: {
  uiWorkspace: unknown;
  workspaces: unknown;
}, api: OnboardingApi, warn?: (message: string) => void): () => void {
  const services = onboardingServicesOf({
    ...values,
    ...(pendingDraft === undefined ? {} : pendingDraft),
  });
  if (services === undefined) {
    warn?.('首次引导的服务形状不符（uiWorkspace.startSession / workspaces）');
    return () => { /* 形状不符：保持未接上 */ };
  }
  const attached: OnboardingRuntime = { api, services };
  runtime = attached;
  notifyRuntime();
  return () => {
    if (runtime !== attached) return;
    runtime = undefined;
    notifyRuntime();
  };
}

/** 当前运行期依赖。 */
export function onboardingRuntime(): OnboardingRuntime | undefined {
  return runtime;
}

/** 从路径取一个可显示的名字（浏览器侧不能用 node:path）。 */
function baseName(path: string): string {
  const parts = path.split(/[\\/]/u).filter((one) => one !== '');
  return parts[parts.length - 1] ?? path;
}

/** 订阅「用户点了重开」。用回调而不是快照：重复点击也要能重新打开。 */
function useOnboardingRequest(listener: () => void): void {
  const face = currentInvestService()?.onboarding;
  const stable = useCallback(listener, [listener]);
  useEffect(() => {
    if (face === undefined) return undefined;
    return face.subscribe(stable);
  }, [face, stable]);
}

/** 宿主给的入参。 */
export interface OnboardingHostProps {
  readonly t: Translate;
  /** 当前会话的工作区（绝对路径）。 */
  readonly workspace?: string;
  /**
   * 页面栈：窄屏把引导做成整页压进去；宽屏仍弹窗。
   * 两个席位都会挂这个容器；只有 `seat === 'tab'` 能承载页面栈整页。
   */
  readonly pages?: InvestPagesApi;
  /** 工作台当前是不是窄档（导航翻到底部）；`undefined` = 还没量到。 */
  readonly narrow?: boolean;
  /** 当前席位（右栏 tab / 左栏 main 面板）。 */
  readonly seat?: PageSeat;
  /** 是否允许自动打开。 */
  readonly autoOpen?: boolean;
}

/**
 * 首跑引导容器。宽屏渲染弹窗；窄屏把同一份表单作为页面栈整页打开。
 * @param props - 翻译函数、工作区、页面栈与窄档信号。
 * @returns 弹窗 / 页面入口 / 状态标记。
 */
export function OnboardingHost(props: OnboardingHostProps): ReactElement | null {
  const { t } = props;
  const autoOpen = props.autoOpen ?? true;
  const [snapshot, setSnapshot] = useState<OnboardingSnapshot | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [openRequest, setOpenRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [fallback, setFallback] = useState<{ prompt: string; copied: boolean } | undefined>(undefined);
  const [choice, setChoice] = useState<{ id?: string; path?: string }>({});
  const [resumeDismissed, setResumeDismissed] = useState<boolean>(() => {
    try { return globalThis.localStorage?.getItem(RESUME_KEY) === '1'; } catch { return false; }
  });
  const [showResume, setShowResume] = useState(false);
  const [seenReceipt, setSeenReceipt] = useState<boolean>(() => coachSeen('receipt'));
  const [receiptSymbol, setReceiptSymbol] = useState<string | undefined>(undefined);
  const autoOpened = useRef(false);
  const pageId = useRef<string | undefined>(undefined);
  const answersRef = useRef<{ markets: OnboardingMarket[]; goal: OnboardingGoal }>({ markets: [], goal: 'watch' });
  const flowRef = useRef<OnboardingFlowValue | undefined>(undefined);
  const restartRef = useRef<() => void>(() => { /* 等下面装配 */ });
  const ready = useSyncExternalStore(subscribeOnboardingRuntime, onboardingRuntimeReady, onboardingRuntimeReady);
  useOnboardingRequest(() => { restartRef.current(); });
  useEffect(() => () => { dialogClaimed = false; }, []);
  useEffect(() => () => {
    const api = props.pages;
    const id = pageId.current;
    if (api === undefined || id === undefined) return;
    pageId.current = undefined;
    if (api.top()?.id === id) api.back();
  }, [props.pages]);
  useEffect(() => { touchCoachActive(); }, []);

  /*
   * 页面被 Esc/外部退栈时，宿主也要松手：否则下一次 auto-open 会以为页面还在。
   * 不在这里补写 dismissed —— 页面自己的 header/Esc 已经接管；真被别处弹掉，
   * 下次打开再问一遍是更安全的结果。
   */
  useEffect(() => {
    const api = props.pages;
    if (api === undefined) return undefined;
    return api.subscribe(() => {
      const id = pageId.current;
      if (id === undefined) return;
      if (api.stack().some((entry) => entry.id === id)) return;
      pageId.current = undefined;
      setFallback(undefined);
    });
  }, [props.pages]);

  /* 完成回执：需要图上的标的；取不到就只说画像已存。 */
  useEffect(() => {
    if (seenReceipt || snapshot?.status !== 'started' || snapshot.profile === undefined) return undefined;
    let live = true;
    const headers: Record<string, string> = {};
    if (props.workspace !== undefined) headers['x-dsh-invest-workspace'] = props.workspace;
    void fetch('/dsh-invest/charts', { headers })
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: unknown) => {
        if (!live || typeof body !== 'object' || body === null) return;
        const record = body as Record<string, unknown>;
        const active = record['active'];
        const charts = Array.isArray(record['charts']) ? record['charts'] : [];
        const chart = charts.find((one) => typeof one === 'object' && one !== null
          && (one as Record<string, unknown>)['slug'] === active) as Record<string, unknown> | undefined;
        if (typeof chart?.['symbol'] === 'string') setReceiptSymbol(chart['symbol']);
      })
      .catch(() => { /* 回执不需要因为一次读取失败就不出现 */ });
    return () => { live = false; };
  }, [seenReceipt, snapshot?.status, snapshot?.profile, props.workspace]);

  const dismissReceipt = (): void => {
    markCoachSeen('receipt');
    setSeenReceipt(true);
    setShowResume(false);
    setResumeDismissed(true);
    try { globalThis.localStorage?.setItem(RESUME_KEY, '1'); } catch { /* 忽略 */ }
  };

  /* 「继续上手」：status=started、画像在、用户没关过，且当前没有弹窗。 */
  useEffect(() => {
    if (open || resumeDismissed || snapshot?.status !== 'started' || snapshot.profile === undefined) {
      setShowResume(false);
      return undefined;
    }
    if (resumeClaimed) return undefined;
    resumeClaimed = true;
    setShowResume(true);
    return () => { resumeClaimed = false; };
  }, [open, resumeDismissed, snapshot?.status, snapshot?.profile]);

  const dismissResume = (): void => {
    setShowResume(false);
    setResumeDismissed(true);
    try { globalThis.localStorage?.setItem(RESUME_KEY, '1'); } catch { /* 存不进去只是下次还会出现 */ }
  };

  /** 宽屏弹窗；`dialogClaimed` 挡住两个席位各弹一次。 */
  const openModal = (): void => {
    if (dialogClaimed) return;
    dialogClaimed = true;
    setOpen(true);
  };

  /** 窄屏整页；只有 tab 席承载页面栈。 */
  const openPage = (): void => {
    const api = props.pages;
    if (api === undefined || props.seat !== 'tab') return;
    if (pageId.current !== undefined) return;
    /* 与弹窗共用同一个「本页只出一次」标记：两席都挂着时不要一页一弹窗。 */
    if (dialogClaimed) return;
    const existing = api.stack().find((entry) => entry.kind === ONBOARDING_PAGE);
    if (existing !== undefined) {
      pageId.current = existing.id;
      dialogClaimed = true;
      return;
    }
    try {
      pageId.current = api.open({ kind: ONBOARDING_PAGE, params: {}, title: t('onboarding.title') });
      dialogClaimed = true;
    } catch {
      /* 页面未注册（旧构建/缺注册）时不要退回弹窗：窄屏规则优先。 */
    }
  };

  /** 关闭当前面：宽屏收弹窗，窄屏退页面。 */
  const close = (): void => {
    dialogClaimed = false;
    setOpen(false);
    setFallback(undefined);
    const id = pageId.current;
    if (id === undefined) return;
    pageId.current = undefined;
    if (props.pages?.top()?.id === id) props.pages.back();
  };

  useEffect(() => {
    if (!ready) return undefined;
    const attached = runtime;
    if (attached === undefined) return undefined;
    let live = true;
    void attached.api.read().then((next) => {
      if (!live) return;
      setSnapshot(next);
      if (next.answers !== undefined) {
        answersRef.current = { markets: next.answers.markets, goal: next.answers.goal };
      }
    }).catch(() => {
      /*
       * 读不到按 `new`：弹窗仍可点重开，不能因为一次读取失败就把整个入口吞掉。
       */
      if (!live) return;
      setSnapshot({ status: 'new', skill: 'unavailable' });
    });
    return () => { live = false; };
  }, [ready]);

  /* 宽/窄都先等量到布局；`undefined` 时不决定，避免桌面先闪一下整页。 */
  useEffect(() => {
    if (!autoOpen || props.narrow === undefined || snapshot === undefined) return;
    const wanted = snapshot.status === 'new' || openRequest > 0;
    if (!wanted) return;
    if (autoOpened.current && openRequest === 0) return;
    autoOpened.current = true;
    if (props.narrow) openPage();
    else openModal();
    /* 一次主动重开只消费一次，否则 dismiss 后 snapshot 变化会把页面又弹回来。 */
    if (openRequest > 0) setOpenRequest(0);
  }, [props.narrow, snapshot, openRequest, autoOpen]);

  const dismiss = (input: { markets: OnboardingMarket[]; goal: OnboardingGoal }): void => {
    const answers = input.markets.length === 0 ? undefined : { markets: input.markets, goal: input.goal };
    setSnapshot((previous) => previous === undefined
      ? previous
      : { ...previous, status: 'dismissed', ...(answers === undefined ? {} : { answers }) });
    void runtime?.api.update({ status: 'dismissed', ...(answers === undefined ? {} : { answers }) })
      .then(close)
      .catch(() => { setError(t('onboarding.error.state')); });
  };

  /** 兜底：用户确认已经把引导内容处理好了。 */
  const finishFallback = (): void => {
    void runtime?.api.update({ status: 'started' })
      .then(() => { setSnapshot({ status: 'started', skill: snapshot?.skill ?? 'unavailable' }); close(); })
      .catch(() => { setError(t('onboarding.error.state')); });
  };

  const copyFallback = (): void => {
    const prompt = fallback?.prompt;
    if (prompt === undefined) return;
    void (async () => {
      try {
        await navigator.clipboard.writeText(prompt);
        setFallback({ prompt, copied: true });
      } catch {
        setError(t('onboarding.error.prefill'));
      }
    })();
  };

  const start = (input: { markets: OnboardingMarket[]; goal: OnboardingGoal }): void => {
    const attached = runtime;
    if (attached === undefined) {
      setError(t('onboarding.error.services'));
      return;
    }
    const answers: OnboardingAnswers = { markets: input.markets, goal: input.goal };
    const prompt = buildOnboardingPrompt({
      mode: snapshot?.skill === 'unavailable' ? 'fallback' : 'first',
      t,
      markets: answers.markets,
      goal: answers.goal,
    });
    setBusy(true);
    setError(undefined);
    void prefillOnboardingSession({
      services: attached.services,
      api: attached.api,
      prompt,
      answers,
      ...(choice.id === undefined ? {} : { workspaceId: choice.id }),
      ...(workspacePath === undefined ? {} : { workspacePath }),
      t,
    }).then((result) => {
      setBusy(false);
      if (result.ok && result.prefill === 'verified') {
        setSnapshot({ status: 'started', skill: snapshot?.skill ?? 'unavailable' });
        close();
        return;
      }
      if (result.ok) {
        // 会话开了但 prompt 没落框：不写 started，留在页面/弹窗里给可复制的兜底。
        setFallback({ prompt, copied: false });
        return;
      }
      setError(result.message);
    }).catch((cause: unknown) => {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : t('onboarding.error.prefill'));
    });
  };

  const pickWorkspace = (): void => {
    const attached = runtime;
    if (attached === undefined) return;
    void (async () => {
      try {
        const path = await attached.services.uiWorkspace.pickDirectory?.();
        if (path === null || path === undefined) return;
        const created = await attached.services.workspaces.create({ path });
        setChoice({ id: created.workspaceId, path });
      } catch {
        setError(t('onboarding.error.workspace'));
      }
    })();
  };

  /** 重新引导：有画像就直接按画像预填，不再问一遍问卷。 */
  const startFromProfile = (): void => {
    const attached = runtime;
    const profile = snapshot?.profile;
    if (attached === undefined || profile === undefined || profile.markets.length === 0) {
      setError(undefined);
      setOpenRequest((current) => current + 1);
      return;
    }
    const markets = profile.markets;
    const goal = profile.goal ?? 'watch';
    const prompt = buildOnboardingPrompt({ mode: 'rerun', t, markets, goal, profile });
    setBusy(true);
    setError(undefined);
    void prefillOnboardingSession({
      services: attached.services,
      api: attached.api,
      prompt,
      answers: { markets, goal },
      ...(choice.id === undefined ? {} : { workspaceId: choice.id }),
      ...(workspacePath === undefined ? {} : { workspacePath }),
      t,
    }).then((result) => {
      setBusy(false);
      if (result.ok && result.prefill === 'verified') {
        setSnapshot({ status: 'started', skill: snapshot?.skill ?? 'unavailable' });
        close();
        return;
      }
      setOpenRequest((current) => current + 1);
      if (result.ok) setFallback({ prompt, copied: false });
      else setError(result.message);
    }).catch((cause: unknown) => {
      setBusy(false);
      setOpenRequest((current) => current + 1);
      setError(cause instanceof Error ? cause.message : t('onboarding.error.prefill'));
    });
  };

  restartRef.current = () => {
    if (snapshot?.profile !== undefined) startFromProfile();
    else {
      setError(undefined);
      setOpenRequest((current) => current + 1);
    }
  };

  const workspacePath = choice.path ?? props.workspace;
  const workspaceLabel = workspacePath === undefined ? t('onboarding.workspace.none') : baseName(workspacePath);
  const hint = snapshot?.skill === 'unavailable'
    ? t('onboarding.hint.noSkill')
    : (runtime?.services.conversation === undefined ? t('onboarding.hint.legacy') : undefined);

  const flowValue: OnboardingFlowValue | undefined = runtime === undefined || snapshot === undefined
    ? undefined
    : {
      t,
      busy,
      ...(error === undefined ? {} : { error }),
      workspaceLabel,
      ...(workspacePath === undefined ? {} : { workspacePath }),
      onStart: start,
      onDismiss: dismiss,
      onSkip: () => { start({ markets: [], goal: 'browse' }); },
      ...(snapshot.answers === undefined ? {} : {
        initialMarkets: snapshot.answers.markets,
        initialGoal: snapshot.answers.goal,
      }),
      ...(hint === undefined ? {} : { hint }),
      onPickWorkspace: pickWorkspace,
      ...(fallback === undefined ? {} : {
        fallbackPrompt: fallback.prompt,
        fallbackCopied: fallback.copied,
        onCopyFallback: copyFallback,
        onFinishFallback: finishFallback,
      }),
      onAnswers: (input) => { answersRef.current = input; },
      onClose: () => { dismiss(answersRef.current); },
    };

  /* 页面栈整页由 ShellBody 渲染，状态在这里：每次渲染投一次给页面。 */
  useLayoutEffect(() => {
    flowRef.current = flowValue;
    setOnboardingFlow(flowValue);
  });
  useEffect(() => () => { clearOnboardingFlow(flowRef.current); }, []);

  /*
   * 一个隐藏的状态标记：e2e 与排障需要一个「组件到底挂上没有」的事实。
   * 它不是产品 UI，`hidden` 且不参与布局。
   */
  const marker = createElement('span', {
    hidden: true,
    'data-dsh-onboarding': '1',
    'data-runtime': runtime === undefined ? 'missing' : 'ready',
    'data-status': snapshot?.status ?? 'none',
  });
  if (runtime === undefined || snapshot === undefined) return marker;

  if (!open) {
    const showReceipt = autoOpen && !seenReceipt && snapshot.status === 'started' && snapshot.profile !== undefined;
    if (!showReceipt && (!showResume || typeof document === 'undefined')) return marker;
    if (showReceipt && typeof document !== 'undefined') {
      const body = receiptSymbol === undefined
        ? t('onboarding.receipt.bodyPlain')
        : t('onboarding.receipt.body', { symbol: receiptSymbol });
      return createElement(Fragment, null, marker, createPortal(
        createElement('aside', {
          className: 'dsh-invest-onboarding-resume',
          role: 'status',
          'aria-live': 'polite',
          'data-kind': 'receipt',
        },
        createElement('strong', { className: 'dsh-invest-onboarding-resume-title' }, t('onboarding.receipt.title')),
        createElement('p', { className: 'dsh-invest-onboarding-resume-body' }, body),
        createElement('div', { className: 'dsh-invest-onboarding-resume-actions' },
          createElement('button', {
            type: 'button',
            className: 'dsh-invest-onboarding-resume-dismiss',
            onClick: dismissReceipt,
          }, t('onboarding.resume.dismiss')),
          createElement('button', {
            type: 'button',
            className: 'dsh-invest-onboarding-resume-continue',
            onClick: () => { dismissReceipt(); currentInvestService()?.onboarding.request(); },
          }, t('onboarding.receipt.continue')))),
        document.body));
    }
    return createElement(Fragment, null, marker, createPortal(
      createElement('aside', {
        className: 'dsh-invest-onboarding-resume',
        role: 'status',
        'aria-live': 'polite',
      },
      createElement('strong', { className: 'dsh-invest-onboarding-resume-title' }, t('onboarding.resume.title')),
      createElement('p', { className: 'dsh-invest-onboarding-resume-body' }, t('onboarding.resume.body')),
      createElement('div', { className: 'dsh-invest-onboarding-resume-actions' },
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-onboarding-resume-dismiss',
          onClick: dismissResume,
        }, t('onboarding.resume.dismiss')),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-onboarding-resume-continue',
          onClick: () => { dismissResume(); currentInvestService()?.onboarding.request(); },
        }, t('onboarding.resume.continue')))),
      document.body));
  }

  /* 窄屏的引导已经在页面栈里；这里不要再出弹窗。 */
  if (props.narrow === true) return marker;

  return createElement(Fragment, null, marker, createElement(OnboardingDialog, {
    t,
    busy,
    ...(error === undefined ? {} : { error }),
    workspaceLabel,
    ...(workspacePath === undefined ? {} : { workspacePath }),
    onStart: start,
    onDismiss: dismiss,
    onSkip: () => { start({ markets: [], goal: 'browse' }); },
    ...(snapshot.answers === undefined ? {} : {
      initialMarkets: snapshot.answers.markets,
      initialGoal: snapshot.answers.goal,
    }),
    ...(hint === undefined ? {} : { hint }),
    onPickWorkspace: pickWorkspace,
    onClose: (input) => { dismiss(input); },
    ...(fallback === undefined ? {} : {
      fallbackPrompt: fallback.prompt,
      fallbackCopied: fallback.copied,
      onCopyFallback: copyFallback,
      onFinishFallback: finishFallback,
    }),
  }));
}

/** 把请求面留给测试/入口：没有弹窗时也能触发一次。 */
export function requestOnboarding(): boolean {
  const face = currentInvestService()?.onboarding;
  if (face === undefined) return false;
  face.request();
  return true;
}
