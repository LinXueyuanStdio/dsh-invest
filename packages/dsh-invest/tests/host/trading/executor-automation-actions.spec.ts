import { expect, it, vi } from 'vitest';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { validateArgs } from '../../../src/host/actions/args.ts';
import { registerExecutorBridgeActions, type ExecutorActionOptions } from '../../../src/host/trading/executor-actions.ts';
import type { AutomationControl } from '../../../src/host/trading/automation-host.ts';
import type { AutomationPreview } from '../../../src/shared/trading/automation-preview.ts';

const context = { sessionId: 'operator', cwd: '/workspace' };
const request = {
  id: '7532c4f7-50a2-43ba-b3d8-8494ab493afb', accountId: 'a1',
  instrument: { venue: 'test', ticker: 'ABC', market: 'linear-usdt' },
  plan: { kind: 'grid', lower: 10, upper: 11, levels: 1, cycles: 1, qty: 2 },
  contract: { direction: 'long', reduceOnly: false, leverage: 2 }, budget: 20,
} as const;
const { id: automationId, ...fields } = request;
const preview: AutomationPreview = {
  ...fields, notional: 20, reserved: 10, reserveCurrency: 'USDT', currency: 'USDT', unit: 'coin',
};
const item = { ...request, status: 'running' } as const;
const args = { ...fields, automationId, executorSessionId: 'es' };

function fixture(mode: 'paper' | 'live', confirmLiveAutomation?: ExecutorActionOptions['confirmLiveAutomation']) {
  const registry = createActionRegistry();
  const control = {
    list: vi.fn<AutomationControl['list']>(async () => [item]),
    start: vi.fn<AutomationControl['start']>(async () => item),
    stop: vi.fn<AutomationControl['stop']>(async () => ({ ...item, status: 'stopped' })),
    preview: vi.fn<AutomationControl['preview']>(async () => preview),
  };
  const session = {
    executorSessionId: 'es', status: 'running', accounts: [{ accountId: 'a1', mode, executorId: 'exec' }],
    policy: { mode: 'human-approval' }, link: { status: 'linked', sessionIds: ['operator'] },
  };
  const api: ExecutorSessionApi = {
    async snapshot() { return session as never; },
    async submit() { throw new Error('策略动作不能直接下单'); },
    async history() { return {} as never; },
    async *eventStream() {},
    async *journal() {},
  };
  const automationsFor = vi.fn(async () => control);
  const dispose = registerExecutorBridgeActions(registry, async () => api, { automationsFor, confirmLiveAutomation });
  const action = (name: string) => registry.get('executor.automation.' + name)!;
  return { registry, action, control, session, automationsFor, dispose };
}

it('按当前会话和工作区路由预演、启动、列出和停用，模拟盘不转发伪造的人审参数', async () => {
  const { action, control, automationsFor, dispose } = fixture('paper');
  expect(validateArgs(action('preview').args, args)).toBeUndefined();
  expect(validateArgs(action('start').args, { ...args, reviewed: preview })).toBeUndefined();
  expect(await action('preview').run(args, context)).toBe(preview);
  expect(control.preview).toHaveBeenCalledWith('es', request);
  expect(await action('start').run({ ...args, reviewed: preview, confirmLive: true, actor: 'human' }, context)).toEqual({ ...fields, automationId, status: 'running' });
  expect(control.start).toHaveBeenCalledWith('es', { ...request, reviewed: preview }, undefined);
  expect(await action('list').run({ executorSessionId: 'es' }, context)).toEqual([{ ...fields, automationId, status: 'running' }]);
  expect(await action('stop').run({ executorSessionId: 'es', automationId: args.automationId }, context)).toMatchObject({ status: 'stopped' });
  expect(control.stop).toHaveBeenCalledWith('es', args.automationId);
  expect(automationsFor).toHaveBeenCalledWith(context, 'es');
  dispose();
  for (const name of ['preview', 'start', 'stop', 'list']) expect(action(name)).toBeUndefined();
});

it.each(['paper', 'live'] as const)('forwards only the trusted cancellation signal to %s start', async (mode) => {
  const { action, control } = fixture(mode, async () => true);
  const signal = new AbortController().signal;
  await action('start').run({ ...args, reviewed: preview, signal: 'forged' }, { ...context, signal });
  expect(control.start.mock.calls[0]?.[2]).toBe(signal);
});

it.each(['start', 'stop'])('参数里的 agentSessionId 不能代替 %s 的实际绑定', async (name) => {
  const { action, control } = fixture('paper');
  const spoof = { ...args, actor: 'human', agentSessionId: context.sessionId };
  await expect(action(name).run(spoof)).rejects.toThrow('not-operator');
  await expect(action(name).run(spoof, { sessionId: 'someone' })).rejects.toThrow('not-operator');
  expect(control.start).not.toHaveBeenCalled();
  expect(control.stop).not.toHaveBeenCalled();
});

it('实盘仅用服务端预演询问用户，批准后携带同一份预演交给运行时复核', async () => {
  const confirm = vi.fn(async () => true);
  const { action, control } = fixture('live', confirm);
  const forged = { ...preview, budget: 1 };
  await expect(action('start').run({ ...args, reviewed: forged, confirmLive: true }, context))
    .rejects.toThrow('preview-changed');
  expect(confirm).not.toHaveBeenCalled();
  expect(control.start).not.toHaveBeenCalled();
  const supplied = structuredClone(preview);
  await action('start').run({ ...args, reviewed: supplied }, context);
  expect(confirm).toHaveBeenCalledWith(context, { executorSessionId: 'es', preview });
  expect(control.start).toHaveBeenCalledWith('es', { ...request, reviewed: preview, confirmLive: true }, undefined);
  expect((control.start.mock.calls[0]![1] as { reviewed: unknown }).reviewed).toBe(preview);
});

it('实盘未启用逐单审批时仍可预演和停用，但不能启动', async () => {
  const confirm = vi.fn(async () => true);
  const { action, session, control } = fixture('live', confirm);
  session.policy.mode = 'full-access';
  await expect(action('start').run({ ...args, confirmLive: true }, context)).rejects.toThrow('human-approval-required');
  await action('preview').run(args, context);
  await action('stop').run(args, context);
  expect(control.stop).toHaveBeenCalledWith('es', args.automationId);
  expect(confirm).not.toHaveBeenCalled();
  expect(control.start).not.toHaveBeenCalled();
});

it('用户拒绝或没有确认通道时，agent 自填确认无法启动实盘', async () => {
  for (const confirm of [undefined, async () => false]) {
    const { action, control } = fixture('live', confirm);
    await expect(action('start').run({ ...args, confirmLive: true }, context)).rejects.toThrow('live-confirm-required');
    expect(control.start).not.toHaveBeenCalled();
  }
});

it.each(['aborted', 'unlinked', 'policy'])('审批期间发生 %s 后已返回的同意不再生效', async (kind) => {
  const abort = new AbortController();
  const { action, session, control } = fixture('live', async () => {
    if (kind === 'aborted') abort.abort();
    if (kind === 'unlinked') session.link.sessionIds = [];
    if (kind === 'policy') session.policy.mode = 'full-access';
    return true;
  });
  await expect(action('start').run(args, { ...context, signal: abort.signal })).rejects.toThrow();
  expect(control.start).not.toHaveBeenCalled();
});
