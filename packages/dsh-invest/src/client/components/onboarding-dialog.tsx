/**
 * 首跑引导弹窗。
 *
 * 只负责**问卷与视觉**：两个问题、工作区一行、主/次按钮。开新会话、预填 prompt、
 * 写状态由容器（`index.ts` 里的接线）通过 `onStart` 发起；这里不碰宿主服务，
 * 因此可以在 jsdom 里整块渲染。
 *
 * 视觉规则见设计 §5.2.2：宽屏两栏（插画 + 三步导轨 / 表单），窄屏单列；
 * 颜色只用宿主 token；动效只在允许动效时开。
 *
 * @module dsh-invest/client/components/onboarding-dialog
 */

import {
  createElement, Fragment, useEffect, useId, useRef, useState, type ReactElement, type ReactNode,
} from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  ArrowRight, Bitcoin, Building2, CandlestickChart, Check, Compass, Eye, FlaskConical,
  Folder, Landmark, Lock, Search, Sparkles,
} from 'lucide-react';
import {
  ONBOARDING_GOALS,
  ONBOARDING_MARKETS,
  type OnboardingGoal,
  type OnboardingMarket,
} from '../../shared/onboarding.ts';
import type { Translate } from '../i18n.ts';
import { OnboardingArt } from './onboarding-art.tsx';

/** 弹窗入参。 */
export interface OnboardingDialogProps {
  readonly t: Translate;
  /** 正在开新会话 / 写状态：期间按钮禁用。 */
  readonly busy: boolean;
  /** 上一次失败的原因（可重试）。 */
  readonly error?: string;
  readonly workspaceLabel: string;
  readonly workspacePath?: string;
  readonly onStart: (input: { markets: OnboardingMarket[]; goal: OnboardingGoal }) => void;
  readonly onDismiss: (input: { markets: OnboardingMarket[]; goal: OnboardingGoal }) => void;
  /** 用户不想答题：直接开一个会话，让 agent 在对话里补问。 */
  readonly onSkip?: () => void;
  /** 上一次的选择（dismissed 后重开 / 重新引导时恢复）。 */
  readonly initialMarkets?: OnboardingMarket[];
  readonly initialGoal?: OnboardingGoal;
  /** 预填能力或 skill 的降级说明（点之前就告知）。 */
  readonly hint?: string;
  readonly onPickWorkspace: () => void;
  readonly onClose: (input: { markets: OnboardingMarket[]; goal: OnboardingGoal }) => void;
  /** 会话打开了但 prompt 没落进输入框时的兜底内容。 */
  readonly fallbackPrompt?: string;
  readonly fallbackCopied?: boolean;
  readonly onCopyFallback?: () => void;
  readonly onFinishFallback?: () => void;
}

/** 市场 → 图标。 */
const MARKET_ICON: Record<OnboardingMarket, typeof Landmark> = {
  cn: Landmark,
  us: CandlestickChart,
  crypto: Bitcoin,
  hk: Building2,
  prediction: Sparkles,
};

/** 目标 → 图标。 */
const GOAL_ICON: Record<OnboardingGoal, typeof Eye> = {
  watch: Eye,
  research: Search,
  'paper-trade': FlaskConical,
  browse: Compass,
};

/** 带图标的按钮内容。 */
function withIcon(Icon: typeof Landmark, children: ReactNode): ReactElement {
  return createElement('span', { className: 'dsh-invest-onboarding-body' },
    createElement(Icon, { size: 16, strokeWidth: 1.75, 'aria-hidden': 'true' }),
    createElement('span', { className: 'dsh-invest-onboarding-copy' }, children));
}

/**
 * 引导弹窗。
 * @param props - 见 {@link OnboardingDialogProps}。
 * @returns 弹窗元素。
 */
export function OnboardingDialog(props: OnboardingDialogProps): ReactElement {
  const { t } = props;
  const [markets, setMarkets] = useState<OnboardingMarket[]>(props.initialMarkets ?? []);
  const [goal, setGoal] = useState<OnboardingGoal>(props.initialGoal ?? 'watch');
  const base = useId().replace(/:/g, '');
  const goalRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const fallbackRef = useRef<HTMLTextAreaElement | null>(null);
  const canStart = markets.length > 0 && !props.busy;
  const step = markets.length === 0 ? 0 : 1;

  const toggleMarket = (market: OnboardingMarket): void => {
    setMarkets((current) => current.includes(market)
      ? current.filter((one) => one !== market)
      : [...current, market]);
  };

  /** 目标卡的 roving tabindex：方向键在 2×2 网格里移动。 */
  const moveGoal = (delta: number): void => {
    const index = ONBOARDING_GOALS.indexOf(goal);
    const next = (index + delta + ONBOARDING_GOALS.length) % ONBOARDING_GOALS.length;
    setGoal(ONBOARDING_GOALS[next] as OnboardingGoal);
    goalRefs.current[next]?.focus();
  };

  /* 兜底正文出现时自动选中，复制失败也能直接 Ctrl/Cmd+C。 */
  useEffect(() => {
    if (props.fallbackPrompt === undefined) return;
    const node = fallbackRef.current;
    if (node === null) return;
    node.focus();
    node.select();
  }, [props.fallbackPrompt]);

  return createElement(Modal, {
    open: true,
    onClose: () => { props.onClose({ markets, goal }); },
    title: t('onboarding.title'),
    closeLabel: t('onboarding.close'),
    className: 'dsh-invest-onboarding',
    contentClassName: 'dsh-invest-onboarding-content',
  },
  createElement('div', { className: 'dsh-invest-onboarding-layout' },
    createElement('aside', { className: 'dsh-invest-onboarding-hero' },
      createElement(OnboardingArt),
      createElement('ol', {
        className: 'dsh-invest-onboarding-steps',
        'data-testid': 'onboarding-steps',
        'aria-hidden': 'true',
      },
      createElement('li', { className: step >= 0 ? 'is-current' : '' }, t('onboarding.steps.markets')),
      createElement('li', { className: step >= 1 ? 'is-current' : '' }, t('onboarding.steps.goal')),
      createElement('li', { className: canStart ? 'is-current' : '' }, t('onboarding.steps.start'))),
      createElement('p', { className: 'dsh-invest-onboarding-art-caption' }, t('onboarding.art.caption'))),
    createElement('div', { className: 'dsh-invest-onboarding-pane' },
    createElement('section', { className: 'dsh-invest-onboarding-main' },
      createElement('p', { className: 'dsh-invest-onboarding-promise' }, t('onboarding.promise')),
      props.fallbackPrompt === undefined
        ? null
        : createElement('div', { className: 'dsh-invest-onboarding-fallback' },
          createElement('strong', null, t('onboarding.fallback.title')),
          createElement('p', { className: 'dsh-invest-onboarding-hint' }, t('onboarding.fallback.hint')),
          createElement('textarea', {
            className: 'dsh-invest-onboarding-fallback-text',
            ref: fallbackRef,
            readOnly: true,
            value: props.fallbackPrompt,
            rows: 4,
            'aria-label': t('onboarding.fallback.title'),
            onFocus: (event: { currentTarget: HTMLTextAreaElement }) => { event.currentTarget.select(); },
          }),
          createElement('div', { className: 'dsh-invest-onboarding-fallback-actions' },
            createElement('button', {
              type: 'button',
              className: 'dsh-invest-onboarding-later',
              onClick: props.onCopyFallback,
            }, props.fallbackCopied === true ? t('onboarding.fallback.copied') : t('onboarding.fallback.copy')),
            createElement('button', {
              type: 'button',
              className: 'dsh-invest-onboarding-start',
              onClick: props.onFinishFallback,
            }, t('onboarding.fallback.done')))),
      createElement('div', {
        className: 'dsh-invest-onboarding-group',
        role: 'group',
        'aria-labelledby': `${base}-markets`,
      },
      createElement('span', {
        className: 'dsh-invest-onboarding-label',
        id: `${base}-markets`,
      }, t('onboarding.markets.label')),
      createElement('div', { className: 'dsh-invest-onboarding-market-grid' },
        ONBOARDING_MARKETS.map((market) => {
          const selected = markets.includes(market);
          return createElement('button', {
            key: market,
            type: 'button',
            className: 'dsh-invest-onboarding-market',
            'aria-pressed': selected,
            'data-market': market,
            onClick: () => { toggleMarket(market); },
          },
          withIcon(MARKET_ICON[market], createElement(Fragment, null,
            createElement('strong', { className: 'dsh-invest-onboarding-name' }, t(`onboarding.market.${market}`)),
            /*
             * 副文案是「这一项要不要先去配凭据」的唯一提示：设计 §5.2.2 要求
             * 在**选之前**说清，而不是等引导问到 Key 才解释。
             */
            createElement('small', { className: 'dsh-invest-onboarding-hint' }, t(`onboarding.market.${market}.hint`)))),
          selected ? createElement(Check, { size: 14, 'aria-hidden': 'true', className: 'dsh-invest-onboarding-check' }) : null);
        }))),
      createElement('div', {
        className: 'dsh-invest-onboarding-group',
        role: 'radiogroup',
        'aria-labelledby': `${base}-goals`,
        onKeyDown: (event: { key: string; preventDefault: () => void }) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') { event.preventDefault(); moveGoal(1); }
          if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') { event.preventDefault(); moveGoal(-1); }
        },
      },
      createElement('span', {
        className: 'dsh-invest-onboarding-label',
        id: `${base}-goals`,
      }, t('onboarding.goals.label')),
      createElement('div', { className: 'dsh-invest-onboarding-goal-grid' },
        ONBOARDING_GOALS.map((one) => {
          const checked = goal === one;
          return createElement('button', {
            key: one,
            type: 'button',
            role: 'radio',
            'aria-checked': checked,
            ref: (node: HTMLButtonElement | null): void => { goalRefs.current[ONBOARDING_GOALS.indexOf(one)] = node; },
            tabIndex: checked ? 0 : -1,
            className: 'dsh-invest-onboarding-goal',
            'data-goal': one,
            onClick: () => { setGoal(one); },
          },
          withIcon(GOAL_ICON[one], createElement(Fragment, null,
            createElement('strong', { className: 'dsh-invest-onboarding-name' }, t(`onboarding.goal.${one}`)),
            createElement('small', { className: 'dsh-invest-onboarding-hint' }, t(`onboarding.goal.${one}.hint`)))));
        }))),
      createElement('div', { className: 'dsh-invest-onboarding-workspace' },
        createElement(Folder, { size: 16, 'aria-hidden': 'true' }),
        createElement('div', { className: 'dsh-invest-onboarding-workspace-copy' },
          createElement('strong', null, props.workspaceLabel),
          props.workspacePath === undefined
            ? null
            : createElement('small', { title: props.workspacePath }, props.workspacePath)),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-onboarding-link',
          onClick: props.onPickWorkspace,
        }, t('onboarding.workspace.pick'))),
      props.hint === undefined
        ? null
        : createElement('p', { className: 'dsh-invest-onboarding-hint' }, props.hint),
      props.error === undefined
        ? null
        : createElement('p', { className: 'dsh-invest-onboarding-error', role: 'alert' }, props.error)),
      createElement('footer', { className: 'dsh-invest-onboarding-footer' },
        createElement('span', { className: 'dsh-invest-onboarding-note' },
          createElement(Lock, { size: 12, 'aria-hidden': 'true' }),
          t('onboarding.localOnly')),
        createElement('div', { className: 'dsh-invest-onboarding-actions' },
          markets.length === 0
            ? createElement('span', { className: 'dsh-invest-onboarding-need' }, t('onboarding.needMarket'))
            : null,
          props.onSkip === undefined
            ? null
            : createElement('button', {
              type: 'button',
              className: 'dsh-invest-onboarding-link',
              disabled: props.busy,
              onClick: props.onSkip,
            }, t('onboarding.skipQuestionnaire')),
          createElement('button', {
            type: 'button',
            className: 'dsh-invest-onboarding-later',
            disabled: props.busy,
            onClick: () => { props.onDismiss({ markets, goal }); },
          }, t('onboarding.later')),
          createElement('button', {
            type: 'button',
            className: 'dsh-invest-onboarding-start',
            disabled: !canStart,
            onClick: () => { props.onStart({ markets, goal }); },
          },
          props.busy ? t('onboarding.starting') : t('onboarding.start'),
          createElement(ArrowRight, { size: 16, 'aria-hidden': 'true' })))))));
}
