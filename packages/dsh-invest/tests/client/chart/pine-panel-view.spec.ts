/**
 * Pine 面板视图:标签、运行顺序、历史与结果视图。
 */
import { EditorView } from '@codemirror/view';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountPinePanel } from '../../../src/client/chart/pine-panel/view.ts';
import { PINE_PANEL_SYNC_EVENT } from '../../../src/client/chart/pine-panel/events.ts';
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
  drawer: { open: true, tab: 'run' as const, height: 380 },
};

function fakeHost(overrides: Partial<PinePanelHost> = {}, snapshotReports: Report[] = [REPORT]): PinePanelHost {
  const calls: string[] = [];
  const host: PinePanelHost = {
    slug: 'main',
    snapshot: vi.fn(async () => ({
      slug: 'main',
      studies: [STUDY],
      reports: snapshotReports,
      panel: PANEL,
      document: {} as never,
    })),
    prepare: vi.fn(async (source: string) => ({ kind: source.includes('strategy(') ? 'strategy' as const : 'indicator' as const, inputs: [{ key: 'length', title: '周期', type: 'int', defval: 20 }], meta: { title: 'MA' } })),
    runIndicator: vi.fn(async () => ({
      id: 'ind-1',
      at: 1_700_000_000_000,
      studyId: '',
      title: '',
      inputs: { length: 20 },
      plots: [{ title: 'MA', color: '#2962ff', values: [1, 2] }],
      markers: 0,
      bars: 2,
      timeframe: '60',
      warnings: [],
      ms: 12,
    })),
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
        reportAppended: false,
      };
    }),
    commitRun: vi.fn(async () => { calls.push('commit'); }),
    readRun: vi.fn(async () => DETAIL),
    savePanel: vi.fn(async () => {}),
  };
  return Object.assign(host, { calls }, overrides);
}

beforeEach(() => { document.body.replaceChildren(); });

describe('mountPinePanel', () => {
  async function mountEditor(host: PinePanelHost) {
    const body = document.createElement('div');
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: { host: document.createElement('div') } as never, body, host, locale: 'zh' });
    const get = (selector: string) => body.querySelector<HTMLInputElement>(selector)!;
    await vi.waitFor(() => expect(get('[data-pp="run"]')?.disabled).toBe(false));
    get('[data-pp="toggle-drawer"]').click();
    return { ...mounted, body, get };
  }

  it('永续合约默认 K 线模拟，逐笔模式无需逐项点击即可提交参数', async () => {
    const host = fakeHost();
    const snapshot = await host.snapshot();
    vi.mocked(host.snapshot).mockResolvedValue({
      ...snapshot, document: { ...snapshot.document, instrument: { venue: 'binance', ticker: 'BTC/USDT:USDT', market: 'linear-usdt' } },
    });
    const { get, body, destroy } = await mountEditor(host);
    expect(body.textContent).toContain('K 线模拟');
    get('[data-pp="run"]').click();
    await vi.waitFor(() => expect(host.commitRun).toHaveBeenCalled());
    expect(host.stageRun).toHaveBeenCalledWith(expect.objectContaining({ fillMode: 'bars', inputs: { length: 20 } }));
    expect(vi.mocked(host.stageRun).mock.calls[0]![0].margin).toBeUndefined();
    get('[data-fill-mode="trades"]').click();
    for (const key of ['leverage', 'makerBps', 'takerBps', 'cap', 'maintenanceBps', 'maxLeverage']) {
      expect(get('[data-margin="' + key + '"]').valueAsNumber).toBeGreaterThan(0);
    }
    const leverage = get('[data-margin="leverage"]');
    leverage.value = '';
    leverage.dispatchEvent(new Event('input'));
    leverage.dispatchEvent(new Event('change'));
    expect(leverage.value).toBe('2');
    get('[data-pp="run"]').click();
    await vi.waitFor(() => expect(host.commitRun).toHaveBeenCalledTimes(2));
    expect(host.stageRun).toHaveBeenLastCalledWith(expect.objectContaining({
      fillMode: 'trades', margin: expect.objectContaining({ leverage: expect.any(Number) }),
      from: expect.any(Number), to: expect.any(Number),
    }));
    destroy();
  });

  it('编辑源码后同名参数跟随新默认值，用户改过的值继续保留', async () => {
    const host = fakeHost();
    vi.mocked(host.prepare).mockImplementation(async source => ({
      kind: 'strategy', meta: {}, inputs: [
        { key: 'length', title: '周期', type: 'int', defval: source.includes('new defaults') ? 30 : 20 },
        { key: 'qty', title: '数量', type: 'int', defval: source.includes('new defaults') ? 2 : 1 },
      ],
    }));
    const { get, destroy } = await mountEditor(host);
    const qty = get('[data-pp-input="qty"]');
    qty.value = '3';
    qty.dispatchEvent(new Event('change'));
    EditorView.findFromDOM(get('.cm-content'))!.dispatch({ changes: { from: 0, insert: '// new defaults\n' } });
    await vi.waitFor(() => expect(get('[data-pp-input="length"]').value).toBe('30'));
    expect(get('[data-pp-input="qty"]').value).toBe('3');
    destroy();
  });

  it('数值下拉默认选中实际参数，切换后按数字提交，数字文本仍按字符串提交', async () => {
    const host = fakeHost();
    vi.mocked(host.prepare).mockResolvedValue({ kind: 'strategy', meta: {}, inputs: [
      { key: 'length', title: '周期', type: 'int', defval: 10, options: ['10', '20', '40'] },
      { key: 'qty', title: '数量', type: 'float', defval: 0.2, options: ['0.1', '0.2'] },
      { key: 'tf', title: '时间框架', type: 'string', defval: '60', options: ['15', '60'] },
    ] });
    const { get, destroy } = await mountEditor(host);
    for (const [key, before, after] of [['length', '20', '40'], ['qty', '0.2', '0.1'], ['tf', '60', '15']] as const) {
      const selector = `[data-pp-input="${key}"]`;
      const field = get(selector);
      expect(field.value).toBe(before);
      field.value = after;
      field.dispatchEvent(new Event('change'));
      expect(get(selector).value).toBe(after);
    }
    get('[data-pp="run"]').click();
    await vi.waitFor(() => expect(host.stageRun).toHaveBeenCalledWith(expect.objectContaining({
      inputs: { length: 40, qty: 0.1, tf: '15' },
    })));
    destroy();
  });

  it('参数切换与运行快照相互独立，布尔值重绘后保持选中', async () => {
    const host = fakeHost();
    vi.mocked(host.prepare).mockResolvedValue({ kind: 'strategy', meta: {}, inputs: [
      { key: 'flag', title: '启用', type: 'bool', defval: false },
      { key: 'length', title: '长度', type: 'int', defval: 10, min: 1 },
    ] });
    const staged = await fakeHost().stageRun({ source: '', study: '', inputs: {} });
    let release!: (value: typeof staged) => void;
    vi.mocked(host.stageRun).mockReturnValue(new Promise(resolve => { release = resolve; }));
    const { get, destroy } = await mountEditor(host);
    get('[data-pp-input="flag"]').click();
    expect(get('[data-pp-input="flag"]').checked).toBe(true);
    get('[data-pp="run"]').click();
    const length = get('[data-pp-input="length"]');
    length.value = '42';
    length.dispatchEvent(new Event('change'));
    release(staged);
    await vi.waitFor(() => expect(host.applyStudy).toHaveBeenCalledWith(expect.objectContaining({ inputs: { flag: true, length: 20 } })));
    expect(get('[data-pp-input="length"]').value).toBe('42');
    destroy();
  });

  it('切图快照不会覆盖刚新建的标签，立即卸载也保存', async () => {
    const host = fakeHost();
    const { get, body, destroy, onChart } = await mountEditor(host);
    get('[data-pp="new"]').click();
    onChart();
    await vi.waitFor(() => expect(host.prepare).toHaveBeenCalledTimes(2));
    expect(body.querySelectorAll('.dsh-invest-pine-tab')).toHaveLength(2);
    destroy();
    expect(vi.mocked(host.savePanel).mock.calls.at(-1)?.[0].tabs).toHaveLength(2);
  });

  it('历史明细晚到不会覆盖用户后点开的结果', async () => {
    const host = fakeHost({}, [REPORT, { ...REPORT, name: 'run-2', id: 'r_run-2', createdAt: 1 }]);
    let release!: (value: PineRunDetail) => void;
    vi.mocked(host.readRun).mockReturnValueOnce(new Promise(resolve => { release = resolve; }))
      .mockResolvedValueOnce({ ...DETAIL, name: 'run-2', inputs: { length: 42 } });
    const { get, body, destroy } = await mountEditor(host);
    get('[data-name="run-1"]').click();
    get('[data-pp="back"]').click();
    get('[data-name="run-2"]').click();
    get('[data-tab="settings"]').click();
    await vi.waitFor(() => expect(body.textContent).toContain('42'));
    release(DETAIL);
    await Promise.resolve();
    expect(get('.dsh-invest-pine-result').textContent).toContain('42');
    destroy();
  });

  it('每个脚本独立保留光标和撤销记录，新建默认标签不提示丢失修改', async () => {
    const host = fakeHost();
    const { get, body, destroy } = await mountEditor(host);
    const editor = EditorView.findFromDOM(get('.cm-content'))!;
    editor.dispatch({ changes: { from: 0, insert: '// note\n' }, selection: { anchor: 4 } });
    get('[data-pp="new"]').click();
    await vi.waitFor(() => expect(get('[data-pp="run"]').disabled).toBe(false));
    expect(editor.state.doc.toString()).toContain('双均线示例');
    editor.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    expect(editor.state.doc.toString()).toContain('双均线示例');
    get('.dsh-invest-pine-tab.is-active .close').click();
    expect(body.querySelector('[data-testid="pine-close-confirm"]')).toBeNull();
    expect(editor.state.selection.main.head).toBe(4);
    expect(editor.state.doc.toString()).toBe('// note\n' + STUDY.source);
    editor.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    expect(editor.state.doc.toString()).toBe(STUDY.source);
    destroy();
  });

  it('日期冲突与恢复时顶部和底部运行按钮同步', async () => {
    const { get, destroy } = await mountEditor(fakeHost());
    for (const [index, date] of [[1, '2026-01-02'], [2, '2026-01-01']] as const) {
      const input = get('.dsh-invest-pine-range-dates input:nth-child(' + index + ')');
      input.value = date + 'T00:00';
      input.dispatchEvent(new Event('change'));
    }
    expect(get('[data-testid="pine-run-top"]').disabled).toBe(true);
    expect(get('[data-testid="pine-run"]').disabled).toBe(true);
    get('.dsh-invest-pine-range-presets button:last-child').click();
    expect(get('[data-testid="pine-run-top"]').disabled).toBe(false);
    destroy();
  });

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

    const run = body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]');
    expect(run).not.toBeNull();
    run!.click();
    await vi.waitFor(() => expect(host.calls).toEqual(['stage', 'apply', 'commit']));
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-history-row"]')).not.toBeNull());
    mounted.destroy();
  });

  it('外部动作写入新 study 后，已打开面板追加标签并显示源码', async () => {
    const host = fakeHost();
    const nextStudy: Study = {
      id: 's2',
      language: 'pine',
      visible: true,
      title: 'Donchian',
      source: '//@version=6\nstrategy("Donchian")\nplot(close)',
      inputs: {},
    };
    const body = document.createElement('div');
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: { host: document.createElement('div') } as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelectorAll('.dsh-invest-pine-tab')).toHaveLength(1));
    (host.snapshot as ReturnType<typeof vi.fn>).mockResolvedValue({
      slug: 'main',
      studies: [STUDY, nextStudy],
      reports: [REPORT],
      panel: PANEL,
      document: {} as never,
    });
    window.dispatchEvent(new CustomEvent(PINE_PANEL_SYNC_EVENT, { detail: { slug: 'main' } }));
    await vi.waitFor(() => expect(body.querySelectorAll('.dsh-invest-pine-tab')).toHaveLength(2));
    expect(body.textContent).toContain('Donchian');
    await vi.waitFor(() => expect(host.prepare).toHaveBeenCalledWith(nextStudy.source));
    mounted.destroy();
  });

  it('打开历史结果并返回', async () => {
    const host = fakeHost();
    const body = document.createElement('div');
    const ctx = { host: document.createElement('div') };
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: ctx as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelector('[data-pp="toggle-drawer"]')).not.toBeNull());
    body.querySelector<HTMLButtonElement>('[data-pp="toggle-drawer"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-history-row"]')).not.toBeNull());
    body.querySelector<HTMLButtonElement>('[data-testid="pine-history-row"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-result"]')).not.toBeNull());
    expect(body.textContent).toContain('概览');
    body.querySelector<HTMLButtonElement>('[data-pp="back"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-result"]')).toBeNull());
    mounted.destroy();
  });
});


describe('指标脚本', () => {
  it('运行指标后写入运行记录,结果视图只给概览与设置', async () => {
    const indicator: Study = {
      id: 'ind-study', language: 'pine', visible: true, title: 'MA', source: '//@version=6\nindicator("MA")\nplot(close)', inputs: {},
    };
    const host = fakeHost({
      snapshot: vi.fn(async () => ({
        slug: 'main',
        studies: [indicator],
        reports: [],
        panel: { tabs: [{ id: 'ti', studyId: 'ind-study', source: indicator.source!, inputs: {}, title: 'MA', updatedAt: 1 }], activeId: 'ti', drawer: { open: true, tab: 'run' as const, height: 380 } },
        document: {} as never,
      })),
    });
    const body = document.createElement('div');
    const ctx = { host: document.createElement('div') };
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: ctx as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]')?.disabled).toBe(false));
    body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-history-row"]')).not.toBeNull());
    expect(body.textContent).toContain('1 条线');
    body.querySelector<HTMLButtonElement>('[data-testid="pine-history-row"]')!.click();
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-result"]')).not.toBeNull());
    expect(body.textContent).toContain('概览');
    expect(body.textContent).toContain('设置');
    expect(body.textContent).not.toContain('成交');
    mounted.destroy();
  });
});

describe('历史过滤', () => {
  it('没有 studyId 的旧报告不进入面板历史', async () => {
    const legacy: Report = { ...REPORT, name: 'legacy', studyId: undefined };
    const host = fakeHost({
      snapshot: vi.fn(async () => ({
        slug: 'main',
        studies: [STUDY],
        reports: [legacy],
        panel: PANEL,
        document: {} as never,
      })),
    });
    const body = document.createElement('div');
    const ctx = { host: document.createElement('div') };
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: ctx as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-tabs"]')).not.toBeNull());
    body.querySelector<HTMLButtonElement>('[data-pp="toggle-drawer"]')!.click();
    await vi.waitFor(() => expect(body.textContent).toContain('还没有回测结果'));
    expect(body.querySelector('[data-testid="pine-history-row"]')).toBeNull();
    mounted.destroy();
  });
});

describe('mountPinePanel 失败边界', () => {
  async function mountWith(host: PinePanelHost): Promise<{ body: HTMLElement; destroy: () => void }> {
    const body = document.createElement('div');
    const ctx = { host: document.createElement('div') };
    document.body.append(body);
    const mounted = mountPinePanel({ ctx: ctx as never, body, host, locale: 'zh' });
    await vi.waitFor(() => expect(body.querySelector('[data-testid="pine-tabs"]')).not.toBeNull());
    await vi.waitFor(() => expect(body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]')?.disabled).toBe(false));
    return { body, destroy: () => mounted.destroy() };
  }

  it('暂存失败:不应用、不记录', async () => {
    const base = fakeHost();
    const apply = vi.fn(async () => {});
    const commit = vi.fn(async () => {});
    const host = fakeHost({
      stageRun: vi.fn(async () => { throw new Error('stage failed'); }),
      applyStudy: apply,
      commitRun: commit,
    });
    void base;
    const { body, destroy } = await mountWith(host);
    body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]')!.click();
    await vi.waitFor(() => expect(body.textContent).toContain('stage failed'));
    expect(apply).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    destroy();
  });

  it('应用失败:结果停在暂存,不记录', async () => {
    const commit = vi.fn(async () => {});
    const host = fakeHost({
      applyStudy: vi.fn(async () => { throw new Error('apply failed'); }),
      commitRun: commit,
    });
    const { body, destroy } = await mountWith(host);
    body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]')!.click();
    await vi.waitFor(() => expect(body.textContent).toContain('apply failed'));
    expect(commit).not.toHaveBeenCalled();
    destroy();
  });

  it('记录失败:图表已应用,历史缺一条,错误可见', async () => {
    const host = fakeHost({
      commitRun: vi.fn(async () => { throw new Error('commit failed'); }),
    }, []);
    const { body, destroy } = await mountWith(host);
    body.querySelector<HTMLButtonElement>('[data-testid="pine-run-top"]')!.click();
    await vi.waitFor(() => expect(body.textContent).toContain('commit failed'));
    expect(body.querySelector('[data-testid="pine-history-row"]')).toBeNull();
    destroy();
  });
});
