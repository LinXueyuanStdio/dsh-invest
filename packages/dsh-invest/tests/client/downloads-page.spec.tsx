/**
 * 下载历史数据的入口、页面壳与返回。
 *
 * 这一页是**同一个 tab 正文内的局部视图**,不是 shell 路由:投资策略 tab 是固定
 * 页面(`src/client/index.ts` 只注册 page),切路由就没有「回到策略」的入口。
 * @module tests/client/downloads-page
 */

import { afterEach, describe, expect, it } from 'vitest';
import { TradingWorkspacePage } from '../../src/client/components/trading-workspace-page.tsx';
import type { DownloadsApi } from '../../src/client/downloads-api.ts';
import type { Translate } from '../../src/client/i18n.ts';
import { interpolate } from '../../src/client/i18n.ts';
import { DICT_ZH } from '../../src/client/i18nZh.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';
import { setRequestWorkspace, setSessionId } from '../../src/client/session.ts';
import type { TradingApi } from '../../src/client/trading-api.ts';

/** 用真字典翻译;缺 key 时保留 key 本身,和回退路径同一套语义。 */
const t: Translate = (key, params) => interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

/** 壳阶段还不调用下载 API;注入一个空实现只为钉住接缝存在。 */
const fakeDownloadsApi = {} as unknown as DownloadsApi;

/** 一份能画出策略列表的最小交易客户端。 */
function fakeTradingApi(): TradingApi {
  const state = {
    accounts: { revision: 1, items: [] },
    strategies: { revision: 1, items: [{ id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 10 }] },
    runs: [],
  };
  return {
    async readState() { return state as never; },
    async listApprovals() { return []; },
  } as unknown as TradingApi;
}

/** 点一个按钮并等 React 把这一帧刷完。 */
async function click(view: Mounted, selector: string): Promise<void> {
  const element = view.query(selector);
  if (element === null) throw new Error(`找不到可点的元素:${selector}`);
  await flush(() => { (element as HTMLElement).click(); });
}

afterEach(() => {
  document.body.innerHTML = '';
  sessionStorage.clear();
  localStorage.clear();
  setSessionId(undefined);
  setRequestWorkspace(undefined);
});

describe('DownloadsPage 入口与页面壳', () => {
  it('策略页点「下载历史数据」切到下载页，返回回到策略页', async () => {
    const view = mount(
      <TradingWorkspacePage t={t} api={fakeTradingApi()} downloadsApi={fakeDownloadsApi} />,
    );
    await flush(() => {});

    await click(view, 'button[data-action="downloads"]');
    expect(view.text()).toContain('历史数据');
    expect(view.query('[data-testid="downloads-page"]')).not.toBeNull();

    await click(view, 'button[data-action="back"]');
    expect(view.query('[data-testid="downloads-page"]')).toBeNull();
    // 回到的必须是策略页,而不是一个空白正文。
    expect(view.text()).toContain(DICT_ZH['trading.workspace.root']);
    expect(view.query('[data-testid="strategy-row-main"]')).not.toBeNull();

    view.unmount();
  });

  it('四个 tab 是壳:默认任务页,切换后只画对应的空面板', async () => {
    const view = mount(
      <TradingWorkspacePage t={t} api={fakeTradingApi()} downloadsApi={fakeDownloadsApi} />,
    );
    await flush(() => {});
    await click(view, 'button[data-action="downloads"]');

    const tabs = view.queryAll('[role="tab"]');
    expect(tabs).toHaveLength(4);
    expect(view.query('[data-testid="downloads-panel-tasks"]')).not.toBeNull();
    expect(view.query('[data-testid="downloads-panel-coverage"]')).toBeNull();

    await click(view, 'button[data-action="tab-coverage"]');
    expect(view.query('[data-testid="downloads-panel-coverage"]')).not.toBeNull();
    expect(view.query('[data-testid="downloads-panel-tasks"]')).toBeNull();
    expect(view.query('[aria-selected="true"]')?.getAttribute('data-action')).toBe('tab-coverage');

    view.unmount();
  });

  it('只读黄条在壳阶段就画出来，并带可断言的文本', async () => {
    const view = mount(
      <TradingWorkspacePage t={t} api={fakeTradingApi()} downloadsApi={fakeDownloadsApi} />,
    );
    await flush(() => {});
    await click(view, 'button[data-action="downloads"]');

    const banner = view.query('[data-testid="downloads-readonly"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toBe(DICT_ZH['downloads.readonly']);

    view.unmount();
  });
});
