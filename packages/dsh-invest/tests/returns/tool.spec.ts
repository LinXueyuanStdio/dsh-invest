import { expect, it } from 'vitest';
import { createActionRegistry } from '../../src/shared/actions/registry.ts';
import { registerInstrumentDetailActions } from '../../src/client/instrument/actions.ts';
import { createBroker } from '../../src/host/actions/broker.ts';
import { invoke } from '../../src/host/actions/tool.ts';
import { ResultPages } from '../../src/host/actions/result-pages.ts';
import { focusAction } from '../../../../apps/dsh-invest-app-industry-chain/src/index.ts';

it('通过实际工具查看产业链动作，调用后续读快照', async () => {
  const hostActions = createActionRegistry();
  hostActions.register(focusAction(() => undefined));
  const broker = createBroker({ hostActions, clientActions: () => [] });
  const pages = new ResultPages();
  const context = { sessionId: 'test', cwd: process.env.DSH_HOME! };
  const call = async (name: string, args = {}) => {
    const reply = await invoke(broker, { name, args }, context, pages);
    if (!reply.ok) throw Error(reply.message);
    return reply.result;
  };
  try {
    await call('list_actions');
    await call('list_actions', { query: 'chain' });
    await call('view_action', { actionName: 'chain.focus' });
    const focus = await call('chain.focus', { chainId: 'battery' });
    const page = pages.first(Array(200).fill(focus), context) as { next: { args: object } };
    expect(await call('read_result', page.next.args)).toMatchObject({ page: 2 });
  } finally {
    pages.dispose();
  }
});

it('打开、切换、读取并关闭标的详情', async () => {
  const actions = createActionRegistry();
  const target = { venue: 'tencent', market: 'stock', ticker: '600519' };
  const controller = {
    getChartPort: () => undefined,
    setTab: () => true,
    getSnapshot: () => ({ id: 'test', target, symbols: [target], template: { id: 'stock' }, tab: 'chart', tabs: [] }),
  };
  registerInstrumentDetailActions(actions, {
    open: async () => ({ ok: true, instanceId: 'test', template: 'stock' }),
    focused: () => ({ controller }),
    close() {},
  } as never);
  await actions.get('detail.open')!.run({ instrument: target });
  await actions.get('detail.set_tab')!.run({ tabId: 'chart' });
  await actions.get('detail.state')!.run({});
  expect(await actions.get('detail.close')!.run({})).toEqual({ open: false });
});
