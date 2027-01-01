/**
 * 指标库宿主动作的端到端：通过 DSH 的 CLI 动作接口调用真实注册表。
 *
 * `invest_action` 工具在宿主进程里，Playwright 页面拿不到；这里读宿主写下的
 * 端点记录，用同一份 `POST /dsh-invest/actions/:name` 通道验证宿主动作。
 */

import { expect, test } from '@playwright/test';
import { hostAction } from '../../support/host-action.ts';

test('指标库宿主动作：search 与 get', async () => {
  const search = await hostAction('indicator.search', { query: 'ema', limit: 5 });
  expect(search['ok']).toBe(true);
  const data = search['result'] as { items?: { indicatorId?: string; nameZh?: string }[] } | undefined;
  const id = data?.items?.[0]?.indicatorId;
  expect(id).toBeTruthy();
  expect(data?.items?.[0]?.nameZh).toBeTruthy();

  const get = await hostAction('indicator.get', { indicatorId: id });
  expect(get['ok']).toBe(true);
  const source = get['result'] as { source?: string; sourceHash?: string } | undefined;
  expect(source?.source).toContain('//@version=6');
  expect(source?.sourceHash).toHaveLength(64);
});
