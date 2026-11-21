import { afterEach, expect, test, vi } from 'vitest';
import { ExecutorSessionList } from '../../src/client/components/executor-session-list.tsx';
import { flush, mount } from './helpers/kit.ts';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

test('lists only the sessions attributed to this strategy and opens them', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([
    { executorSessionId: 'es_1', createdAt: 1, lastSeq: 4, title: '主策略 · paper', status: 'running', strategyId: 'p1' },
    { executorSessionId: 'es_2', createdAt: 2, lastSeq: 4, title: '别的策略', status: 'stopped', strategyId: 'p2' },
  ]), { status: 200, headers: { 'content-type': 'application/json' } })));
  const onOpen = vi.fn();
  const t = (key: string): string => key;
  const view = mount(<ExecutorSessionList t={t} strategyId="p1" onOpen={onOpen} pollMs={0} />);
  await flush(() => {});
  expect(view.queryAll('[data-executor-session-row]')).toHaveLength(1);
  expect(view.text()).toContain('主策略 · paper');
  expect(view.text()).toContain('trading.session.status.running');
  expect(view.text()).not.toContain('别的策略');
  await flush(() => { (view.query('[data-executor-session-open="es_1"]') as HTMLButtonElement).click(); });
  expect(onOpen).toHaveBeenCalledWith('es_1', '主策略 · paper');
  view.unmount();
});
