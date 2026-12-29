import { describe, expect, it } from 'vitest';
import { DynamicsTab } from '../../src/client/components/dynamics-tab.tsx';
import { createLocaleHub, DICT_EN, DICT_ZH, NAMESPACE } from '../../src/client/i18n.ts';
import { PositionCardFrame, registerExecutorUi } from 'dsh-invest-executor-ui';
import { flush, makeLocaleFace, mount, sessionView, singleCurrencyView } from './helpers.tsx';

const STATS = {
  a1: { equity: 11100, pnl: 130.5, dayPnl: 8, positionsValue: 7000, startingEquity: 11000 },
  a2: { equity: 42500, pnl: -80, dayPnl: -5, positionsValue: 37900 },
};

describe('交易动态页签', () => {
  it('状态条 / KPI / 权益构成 / 持仓一次画全', () => {
    const view = singleCurrencyView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} stats={{ a1: STATS.a1 }} hub={hub} />);
    expect(tree.query('[data-executor-dynamics]')?.getAttribute('data-status')).toBe('running');
    for (const text of ['交易动态', '运行中', '组合权益', '未实现盈亏', '持仓市值', '待处理', '仓位分布', '持仓']) {
      expect(tree.text()).toContain(text);
    }
    expect(tree.text()).toContain('11,100.00 USDT');
    expect(tree.text()).toContain('+130.50 USDT');
    expect(tree.queryAll('[data-kpi]')).toHaveLength(4);
    // 盈亏 KPI 与持仓行都按涨跌方向取色（配色方向由页面上的宿主变量决定）。
    expect(tree.queryAll('[data-kpi]')[1]?.getAttribute('data-tone')).toBe('up');
    expect(tree.query('[data-position] .dsh-invest-executor-context-pos-pnl')?.getAttribute('data-tone')).toBe('up');
    expect(tree.queryAll('[data-position]')).toHaveLength(1);
    expect(tree.queryAll('[data-segment]')).toHaveLength(1);
    expect(tree.query('[data-allocation] svg')).not.toBeNull();
    expect(tree.query('[data-pnl-drivers]')?.textContent).toContain('+40.00');
    tree.unmount();
  });

  it('embedded 模式只画动态卡片，不重复页头/KPI', () => {
    const view = singleCurrencyView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} stats={{ a1: STATS.a1 }} hub={hub} embedded />);
    expect(tree.query('[data-executor-dynamics]')?.getAttribute('data-embedded')).toBe('true');
    expect(tree.query('[data-embedded-status]')?.textContent).toMatch(/\d{2}:\d{2}/);
    expect(tree.query('[data-trade-fills]')?.textContent).toContain('BTCUSDT');
    expect(tree.queryAll('[data-kpi]')).toHaveLength(0);
    expect(tree.queryAll('[data-position]')).toHaveLength(1);
    tree.unmount();
  });

  it('交易详情不展开明细也能看到杠杆、仓位占用和账户可开保证金', () => {
    const base = singleCurrencyView();
    const view = {
      ...base,
      accounts: [{ ...base.accounts[0]!, leverage: 5, availableCash: '128.25' }],
      positions: [{ ...base.positions[0]!, leverage: 20, margin: '340' }],
    };
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={createLocaleHub('zh')} embedded />);
    const text = tree.query('[data-position]')?.textContent;
    expect(text).toContain('20×');
    expect(text).toContain('持仓保证金 340 USDT');
    expect(text).toContain('可开保证金 128.25 USDT');
    tree.unmount();
  });

  it('持仓明细按需展开，只读展示 provider 注册的卡片', async () => {
    const hub = createLocaleHub('zh');
    const dispose = registerExecutorUi({
      pluginId: 'binance',
      kind: 'perp',
      PositionCard: ({ position }) => <div data-provider-position>{position.instrument.ticker}</div>,
    });
    try {
      const tree = mount(<DynamicsTab view={singleCurrencyView()} selectedAccountIds={[]} stats={{ a1: STATS.a1 }} hub={hub} />);
      expect(tree.query('[data-provider-position]')).toBeNull();
      await flush(() => tree.query('[data-position-details]')!.click());
      expect(tree.query('[data-provider-position]')?.textContent).toBe('BTCUSDT');
      await flush(() => tree.query('[data-position-details]')!.click());
      expect(tree.query('[data-provider-position]')).toBeNull();
      tree.unmount();
    } finally {
      dispose();
    }
  });

  it('provider 持仓卡把点击交给宿主打开标的详情', async () => {
    const hub = createLocaleHub('zh');
    const opened: unknown[] = [];
    const view = singleCurrencyView();
    const dispose = registerExecutorUi({
      pluginId: 'binance',
      kind: 'perp',
      PositionCard: ({ position, onOpenInstrument }) => (
        <button type="button" data-provider-position onClick={() => { onOpenInstrument?.(position); }}>
          {position.instrument.ticker}
        </button>
      ),
    });
    try {
      const tree = mount(
        <DynamicsTab
          view={view}
          selectedAccountIds={[]}
          stats={{ a1: STATS.a1 }}
          hub={hub}
          onOpenInstrument={(position) => { opened.push(position); }}
        />,
      );
      await flush(() => tree.query('[data-open-instrument]')!.click());
      await flush(() => tree.query('[data-position-details]')!.click());
      await flush(() => tree.query('[data-provider-position]')!.click());
      expect(opened).toEqual([view.positions[0], view.positions[0]]);
      tree.unmount();
    } finally {
      dispose();
    }
  });

  it('通用持仓行也画名称和代码（没有 provider 卡时）', () => {
    const hub = createLocaleHub('zh');
    const base = singleCurrencyView();
    const view = {
      ...base,
      positions: base.positions.map((position) => ({
        ...position,
        instrument: { ...position.instrument, name: '比特币永续' },
      })),
    };
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} stats={{ a1: STATS.a1 }} hub={hub} />);
    expect(tree.text()).toContain('比特币永续');
    expect(tree.text()).toContain('BTCUSDT');
    tree.unmount();
  });

  it('多币种账户各看自己的分布，持仓和挂单继续跟随页面筛选', async () => {
    const view = sessionView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.query('[data-allocation]')?.textContent).toContain('6,840.00 USDT');
    await flush(() => tree.queryAll('[data-composition-mixed] button').find((button) => button.textContent === 'HKD')!.click());
    expect(tree.query('[data-allocation]')?.textContent).toContain('37,900.00 HKD');
    expect(tree.query('[data-trade-orders]')?.textContent).toContain('0700.HK');
    expect(tree.queryAll('[data-position]')).toHaveLength(2);
    await flush(() => tree.query('[data-segment]')!.click());
    expect(tree.queryAll('[data-position]')).toHaveLength(1);
    expect(tree.query('[data-position]')?.textContent).toContain('0700.HK');
    await flush(() => tree.query('[data-allocation-mode="equity"]')!.click());
    expect(tree.query('[data-allocation]')?.textContent).toContain('42,500.00 HKD');
    expect(tree.queryAll('[data-position]')).toHaveLength(2);
    tree.rerender(<DynamicsTab view={view} selectedAccountIds={['a1']} hub={hub} embedded />);
    expect(tree.query('[data-trade-orders]')).toBeNull();
    expect(tree.query('[data-trade-attention]')?.textContent).toContain('BUY 100 0700.HK');
    expect(tree.query('[data-trade-attention]')?.textContent).not.toContain('对账漂移');
    tree.unmount();
  });

  it('空态有可断言文本', () => {
    const hub = createLocaleHub('zh');
    const base = singleCurrencyView();
    const view = { ...base, activity: [], inbox: [], orders: [], fills: [], positions: [], approvals: [], reconcile: [] };
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.text()).toContain('暂无持仓');
    tree.unmount();
  });

  it('交易详情中已展开的股票持仓卡随宿主语言切换', async () => {
    const { face, setLocale } = makeLocaleFace();
    face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
    const hub = createLocaleHub();
    hub.attach(face);
    const dispose = registerExecutorUi({
      pluginId: 'longbridge',
      kind: 'stock',
      PositionCard: (props) => (
        <PositionCardFrame {...props} provider="longbridge" quantityUnit="shares"
          venue={{ mark: 'L', accent: '#e08a3c', name: 'Longbridge' }} />
      ),
    });
    const tree = mount(<DynamicsTab view={sessionView()} selectedAccountIds={['a2']} hub={hub} embedded />);
    try {
      await flush(() => tree.query('[data-position-details]')!.click());
      const cardText = () => tree.query('[data-pos-row]')?.textContent;
      for (const label of ['持有', '未实现盈亏', '持仓数量', '股']) expect(cardText()).toContain(label);
      await flush(() => setLocale('en'));
      for (const label of ['Held', 'Unrealized PnL', 'Position size', 'shares']) expect(cardText()).toContain(label);
      await flush(() => setLocale('zh'));
      expect(cardText()).toContain('持仓数量');
      expect(cardText()).not.toContain('shares');
    } finally {
      tree.unmount();
      dispose();
    }
  });

  it('语言面切换后标题与文案跟着变', async () => {
    const { face, setLocale } = makeLocaleFace();
    face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
    const hub = createLocaleHub('en');
    hub.attach(face);
    const view = singleCurrencyView();
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.text()).toContain('交易动态');
    await flush(() => { setLocale('en'); });
    expect(tree.text()).toContain('Trade dynamics');
    expect(tree.text()).not.toContain('交易动态');
    tree.unmount();
  });
});
