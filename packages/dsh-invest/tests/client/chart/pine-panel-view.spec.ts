/**
 * Pine 面板视图:标签、运行顺序、历史与结果视图。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountPinePanel } from '../../../src/client/chart/pine-panel/view.ts';
import type { PinePanelHost, PinePanelState, PineRunDetail } from '../../../src/client/chart/pine-panel/types.ts';
import type { Report, Study } from '../../../src/shared/document.ts';

const STUDY: Study = {
  id: 's1',
  language: 'pine',
  visible: true,
  title: 'MA',
  source: '//@version=6\nstrategy("MA")\nplot(close)',
  inputs: { length: 20 },
};

const REPORT: Report = {
  id: 'r_run-1',
  name: 'run-1',
  studyId: 's1',
  scriptHash: 'hash',
  source: { file: 'backtest/run-1/data/x.jsonl', rows: 10, from: 1, to: 10 },
  metrics: { totalReturnPct: 12.3, maxDrawdownPct: 4.2, trades: 2, finalEquity: 112_300, sharpe: 1.2 },
  mode: 'strategy',
  createdAt: 1_700_000_000_000,
};

const DETAIL: PineRunDetail = {
  name: 'run-1',
  mode: 'strategy',
  initialCash: 100_000,
  scriptHash: 'hash',
  metrics: REPORT.metrics,
  equity: [{ time: 1, value: 100_000 }, { time: 2, value: 112_300 }],
  trades: [
    { entryTime: 1, entryPrice: 100, exitTime: 2, exitPrice: 101, qty: 1, pnl: 100 },
    { entryTime: 2, entryPrice: 101, exitTime: 3, exitPrice: 100, qty: 1, pnl: -50 },
  ],
  studyId: 's1',
  inputs: { length: 20 },
  from: 1,
  to: 2,
};

const PANEL: PinePanelState = {
  tabs: [{ id: 't1', studyId: 's1', source: STUDY.source!, inputs: { length: 20 }, title: 'MA', updatedAt: 1 }],
  activeId: 't1',
  drawer: { open: true, tab: 'run', height: 380 },
};

function fakeHost(): PinePanelHost {
  const calls: string[] = [];
  const host: PinePanelHost = {
    slug: 'main',
    snapshot: vi.fn(async () => ({
      slug: 'main',
      studies: [STUDY],
      reports: [REPORT],
      panel: PANEL,
      document: {} as never,
    })),
    prepare: vi.fn(async () => ({ inputs: [{ key: 'length', title: '周期', type: 'int', defval: 20 }], meta: { title: 'MA' } })),
    applyStudy: vi.fn(async () => { calls.push('apply'); }),
    setStudyInputs: vi.fn(async () => {}),
    flushStudies: vi.fn(async () => {}),
    stageRun: vi.fn(async () => {
      calls.push('stage');
      return {
        name: 'run-2',
        resultPath: '/tmp/result.json',
        mode: 'strategy' as const,
        metrics: { finalEquity: 105_000, totalReturnPct: 5, maxDrawdownPct: 2, sharpe: 1, trades: 1 },
        scriptHash: 'hash',
        studyId: 's1',
        warnings: [],
      };
    }),
    commitRun: vi.fn(async () => { calls.push('commit'); }),
    listReports: vi.fn(async () => [REPORT]),
    readRun: vi.fn(async () => DETAIL),
    savePanel: vi.fn(async () => {}),
  };
  return Object.assign(host, { calls });
}

beforeEach(() => { document.body.replaceChildren(); });

describe('mountPinePanel', () => {
  it('渲染标签、编辑器和状态行；运行按 stage → apply → commit 推进', async () => {
    const host = fakeHost() as PinePanelHost & { calls: string[] };
    const ctx = { host: document.createElement('div') };
    const body = document.createElement('div');
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: ctx as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-tabs"]')).not.toBeNull());
    expect(body.querySelectorAll('.dsh-invest-pine-tab')).toHaveLength(1);
    expect(body.querySelector('[data-testid="pine-editor"]')).not.toBeNull();
    expect(body.textContent).toContain('行');
    await vi.waitFor(() => expect(host.prepare).toHaveBeenCalled());

    const run = body.querySelector<HTMLButtonElement>('[data-testid="pine-run"]');
    expect(run).not.toBeNull();
    run!.click();
    await vi.waitFor(() => expect(host.calls).toEqual(['stage', 'apply', 'commit']));
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-history-row"]')).not.toBeNull());
    mounted.destroy();
  });

  it('打开历史结果并返回', async () => {
    const host = fakeHost();
    const body = document.createElement('div');
    const ctx = { host: document.createElement('div') };
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: ctx as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-history-row"]')).not.toBeNull());
    body.querySelector<HTMLButtonElement>('[data-testid="pine-history-row"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-result"]')).not.toBeNull());
    expect(body.textContent).toContain('概览');
    body.querySelector<HTMLButtonElement>('[data-pp="back"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-result"]')).toBeNull());
    mounted.destroy();
  });
});
