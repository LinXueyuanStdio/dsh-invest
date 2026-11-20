/**
 * 「待审批与审计」对话框:工作区级 inbox 的数据与动作。
 *
 * 这一层不关心它从哪个按钮打开 —— 那是 `trading-header.spec` 与页面 spec 的事。
 * 这里钉三件事:读哪几份数据、三条动作各自调了什么、失败与空态说不说话。
 * @module tests/client/activity-dialog
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { ActivityDialog } from '../../src/client/components/activity-dialog.tsx';
import { setSessionId } from '../../src/client/shell.ts';
import type { PendingApproval, TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { flush, mount } from './helpers/kit.ts';

/** 只导 key:这一层断的是行为,不是文案。 */
const t = (key: string): string => key;

/** 一条待审批(limit 单,1 分钟后过期)。 */
const approval: PendingApproval = {
  id: 'ap1',
  executorSessionId: 'r1',
  summary: 'BTC/USDT Buy 0.001',
  order: { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.001, type: 'limit', limitPrice: 10000 },
  createdAt: 1,
  status: 'pending',
  expiresAt: Date.now() + 60_000,
};

/** 工作区状态:一个 strategy 挂在本会话上。 */
const state = {
  accounts: { revision: 0, items: [{ id: 'a1', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskRuleId: 'full-access',  createdAt: 1, updatedAt: 1 }] },
  strategies: { revision: 0, items: [{ id: 'p1', name: 'Main', slug: 'main', createdAt: 1, updatedAt: 1, attachedSessionId: 's1' }] },
  executorSessions: [{ id: 'r1', slug: 'r1', strategyId: 'p1', name: 'Executor Session 1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, sessionId: '', status: 'running', riskRuleId: 'full-access',  createdAt: 1 }],
} as unknown as TradingState;

interface Recorder {
  readonly decided: Array<[string, string]>;
  readonly placed: unknown[];
  readonly cancelled: string[];
  readonly auditLimits: number[];
  readonly client: TradingApi;
}

/**
 * 造一个有记录的客户端。
 * @param options - 覆盖审批列表/审计/状态。
 * @returns 调用记录与客户端。
 */
function api(options: { approvals?: readonly PendingApproval[]; audit?: Array<Record<string, unknown>>; failAudit?: boolean } = {}): Recorder {
  const decided: Array<[string, string]> = [];
  const placed: unknown[] = [];
  const cancelled: string[] = [];
  const auditLimits: number[] = [];
  const client = {
    async readState() { return state; },
    async listApprovals() { return options.approvals ?? [approval]; },
    async readAudit(limit = 100) {
      auditLimits.push(limit);
      if (options.failAudit === true) throw new Error('audit offline');
      return options.audit ?? [{ type: 'account.created', accountId: 'a1' }];
    },
    async decideApproval(id: string, outcome: string) {
      decided.push([id, outcome]);
      return { ...approval, status: outcome === 'rejected' ? 'rejected' : 'approved' };
    },
    async placeOrder(input: unknown) { placed.push(input); return {}; },
    async cancelApproval(id: string) { cancelled.push(id); return true; },
  } as unknown as TradingApi;
  return { decided, placed, cancelled, auditLimits, client };
}

afterEach(() => {
  setSessionId(undefined);
  document.body.innerHTML = '';
});

describe('ActivityDialog', () => {
  test('renders pending approvals and the audit trail', async () => {
    const recorder = api();
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    const dialog = document.body.querySelector('.dsh-invest-activity-dialog')!;
    expect(dialog).not.toBeNull();
    expect(dialog.textContent).toContain('BTC/USDT Buy 0.001');
    expect(dialog.textContent).toContain('account.created');
    // 标题与两节的字典 key(文案不在这一层断言)。
    expect(dialog.textContent).toContain('trading.inbox.title');
    expect(dialog.textContent).toContain('activity.approvals');
    expect(dialog.textContent).toContain('activity.audit');
    view.unmount();
  });

  test('approving places the approved order and reports the change', async () => {
    setSessionId('s1');
    const recorder = api();
    const onChanged = vi.fn();
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} onChanged={onChanged} />);
    await flush(() => {});
    await flush(() => { (document.body.querySelector('[data-testid="approval-ap1-approve"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(recorder.decided).toEqual([['ap1', 'allowed-once']]);
    // 批准之后订单才真的出去:只改审批状态等于什么都没做。
    expect(recorder.placed).toEqual([{ ...approval.order, approvalId: 'ap1', type: 'limit', limitPrice: 10000 }]);
    expect(onChanged).toHaveBeenCalled();
    view.unmount();
  });

  test('rejecting and dismissing go through their own endpoints', async () => {
    setSessionId('s1');
    const recorder = api();
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (document.body.querySelector('[data-testid="approval-ap1-reject"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(recorder.decided).toEqual([['ap1', 'rejected']]);
    expect(recorder.placed).toHaveLength(0);

    await flush(() => { (document.body.querySelector('[data-testid="approval-ap1-dismiss"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(recorder.cancelled).toEqual(['ap1']);
    view.unmount();
  });

  test('a strategy attached to another session cannot be decided here', async () => {
    setSessionId('s2');
    const recorder = api();
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    for (const action of ['approve', 'reject', 'dismiss']) {
      const button = document.body.querySelector(`[data-testid="approval-ap1-${action}"]`) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
    }
    view.unmount();
  });

  test('an expired approval is shown but cannot be acted on', async () => {
    setSessionId('s1');
    const recorder = api({ approvals: [{ ...approval, expiresAt: Date.now() - 1000 }] });
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    const dialog = document.body.querySelector('.dsh-invest-activity-dialog')!;
    expect(dialog.textContent).toContain('activity.expired');
    expect((document.body.querySelector('[data-testid="approval-ap1-approve"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('loads more audit entries with a larger limit', async () => {
    const recorder = api();
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (document.body.querySelector('[data-testid="activity-audit-more"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(recorder.auditLimits).toEqual([100, 200]);
    view.unmount();
  });

  test('a failed read is explained instead of drawn as empty', async () => {
    const recorder = api({ failAudit: true });
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    const dialog = document.body.querySelector('.dsh-invest-activity-dialog')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('audit offline');
    view.unmount();
  });

  test('empty approvals and audit say so', async () => {
    const recorder = api({ approvals: [], audit: [] });
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    const dialog = document.body.querySelector('.dsh-invest-activity-dialog')!;
    expect(dialog.textContent).toContain('activity.noApprovals');
    expect(dialog.textContent).toContain('activity.empty');
    view.unmount();
  });

  test('closes on Escape, on the close button and on the mask', async () => {
    const recorder = api();
    const onClose = vi.fn();
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={onClose} />);
    await flush(() => {});
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onClose).toHaveBeenCalledTimes(1);
    await flush(() => { (document.body.querySelector('[data-testid="activity-dialog-close"]') as HTMLButtonElement).click(); });
    expect(onClose).toHaveBeenCalledTimes(2);
    // 遮罩:点在卡本体上不关,点在遮罩上关(遮罩由宿主 Modal 画)。
    const dialog = document.body.querySelector('.dsh-invest-activity-dialog') as HTMLElement;
    const mask = document.body.querySelector('[data-testid="stub-modal-mask"]') as HTMLElement;
    await flush(() => { dialog.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(2);
    await flush(() => { mask.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(onClose).toHaveBeenCalledTimes(3);
    view.unmount();
  });

  test('closed renders nothing and reads nothing', async () => {
    const recorder = api();
    const readState = vi.spyOn(recorder.client, 'readState');
    const view = mount(<ActivityDialog t={t} open={false} api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    expect(document.body.querySelector('.dsh-invest-activity-dialog')).toBeNull();
    expect(readState).not.toHaveBeenCalled();
    view.unmount();
  });

  test('no client is a readable error, not a blank dialog', async () => {
    const view = mount(<ActivityDialog t={t} open onClose={vi.fn()} />);
    await flush(() => {});
    const dialog = document.body.querySelector('.dsh-invest-activity-dialog')!;
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('trading.unavailable');
    view.unmount();
  });

  test('approving a market order carries its real reference price', async () => {
    setSessionId('s1');
    const order = { ...approval.order, type: 'market' as const, referencePrice: 123 };
    const recorder = api({ approvals: [{ ...approval, order }] });
    const view = mount(<ActivityDialog t={t} open api={recorder.client} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (document.body.querySelector('[data-testid="approval-ap1-approve"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(recorder.placed).toEqual([{ ...order, approvalId: 'ap1', type: 'market', referencePrice: 123 }]);
    view.unmount();
  });

  test('a failing approve or dismiss is shown and leaves the dialog open', async () => {
    setSessionId('s1');
    const failingPlace = api();
    failingPlace.client.placeOrder = async () => { throw new Error('place offline'); };
    const first = mount(<ActivityDialog t={t} open api={failingPlace.client} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (document.body.querySelector('[data-testid="approval-ap1-approve"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(document.body.querySelector('.dsh-invest-activity-dialog [role="alert"]')?.textContent).toBe('place offline');
    first.unmount();
    document.body.innerHTML = '';

    const failingCancel = api();
    failingCancel.client.cancelApproval = async () => { throw new Error('cancel offline'); };
    const second = mount(<ActivityDialog t={t} open api={failingCancel.client} onClose={vi.fn()} />);
    await flush(() => {});
    await flush(() => { (document.body.querySelector('[data-testid="approval-ap1-dismiss"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(document.body.querySelector('.dsh-invest-activity-dialog [role="alert"]')?.textContent).toBe('cancel offline');
    second.unmount();
  });
});
