import { expect, it } from 'vitest';
import { planReconcile, reconcilePolicyOf, RECONCILE_POLICIES } from '../../../src/host/trading/reconcile-policy.ts';

it('内置三条策略，未知 id 回落到 record', () => {
  expect(RECONCILE_POLICIES.map((policy) => policy.id)).toEqual(['record', 'auto-review', 'halt']);
  expect(reconcilePolicyOf('typo')).toMatchObject({ id: 'record' });
  expect(reconcilePolicyOf(undefined)).toMatchObject({ id: 'record' });
});

it('record 只派任务不叫醒；auto-review 叫醒；halt 先停再叫醒', () => {
  expect(planReconcile('record', undefined)).toMatchObject({ assign: true, notify: false, halt: false, target: 'current' });
  expect(planReconcile('auto-review', undefined)).toMatchObject({ assign: true, notify: true, halt: false, target: 'current' });
  expect(planReconcile('halt', undefined)).toMatchObject({ assign: true, notify: true, halt: true, target: 'current' });
});

it('只有 auto-review 接受后台新会话；其它策略忽略 target', () => {
  expect(planReconcile('auto-review', { target: 'new' }).target).toBe('new');
  expect(planReconcile('halt', { target: 'new' }).target).toBe('current');
  expect(planReconcile('record', { target: 'new' }).target).toBe('new');
});
