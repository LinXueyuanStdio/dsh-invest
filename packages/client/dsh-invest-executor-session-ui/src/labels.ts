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

export function executorLabel(executor: Pick<ExecutorView, 'pluginId' | 'kind'>): string {
  return `${capitalized(executor.pluginId)} ${kindLabel(executor.kind)}`;
}

export const SESSION_STATUS_LABEL: Readonly<Record<string, string>> = {
  created: '已创建', running: '运行中', paused: '已暂停', stopped: '已停止', interrupted: '已中断', failed: '失败',
};
