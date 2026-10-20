import { describe, expect, test, vi } from 'vitest';
import { StrategyDetail } from '../../src/client/components/strategy-detail.tsx';
import type { TradingApi } from '../../src/client/trading-api.ts';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import type { RunSummary } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

/** 字典在这里是恒等式:断言看到的是 key,所以「有没有说」比「说得美不美」更清楚。 */
const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}|${Object.values(params).join(':')}`;

const limits = {
  maxOrderNotional: 1000,
  maxDailyNotional: 10000,
  maxDailyOrders: 20,
  maxPositionNotional: 300,
  symbolAllowlist: ['BTC/USDT'],
  reduceOnlyWhenStale: true,
  maxDailyLoss: 100,
  maxDrawdownPct: 10,
  pauseAfterConsecutiveLosses: 3,
  maxSlippageBps: 50,
};
const portfolio = { id: 'main', slug: 'main', name: 'Main', accountIds: ['paper'], createdAt: 1, updatedAt: 10 };
const accounts = [{
  id: 'paper', label: 'Paper', executorId: 'paper', mode: 'paper', limits,
  defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1,
}];
const run = {
  id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'paper',
  executionMode: 'paper', sessionId: 'sess-1', status: 'running', riskMode: 'autonomous',
  riskPolicies: [], createdAt: 2, startedAt: 5,
};
const strategy = {
  id: 'main', slug: 'main', name: 'Main', portfolio, accounts, runs: [run], dataProviderIds: ['binance'],
} as unknown as StrategyView;

const summary = { runId: 'r1', pnl: 12, pnlPct: 0.24, orders: 3, trades: 2, fees: 0.1, durationMs: 723000 };

function detail(overrides: {
  strategy?: StrategyView;
  api?: TradingApi;
  summaries?: Readonly<Record<string, RunSummary>>;
  onOpenRun?: (runId: string) => void;
  locale?: string;
} = {}): ReturnType<typeof mount> {
  return mount(
    <StrategyDetail
      t={t}
      strategy={overrides.strategy ?? strategy}
      onOpenRun={overrides.onOpenRun ?? vi.fn()}
      onRunStrategy={vi.fn()}
      onBack={vi.fn()}
      api={overrides.api}
      summaries={overrides.summaries}
      locale={overrides.locale}
    />,
  );
}

describe('StrategyDetail / Runs 表', () => {
  test('11 列按设计顺序排,每行列数对齐', () => {
    const view = detail();
    expect(view.queryAll('.dsh-invest-strategy-table thead th').map((cell) => cell.textContent))
      .toEqual([
        'trading.runs.name', 'trading.run.status', 'trading.runs.type', 'trading.runs.account',
        'trading.strategies.risk', 'trading.runs.started', 'trading.runs.duration',
        'trading.metric.pnl', 'trading.runs.orders', 'trading.runs.trades', 'trading.runs.session',
      ]);
    expect(view.queryAll('.dsh-invest-strategy-table > tbody > tr').map((row) => row.children.length)).toEqual([11]);
    expect(view.queryAll('.dsh-invest-strategy-table thead th').map((cell) => cell.getAttribute('data-col')))
      .toEqual(['name', 'status', 'type', 'accounts', 'risk', 'started', 'duration', 'pnl', 'orders', 'trades', 'session']);
    view.unmount();
  });

  test('整行可点,行内按钮也能打开 Run;两者都不重复触发', async () => {
    const onOpenRun = vi.fn();
    const view = detail({ onOpenRun });
    await flush(() => { (view.query('[data-testid="detail-run-r1"]') as HTMLButtonElement).click(); });
    expect(onOpenRun).toHaveBeenCalledTimes(1);
    expect(onOpenRun).toHaveBeenCalledWith('r1');
    onOpenRun.mockClear();
    await flush(() => { (view.query('[data-testid="detail-run-row-r1"] td[data-col="status"]') as HTMLElement).click(); });
    expect(onOpenRun).toHaveBeenCalledTimes(1);
    expect(onOpenRun).toHaveBeenCalledWith('r1');
    view.unmount();
  });

  test('summary 的 PnL/订单/成交/时长落在对应格子', () => {
    const view = detail({ summaries: { r1: summary } });
    const row = view.query('.dsh-invest-strategy-table > tbody > tr') as HTMLTableRowElement;
    const cell = (col: string): string => row.querySelector(`td[data-col="${col}"]`)?.textContent ?? '';
    expect(cell('pnl')).toContain('+$12.00');
    expect(cell('pnl')).toContain('+0.24%');
    expect(row.querySelector('[data-tone="up"]')).not.toBeNull();
    expect(cell('orders')).toBe('3');
    expect(cell('trades')).toBe('2');
    expect(cell('duration')).toBe('12m 03s');
    expect(cell('accounts')).toBe('Paper');
    expect(cell('risk')).toBe('trading.risk.autonomous');
    expect(cell('type')).toBe('trading.mode.paper');
    expect(cell('session')).toBe('trading.session.attached');
    view.unmount();
  });

  test('缺 summary / 账户 / 起始时间 / 会话时一律写 -,不编 0', () => {
    const sparse = {
      ...strategy,
      portfolio: { ...portfolio, updatedAt: 0 },
      runs: [{ ...run, accountId: 'unknown', sessionId: '', startedAt: undefined }],
    } as unknown as StrategyView;
    const view = detail({ strategy: sparse });
    const row = view.query('.dsh-invest-strategy-table > tbody > tr') as HTMLTableRowElement;
    const cell = (col: string): string => row.querySelector(`td[data-col="${col}"]`)?.textContent ?? '';
    expect(cell('started')).toBe('—');
    expect(cell('duration')).toBe('—');
    expect(cell('pnl')).toBe('—');
    expect(cell('orders')).toBe('—');
    expect(cell('trades')).toBe('—');
    expect(cell('accounts')).toBe('—');
    expect(cell('session')).toBe('—');
    // updatedAt=0 是「没记录」,不是 1970 年:整块 Updated 不出现。
    expect(view.text()).not.toContain('trading.strategy.updated');
    view.unmount();
  });

  test('状态胶囊由 runs 推导(运行中/暂停/停止/无 Run)', () => {
    const cases: ReadonlyArray<readonly [string, readonly unknown[]]> = [
      ['running', [run]],
      ['paused', [{ ...run, status: 'paused' }]],
      ['stopped', [{ ...run, status: 'stopped' }]],
      ['created', []],
    ];
    for (const [expected, runs] of cases) {
      const view = detail({ strategy: { ...strategy, runs } as unknown as StrategyView });
      expect(view.query('.dsh-invest-strategy-about .dsh-invest-status')?.textContent)
        .toBe(`trading.run.status.${expected}`);
      view.unmount();
    }
  });

  test('状态取最新的一条 Run,而不是数组里的第一条', () => {
    // 旧 Run 已停止、随后新建了一条:策略是「待启动」,不是旧 Run 的「已停止」。
    const stoppedOld = { ...run, id: 'r-old', status: 'stopped', createdAt: 10 };
    const createdNew = { ...run, id: 'r-new', status: 'created', createdAt: 20 };
    const created = detail({ strategy: { ...strategy, runs: [stoppedOld, createdNew] } as unknown as StrategyView });
    expect(created.query('.dsh-invest-strategy-about .dsh-invest-status')?.textContent).toBe('trading.run.status.created');
    created.unmount();

    // 更早那个还在跑,但最新一条已中断:胶囊必须说中断 —— 数组顺序(新在前)也不影响。
    const runningOld = { ...run, id: 'r-run', status: 'running', createdAt: 5 };
    const interruptedNew = { ...run, id: 'r-int', status: 'interrupted', createdAt: 30 };
    const interrupted = detail({ strategy: { ...strategy, runs: [interruptedNew, runningOld] } as unknown as StrategyView });
    expect(interrupted.query('.dsh-invest-strategy-about .dsh-invest-status')?.textContent).toBe('trading.run.status.interrupted');
    interrupted.unmount();
  });

  test('没有 Run 时风险模式回退到账户默认值,而不是显示 —', () => {
    // 设计里 About 永远有一个风险标签;Run 还没建时,账户的 defaultRiskMode 才是真话。
    const view = detail({ strategy: { ...strategy, runs: [] } as unknown as StrategyView });
    expect(view.query('.dsh-invest-strategy-about .dsh-invest-status')?.textContent).toBe('trading.run.status.created');
    expect(view.query('.dsh-invest-strategy-about .dsh-invest-strategy-tag')?.textContent).toBe('trading.risk.autonomous');
    view.unmount();
  });

  test('Runs 表沿用列表的 data-col 降级档位(accounts/risk 在窄面板先走)', () => {
    const view = detail();
    const cols = view.queryAll('.dsh-invest-strategy-table thead th').map((cell) => cell.getAttribute('data-col'));
    expect(cols).toContain('accounts');
    expect(cols).toContain('risk');
    view.unmount();
  });
});

describe('StrategyDetail / About', () => {
  test('身份块:标识、状态胶囊、路径、硬性上限', () => {
    const view = detail();
    expect(view.query('.dsh-invest-strategy-mark')?.textContent).toBe('M');
    const pill = view.query('.dsh-invest-strategy-about .dsh-invest-status');
    expect(pill?.textContent).toBe('trading.run.status.running');
    expect(pill?.getAttribute('data-tone')).toBe('ok');
    expect(view.text()).toContain('strategies/main');
    expect(view.text()).toContain('trading.risk.autonomous');
    expect(view.text()).toContain('trading.strategy.hardLimits');
    expect(view.text()).toContain('$1,000.00');
    expect(view.text()).toContain('$10,000.00');
    expect(view.text()).toContain('BTC/USDT');
    expect(view.text()).toContain('binance');
    expect(view.text()).toContain('Paper');
    view.unmount();
  });

  test('账户没有数值上限时不画 Hard limits,不编 0', () => {
    const account = accounts[0]!;
    const view = detail({
      strategy: { ...strategy, accounts: [{ ...account, limits: {} }] } as unknown as StrategyView,
    });
    expect(view.query('.dsh-invest-strategy-limit-line')).toBeNull();
    expect(view.text()).not.toContain('trading.strategy.hardLimits');
    view.unmount();
  });

  test('白名单为空或缺失时不画 Allowlist 片段', () => {
    const account = accounts[0]!;
    const empty = detail({
      strategy: {
        ...strategy,
        accounts: [{ ...account, limits: { ...limits, symbolAllowlist: [] } }],
      } as unknown as StrategyView,
    });
    expect(empty.text()).toContain('trading.strategy.hardLimits');
    expect(empty.text()).not.toContain('trading.strategy.allowlist');
    empty.unmount();

    const missing = detail({
      strategy: {
        ...strategy,
        accounts: [{ ...account, limits: { maxOrderNotional: 1000, maxDailyNotional: 5000 } }],
      } as unknown as StrategyView,
    });
    expect(missing.text()).toContain('trading.strategy.hardLimitOrder');
    expect(missing.text()).toContain('$1,000.00');
    expect(missing.text()).toContain('trading.strategy.hardLimitDaily');
    expect(missing.text()).toContain('$5,000.00');
    expect(missing.text()).not.toContain('trading.strategy.allowlist');
    missing.unmount();
  });

  test('description 与 tags 只在有值时才画', () => {
    const described = detail({
      strategy: {
        ...strategy,
        portfolio: { ...portfolio, description: 'Trade 4h breakouts', tags: ['4h', 'breakout'] },
      } as unknown as StrategyView,
    });
    expect(described.query('.dsh-invest-strategy-about-text')?.textContent).toBe('Trade 4h breakouts');
    expect(described.text()).toContain('4h');
    expect(described.text()).toContain('breakout');
    described.unmount();

    const plain = detail();
    expect(plain.query('.dsh-invest-strategy-about-text')).toBeNull();
    expect(plain.query('.dsh-invest-strategy-about-tags')).toBeNull();
    plain.unmount();
  });

  test('没有账户时只说没有账户,不画空列表', () => {
    const view = detail({
      strategy: { ...strategy, accounts: [], runs: [] } as unknown as StrategyView,
    });
    expect(view.text()).toContain('trading.strategy.noAccounts');
    expect(view.text()).toContain('trading.runs.empty');
    expect(view.queryAll('.dsh-invest-strategy-table thead th')).toHaveLength(11);
    view.unmount();
  });
});

describe('StrategyDetail / 文件区', () => {
  test('文件区是表格:Name / Description / Last change', () => {
    const view = detail();
    expect(view.queryAll('.dsh-invest-strategy-file-table thead th')
      .map((cell) => cell.textContent)
      .filter((text) => text !== ''))
      .toEqual(['trading.files.name', 'trading.files.description', 'trading.files.lastChange']);
    expect(view.queryAll('.dsh-invest-strategy-file-table thead th').map((cell) => cell.getAttribute('data-col')))
      .toEqual(['name', 'description', 'last', 'actions']);
    expect(view.text()).toContain('runs/');
    expect(view.text()).toContain('strategy.md');
    expect(view.queryAll('.dsh-invest-strategy-file-table tbody td[data-col="last"]').map((cell) => cell.textContent))
      .toEqual(['1970-01-01', '1970-01-01']);
    view.unmount();
  });

  test('Last change / Updated 走同一个日期助手,en 与 zh 都可复核', () => {
    const en = detail({ locale: 'en' });
    expect(en.queryAll('.dsh-invest-strategy-file-table tbody td[data-col="last"]').map((cell) => cell.textContent))
      .toEqual(['01/01/1970', '01/01/1970']);
    expect(en.text()).toContain('trading.strategy.updated|01/01/1970');
    en.unmount();

    const zh = detail({ locale: 'zh' });
    expect(zh.queryAll('.dsh-invest-strategy-file-table tbody td[data-col="last"]').map((cell) => cell.textContent))
      .toEqual(['1970/01/01', '1970/01/01']);
    zh.unmount();
  });

  test('markdown 卡头显示 document.path', async () => {
    const api = {
      async readStrategyDocument() {
        return { path: 'strategies/main/strategy.md', markdown: '# Main plan\n' };
      },
    } as never;
    const view = detail({ api });
    await flush(() => {});
    expect(view.query('.dsh-invest-strategy-md-path')?.textContent).toBe('strategies/main/strategy.md');
    expect(view.query('.dsh-invest-strategy-markdown')?.textContent).toContain('# Main plan');
    view.unmount();
  });

  test('读取中与读取失败分开:失败带错误文案和重试按钮', async () => {
    let settle: ((document: { path: string; markdown: string }) => void) | undefined;
    const pending = {
      readStrategyDocument: () => new Promise((resolve) => { settle = resolve; }),
    } as never;
    const loading = detail({ api: pending });
    await flush(() => {});
    // 文件卡的加载文案是 files 专用的,不复用整页的 trading.loading。
    expect(loading.text()).toContain('trading.files.loading');
    expect(loading.text()).not.toContain('trading.loading');
    expect(loading.query('.dsh-invest-strategy-retry')).toBeNull();
    await flush(() => { settle?.({ path: 'strategies/main/strategy.md', markdown: '# late' }); });
    expect(loading.text()).toContain('# late');
    loading.unmount();

    let calls = 0;
    const flaky = {
      async readStrategyDocument() {
        calls += 1;
        if (calls === 1) throw new Error('disk down');
        return { path: 'strategies/main/strategy.md', markdown: '# back' };
      },
    } as never;
    const failing = detail({ api: flaky });
    await flush(() => {});
    expect(failing.text()).toContain('disk down');
    expect(failing.query('.dsh-invest-strategy-md-path')).toBeNull();
    const retry = failing.query('.dsh-invest-strategy-retry') as HTMLButtonElement;
    expect(retry).not.toBeNull();
    await flush(() => { retry.click(); });
    await flush(() => {});
    expect(failing.text()).toContain('# back');
    expect(failing.text()).not.toContain('disk down');
    failing.unmount();
  });

  test('没有读取接口时如实说「尚未落盘」,不说在读取', async () => {
    const view = detail();
    await flush(() => {});
    expect(view.text()).toContain('trading.files.unavailable');
    expect(view.text()).not.toContain('trading.loading');
    view.unmount();
  });
});
