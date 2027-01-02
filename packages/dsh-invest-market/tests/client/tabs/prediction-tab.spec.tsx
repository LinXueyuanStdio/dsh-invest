import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { PredictionTab } from '../../../src/client/tabs/prediction-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { MODULE_PREFS_KEY, syncFromStorage } from '../../../src/client/module-prefs.ts';
import { framesData } from '../helpers/data.ts';
import { flush, mount, settle, type Mounted } from '../helpers/kit.ts';

let view: Mounted;
afterEach(() => {
  view.unmount();
  vi.unstubAllGlobals();
  syncFromStorage();
});

const poly = 'market:prediction-polymarket';
const kalshi = 'market:prediction-kalshi';
const tokens = 'market:prediction-fortytwo';
const outcome = { ticker: '42', label: 'Yes', price: 0.25 };
const market = { id: '42', question: 'First?', volume: 1500, outcomes: [
  { ...outcome, delta: -0.025 }, { ticker: '42.1', label: 'No', price: 0.75 },
] };

async function render(fake: ReturnType<typeof framesData>, navigate?: () => void) {
  const open = vi.fn();
  view = mount(createElement(PredictionTab, {
    data: fake.api, localeSource: createLocaleSource(), activeId: 'prediction',
    active: true, nonce: 0, ...(navigate && { onPrediction: navigate }), categories: [], selectTab: vi.fn(), onOpenInstrument: open, now: () => 1000,
  }));
  await settle();
  return open;
}

it('过滤过期市场，按成交、分歧和截止时间排序，切换不发请求', async () => {
  const fake = framesData({ [poly]: { rows: [
    { ...market, id: 'a', question: 'Expired?', endsAt: 999, volume: 9999 },
    { ...market, id: 'b', question: 'Close?', endsAt: 2000, volume: 100 },
    { ...market, id: 'c', question: 'Split?', volume: 1, outcomes: [{ ...outcome, price: 0.49 }] },
    market,
  ] } });
  const open = await render(fake);
  expect(view.text()).not.toContain('Expired?');
  expect(view.query('h4')?.textContent).toBe('First?');
  expect(view.text()).toContain('24h -2.50 pp');
  expect(view.text()).toContain('24h vol. $1.50K');
  await flush(() => (view.queryAll('article .dsh-invest-market-outcome')[1] as HTMLElement).click());
  expect(open).toHaveBeenCalledWith({
    predictionRows: [
      { ticker: '42', description: 'First? · Yes', price: 0.25 },
      { ticker: '42.1', description: 'First? · No', price: 0.75 },
    ],
    venue: 'polymarket', ticker: '42.1', price: 0.75, name: 'First? · No', assetClass: 'prediction', market: 'prediction',
  });
  const buttons = view.queryAll('.dsh-invest-market-segment') as HTMLElement[];
  await flush(() => buttons[1]!.click());
  expect(view.query('h4')?.textContent).toBe('Split?');
  await flush(() => buttons[2]!.click());
  expect(view.queryAll('h4').map((node) => node.textContent)).toEqual(['Close?']);
  expect(fake.callsOf(poly)).toBe(1);
});

it('42.space 只显示代币价格，展开后可打开第四个结果。单源故障不影响其它区块', async () => {
  const open = await render(framesData({
    [tokens]: { rows: [{ ...market, outcomes: [1, 2, 3, 4].map((i) => ({
      ticker: 'token.' + i, label: 'Candidate ' + i, price: i / 2,
    })) }] },
  }, { errors: { [poly]: { code: 'upstream-error' }, [kalshi]: { code: 'not-covered' } } }));
  expect(view.query('[role="alert"]')).toBeTruthy();
  expect(view.query('[data-section="prediction-kalshi"]')).toBeNull();
  expect(view.text()).not.toContain('Candidate 4');
  await flush(() => (view.query('[aria-expanded="false"]') as HTMLElement).click());
  expect(view.text()).toContain('2 USDT');
  expect(view.query('.dsh-invest-market-probability')).toBeNull();
  await flush(() => (view.queryAll('.dsh-invest-market-outcome')[3] as HTMLElement).click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ ticker: 'token.4', venue: 'fortytwo', price: 2 }));
});

it('手动隐藏和缺少覆盖的平台不显示，缺凭据的平台保留设置入口', async () => {
  const fake = framesData({}, { errors: { [poly]: { code: 'not-covered' }, [tokens]: { code: 'unconfigured' } } });
  await render(fake);
  expect(fake.liveOf(kalshi)).toBe(1);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => key === MODULE_PREFS_KEY ? JSON.stringify({
      version: 1, pages: { prediction: [{ id: 'prediction.kalshi', enabled: false }] },
    }) : null,
  });
  await flush(() => syncFromStorage());
  expect(fake.liveOf(kalshi)).toBe(0);
  expect(view.query('[data-section="prediction-polymarket"]')).toBeNull();
  expect(view.query('[data-section="prediction-fortytwo"] .dsh-invest-market-source-setup')).not.toBeNull();
});

it('按首结果概率和剩余时间交互筛选，切换维度清除旧筛选，不重新订阅', async () => {
  const fake = framesData({ [kalshi]: { rows: [
    { ...market, endsAt: 1000 + 86_400_000 },
    { ...market, id: 'b', question: 'Other?', outcomes: [{ ...outcome, price: 1 }] },
  ] } });
  await render(fake);
  const click = async (selector: string, i: number) => {
    await flush(() => (view.queryAll('.dsh-invest-market-bins ' + selector)[i] as HTMLElement).click());
  };
  await click('.dsh-invest-market-bars-plot button', 4);
  expect(view.queryAll('h4').map(el => el.textContent)).toEqual(['Other?']);
  await click('.dsh-invest-market-depth-tools button', 1);
  expect(view.queryAll('h4')).toHaveLength(2);
  await click('.dsh-invest-market-bars-plot button', 0);
  expect(view.queryAll('h4').map(el => el.textContent)).toEqual(['First?']);
  await click('.dsh-invest-market-bars-plot button', 0);
  expect(view.queryAll('h4')).toHaveLength(2);
  expect(fake.callsOf(kalshi)).toBe(1);
});

it('插画分类只显示类别名，跨平台筛选且保留排序', async () => {
  const fake = framesData({
    [poly]: { rows: [
      { ...market, topics: ['politics', 'geopolitics'] },
      { ...market, id: 's', question: 'Game?', topics: ['sports', 'games'] },
      { ...market, id: 'end', endsAt: 999, topics: ['finance'] },
    ] },
    [kalshi]: { rows: [{ ...market, topics: ['sports'] }] },
    [tokens]: { rows: [{ ...market, topics: ['Crypto', 'TGE'] }, { ...market, id: 'new', topics: ['Unmapped'] }] },
  });
  await render(fake);
  const topic = (key: string) => view.query('button[data-topic="' + key + '"]') as HTMLButtonElement | null;
  const summary = () => view.query('.dsh-invest-market-topic-shelf [role="status"]')?.textContent;
  expect(summary()).toContain('5 active markets');
  expect(topic('all')?.textContent).toBe('All');
  expect(topic('crypto')?.querySelector('svg')).toBeTruthy();
  expect(topic('sports')?.textContent).toBe('Sports');
  expect(topic('world')?.textContent).toBe('World');
  expect(topic('other')?.textContent).toBe('Other');
  expect(topic('politics')).toBeNull();
  expect(topic('finance')).toBeNull();
  await flush(() => (view.queryAll('.dsh-invest-market-segment')[1] as HTMLElement).click());
  await flush(() => topic('sports')!.click());
  expect(view.queryAll('h4').map(el => el.textContent)).toEqual(['Game?', 'First?']);
  expect(view.queryAll('.dsh-invest-market-bins')).toHaveLength(2);
  expect(summary()).toContain('2 active markets');
  expect(topic('sports')?.getAttribute('aria-pressed')).toBe('true');
  await flush(() => topic('sports')!.click());
  expect(topic('all')?.getAttribute('aria-pressed')).toBe('true');
  expect(view.queryAll('h4')).toHaveLength(5);
  expect(view.queryAll('.dsh-invest-market-segment')[1]?.getAttribute('aria-pressed')).toBe('true');
  for (const scene of [poly, kalshi, tokens]) expect(fake.callsOf(scene)).toBe(1);
});

it('扫盘统计仅计算活跃首结果，按绝对百分点排名，平台页沿用主题，主动成交不随类别重算', async () => {
  const navigate = vi.fn();
  const flow = 'market:polymarket-flow';
  const fake = framesData({
    [flow]: { count: 3, buy: 90, sell: 30, start: 15000, end: 17000 },
    [poly]: { rows: [
      { ...market, topics: ['sports'] },
      { ...market, id: 'b', question: 'Leader?', volume: 100, outcomes: [{ ...outcome, delta: 0.2 }], topics: ['crypto'] },
      { ...market, id: 'c', endsAt: 999, volume: 5000000 },
      { ...market, id: 'd', volume: undefined, outcomes: [outcome] },
    ] },
    [tokens]: { rows: [{ ...market, volume: 9000000 }] },
  });
  await render(fake, navigate);
  const pulse = () => view.query('[data-section="prediction-pulse"]')!.textContent;
  expect(pulse()).toContain('$1.60K');
  expect(pulse()).toContain('2 markets with 24h data');
  expect(view.query('[data-section="prediction-moves"] button')?.textContent).toContain('Leader?');
  expect(view.query('.dsh-invest-market-bins')).toBeNull();
  await flush(() => (view.query('button[data-topic="sports"]') as HTMLElement).click());
  expect(pulse()).toContain('$1.50K');
  expect(view.query('[data-section="prediction-flow"]')?.textContent).toContain('75.0%');
  await flush(() => (view.query('[data-venue="polymarket"]') as HTMLElement).click());
  expect(navigate).toHaveBeenCalledWith({ venue: 'polymarket', topic: 'sports' });
  expect(fake.callsOf(poly)).toBe(1);
  expect(fake.callsOf(flow)).toBe(1);
});
