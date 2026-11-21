import type { InboxView } from 'dsh-invest-executor-api';

export const ACTION_LABELS: Readonly<Record<string, string>> = {
  'order.place': '提交订单',
  'order.cancel': '撤销订单',
  'protective.place': '挂保护单',
  'session.pause': '暂停会话',
  'session.stop': '停止会话',
  'approval.decide': '审批决定',
  'reconcile.assign': '指派对账',
};

const ACTOR_LABELS: Readonly<Record<InboxView['actor'], string>> = {
  human: '人', agent: 'Agent', loop: '循环', automation: '自动',
};

export interface ActionDescription {
  readonly title: string;
  readonly ownerLabel: string;
  readonly targetLabel: string;
  readonly actorLabel: string;
}

export function describeAction(action: InboxView): ActionDescription {
  return {
    title: ACTION_LABELS[action.name] ?? '交易动作',
    ownerLabel: action.target.kind === 'executor' ? `Executor · ${action.pluginId}/${action.kind}` : 'Compose',
    targetLabel: action.target.kind === 'executor' ? `${action.target.accountId} · ${action.mode}` : '组合会话',
    actorLabel: ACTOR_LABELS[action.actor],
  };
}

export function formatRemainingMs(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1_000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
