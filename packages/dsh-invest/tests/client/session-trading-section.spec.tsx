/**
 * 会话面板的「交易」区：绑定行、主会话指标、空态、失败重试与入口动作。
 * @module tests/client/session-trading-section
 */

import { describe, expect, test, vi } from 'vitest';
import type { ExecutorSessionSummaryView, ExecutorSessionView } from 'dsh-invest-executor-api';
import { createLocaleSource } from '../../src/client/locale-source.ts';
import { SessionTradingSection } from '../../src/client/components/session-trading-section.tsx';
import type { SessionsSelectorLike } from '../../src/client/types.ts';
import { flush, mount } from './helpers/kit.ts';

function row(
  executorSessionId: string,
  sessionIds: readonly string[] | undefined,
  options: { createdAt?: number; title?: string; mode?: ExecutorSessionSummaryView['mode']; status?: ExecutorSessionSummaryView['status'] } = {},
): ExecutorSessionSummaryView {
  return {
    executorSessionId,
    createdAt: options.createdAt ?? 10,
    lastSeq: 1,
    ...(sessionIds === undefined ? {} : { sessionIds }),
    ...(options.title === undefined ? {} : { title: options.title }),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    ...(options.status === undefined ? {} : { status: options.status }),
  };
}

function viewOf(options: {
  equity?: string;
  pnl?: string;
  positions?: number;
  approvals?: number;
  openOrders?: number;
  asOfSeq?: number;
} = {}): ExecutorSessionView {
  return {
    asOfSeq: options.asOfSeq ?? 0,
    status: 'running',
    portfolio: {
      currency: 'USDT',
      equity: options.equity ?? '1234.5',
      unrealizedPnl: options.pnl ?? '10',
      openOrders: options.openOrders ?? 0,
      pendingApprovals: options.approvals ?? 0,
    },
    positions: Array.from({ length: options.positions ?? 0 }, () => ({})),
  } as unknown as ExecutorSessionView;
}

const useSessions: SessionsSelectorLike = (selector) =>
  selector({ byId: { 'agent-1': { cwd: '/tmp/ws' } } });

describe('SessionTradingSection', () => {
  test('列表为空：显示空态，入口打开交易工作台', async () => {
    const openWorkbench = vi.fn();
    const mounted = mount(
      <SessionTradingSection
        sessionId="agent-1"
        useSessions={useSessions}
        localeSource={createLocaleSource()}
        listSessions={async () => []}
        openWorkbench={openWorkbench}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain('No executor session in this conversation');
    const button = mounted.query('[data-testid="session-trading-open"] button') as HTMLButtonElement;
    button.click();
    expect(openWorkbench).toHaveBeenCalledTimes(1);
    mounted.unmount();
  });

  test('只列当前会话绑定的执行会话，最近创建的在前，点击打开执行会话', async () => {
    const openSession = vi.fn();
    const openWorkbench = vi.fn();
    const mounted = mount(
      <SessionTradingSection
        sessionId="agent-1"
        useSessions={useSessions}
        localeSource={createLocaleSource()}
        listSessions={async () => [
          row('es_old', ['agent-1'], { createdAt: 10, title: '旧会话', mode: 'paper', status: 'stopped' }),
          row('es_new', ['agent-1'], { createdAt: 20, title: '新会话', mode: 'live', status: 'running' }),
          row('es_other', ['agent-2'], { createdAt: 30, title: '别人的会话' }),
        ]}
        readSessionView={async () => viewOf()}
        openSession={openSession}
        openWorkbench={openWorkbench}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    await flush(async () => { await Promise.resolve(); });
    const rows = mounted.queryAll('[data-testid="session-trading-row"]');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute('data-executor-session-id')).toBe('es_new');
    expect(rows[0]?.textContent).toContain('新会话');
    expect(rows[0]?.textContent).toContain('Live');
    expect(rows[0]?.textContent).toContain('Running');
    expect(rows[1]?.textContent).toContain('旧会话');
    (rows[0]?.querySelector('button') as HTMLButtonElement).click();
    expect(openSession).toHaveBeenCalledWith('es_new', '新会话');
    mounted.unmount();
  });

  test('主会话显示权益、未实现盈亏、持仓数与待审批数', async () => {
    const mounted = mount(
      <SessionTradingSection
        sessionId="agent-1"
        localeSource={createLocaleSource()}
        listSessions={async () => [row('es_1', ['agent-1'], { title: '模拟盘', mode: 'paper', status: 'running' })]}
        readSessionView={async () => viewOf({
          equity: '1234.5',
          pnl: '10',
          positions: 2,
          approvals: 1,
          openOrders: 3,
        })}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    await flush(async () => { await Promise.resolve(); });
    const metrics = mounted.queryAll('[data-testid="session-trading-metric"]');
    expect(metrics).toHaveLength(4);
    const metric = (name: string): Element | null => mounted.query(`[data-metric="${name}"]`);
    expect(metric('equity')?.textContent).toBe('Equity1,234.50 USDT');
    expect(metric('upnl')?.textContent).toBe('uPnL+10.00 USDT');
    expect(metric('positions')?.textContent).toBe('Positions2');
    expect(metric('approvals')?.textContent).toContain('Pending approvals');
    expect(metric('approvals')?.textContent).toContain('1');
    expect(mounted.text()).toContain('Orders 3');
    expect(metric('upnl')?.querySelector('dd')?.getAttribute('data-tone')).toBe('up');
    mounted.unmount();
  });

  test('列表读取失败时显示重试，重试后出现行', async () => {
    let attempts = 0;
    const mounted = mount(
      <SessionTradingSection
        sessionId="agent-1"
        localeSource={createLocaleSource()}
        listSessions={async () => {
          attempts += 1;
          if (attempts === 1) throw new Error('boom');
          return [row('es_1', ['agent-1'], { title: '恢复', mode: 'paper', status: 'running' })];
        }}
        readSessionView={async () => viewOf()}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain('Could not load executor sessions');
    const retry = mounted.query('.dsh-invest-session-trading-retry') as HTMLButtonElement;
    await flush(() => { retry.click(); });
    await flush(async () => { await Promise.resolve(); });
    await flush(async () => { await Promise.resolve(); });
    expect(attempts).toBe(2);
    expect(mounted.text()).toContain('恢复');
    mounted.unmount();
  });

  test('主视图读取失败时保留绑定行，并可重试', async () => {
    let attempts = 0;
    const mounted = mount(
      <SessionTradingSection
        sessionId="agent-1"
        localeSource={createLocaleSource()}
        listSessions={async () => [row('es_1', ['agent-1'], { title: '会话', mode: 'paper', status: 'running' })]}
        readSessionView={async () => {
          attempts += 1;
          if (attempts === 1) throw new Error('boom');
          return viewOf();
        }}
      />,
    );
    await flush(async () => { await Promise.resolve(); });
    await flush(async () => { await Promise.resolve(); });
    expect(mounted.text()).toContain('Could not load trading data');
    expect(mounted.query('[data-testid="session-trading-row"]')).not.toBeNull();
    const retry = mounted.query('.dsh-invest-session-trading-retry') as HTMLButtonElement;
    await flush(() => { retry.click(); });
    await flush(async () => { await Promise.resolve(); });
    await flush(async () => { await Promise.resolve(); });
    expect(attempts).toBe(2);
    expect(mounted.query('[data-testid="session-trading-metric"]')).not.toBeNull();
    mounted.unmount();
  });

  test('会话未就绪时不渲染', () => {
    const mounted = mount(
      <SessionTradingSection
        localeSource={createLocaleSource()}
        listSessions={async () => []}
      />,
    );
    expect(mounted.query('[data-testid="session-trading-panel"]')).toBeNull();
    mounted.unmount();
  });
});
