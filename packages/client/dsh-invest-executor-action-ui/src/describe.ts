import type { InboxView } from 'dsh-invest-executor-api';
import type { Translate } from './i18n.ts';

/** 动作名 → 字典 key；未知动作落到「交易动作」。 */
const ACTION_KEY: Readonly<Record<string, string>> = {
  'order.place': 'executor.action.name.orderPlace',
  'order.cancel': 'executor.action.name.orderCancel',
  'protective.place': 'executor.action.name.protectivePlace',
  'session.pause': 'executor.action.name.sessionPause',
  'session.stop': 'executor.action.name.sessionStop',
  'approval.decide': 'executor.action.name.approvalDecide',
  'reconcile.assign': 'executor.action.name.reconcileAssign',
};

export function actionLabel(t: Translate, name: string): string {
  const key = ACTION_KEY[name];
  return key === undefined ? t('executor.action.name.fallback') : t(key);
}

const ACTOR_KEY: Readonly<Record<InboxView['actor'], string>> = {
  human: 'executor.action.actor.human',
  agent: 'executor.action.actor.agent',
  loop: 'executor.action.actor.loop',
  automation: 'executor.action.actor.automation',
};

export interface ActionDescription {
  readonly title: string;
  readonly ownerLabel: string;
  readonly targetLabel: string;
  readonly actorLabel: string;
}

export function describeAction(t: Translate, action: InboxView): ActionDescription {
  return {
    title: actionLabel(t, action.name),
    ownerLabel: action.target.kind === 'executor' ? `Executor · ${action.pluginId}/${action.kind}` : 'Compose',
    targetLabel: action.target.kind === 'executor' ? `${action.target.accountId} · ${action.mode}` : t('executor.action.compose'),
    actorLabel: t(ACTOR_KEY[action.actor]),
  };
}

export function formatRemainingMs(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1_000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const KIND_KEY: Readonly<Record<string, string>> = {
  perp: 'executor.action.kind.perp',
  spot: 'executor.action.kind.spot',
  hk: 'executor.action.kind.hk',
  ashare: 'executor.action.kind.ashare',
};

/**
 * 审批/动作卡上的执行器标签：不暴露内部 executorId/accountId。
 *
 * 优先用事件里带的身份字段；旧事件（只有 executorId）才按 `<mode>:<venue>:<market>`
 * 兜底拆一次 —— 拆出来的 mode 曾把 testnet 一律说成模拟。
 * @param t - 翻译函数。
 * @param target - 动作目标；`pluginId`/`kindLabel`/`mode` 是后加的。
 * @returns 人读标签。
 */
export function executorTargetLabel(t: Translate, target: {
  readonly kind: 'compose' | 'executor';
  readonly executorId?: string;
  readonly accountId?: string;
  readonly mode?: string;
  readonly pluginId?: string;
  readonly kindLabel?: string;
}): string {
  if (target.kind !== 'executor' || target.executorId === undefined) return t('executor.action.compose');
  /*
   * 旧事件没有结构化字段时的兜底：marketType 允许自带冒号（`paper:binance:spot:1d`），
   * 第三段起要整段接回，不能只取 `[2]`。
   */
  const [idMode = '', idPlugin = '', ...idMarket] = target.executorId.split(':');
  const mode = target.mode ?? idMode;
  const plugin = target.pluginId ?? idPlugin;
  const market = target.kindLabel ?? idMarket.join(':');
  const venue = plugin === '' ? t('executor.action.venueFallback') : plugin.charAt(0).toUpperCase() + plugin.slice(1);
  const kind = market === '' ? '' : ` ${KIND_KEY[market] === undefined ? market : t(KIND_KEY[market]!)}`;
  const modeText = mode === 'live'
    ? t('executor.action.mode.live')
    : mode === 'testnet'
      ? t('executor.action.mode.testnet')
      : t('executor.action.mode.paper');
  return `${venue}${kind} · ${modeText}`;
}

/** 审批订单摘要：交易所英文动词/类型 → 当前语言。 */
export function humanizeOrder(t: Translate, value: string): string {
  return value
    .replace(/\bBUY\b/gu, t('executor.action.order.buy'))
    .replace(/\bSELL\b/gu, t('executor.action.order.sell'))
    .replace(/\blimit\b/gu, t('executor.action.order.limit'))
    .replace(/\bmarket\b/gu, t('executor.action.order.market'));
}
