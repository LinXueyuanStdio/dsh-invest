import type { ExecutorView } from 'dsh-invest-executor-api';

const KIND: Readonly<Record<string, string>> = {
  perp: 'Perp', spot: 'Spot', hk: 'HK', ashare: 'A 股',
};

export function kindLabel(kind: string): string {
  return KIND[kind] ?? kind;
}

function capitalized(value: string): string {
  return value === '' ? value : value[0]!.toUpperCase() + value.slice(1);
}

/** 执行器名字：只用 pluginId 的展示形态，不掺账户/模式。 */
export function executorName(pluginId: string): string {
  return capitalized(pluginId);
}

export function executorLabel(executor: Pick<ExecutorView, 'pluginId' | 'kind'>): string {
  return `${executorName(executor.pluginId)} ${kindLabel(executor.kind)}`;
}

export const SESSION_STATUS_LABEL: Readonly<Record<string, string>> = {
  created: '已创建', running: '运行中', paused: '已暂停', stopped: '已停止', interrupted: '已中断', failed: '失败',
};

export const MODE_LABEL: Readonly<Record<string, string>> = { paper: '模拟', live: '实盘' };

export function modeLabel(mode: string | undefined): string {
  return mode === undefined ? '—' : MODE_LABEL[mode] ?? mode;
}

export const ORDER_STATUS_LABEL: Readonly<Record<string, string>> = {
  new: '新单', intent: '待提交', submitted: '已提交', ack: '已受理',
  partial: '部分成交', filled: '已成交', canceled: '已撤销', cancelled: '已撤销',
  rejected: '已拒绝', expired: '已过期', unknown: '状态未知',
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABEL[status] ?? '状态更新';
}

export const FILL_SOURCE_LABEL: Readonly<Record<string, string>> = {
  session: '本会话', external: '官方手动', reconciled: '对账补记',
};

export function fillSourceLabel(source: string): string {
  return FILL_SOURCE_LABEL[source] ?? '来源未知';
}

export const CLOCK_STATUS_LABEL: Readonly<Record<string, string>> = {
  idle: '时钟待启动', running: '时钟运行中', stopped: '时钟已停止',
};

export function clockSummary(clock: {
  readonly status: string;
  readonly coalescedCount: number;
  readonly barCount: number;
}): string {
  return `${CLOCK_STATUS_LABEL[clock.status] ?? '时钟状态未知'} · 合并 ${clock.coalescedCount} 次 · ${clock.barCount} 根 bar`;
}
