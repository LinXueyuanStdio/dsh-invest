import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { ResearchPanel, Selected, Views } from '../../../src/client/tabs/research.tsx';
import { framesData, type FakeData } from '../helpers/data.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted;
afterEach(() => mounted?.unmount());

function context(fake: FakeData) {
  return { data: fake.api, localeSource: createLocaleSource(), nonce: 0, active: true };
}

async function click(selector: string) {
  await flush(() => (mounted.query(selector) as HTMLButtonElement).click());
}

it('只按可用竞价日期订阅，切日、切市场时重置页码，退出时释放两条订阅', async () => {
  const dates = 'market:auction-dates';
  const list = 'market:auction-opportunities';
  const fake = framesData({
    [dates]: { date: '2026-10-12', rows: [{ name: '2026-10-12' }, { name: '2026-10-09' }] },
    [list]: { rows: [{ name: 'Stock', note: 'Signal', changePct: 0 }], hasNext: true },
  });
  mounted = mount(createElement(Selected, { ctx: context(fake), view: 'opportunities', params: {} }));
  await flush();
  expect(mounted.text()).toContain('Signal');
  expect(fake.liveOf(list)).toBe(1);
  await click('[data-research="opportunities"] .dsh-invest-market-research-search button:last-child');
  const page = () => mounted.query('[data-research="opportunities"] .dsh-invest-market-research-search span')?.textContent;
  expect(page()).toBe('2');
  await click('[data-segment="growth"]');
  expect(page()).toBe('1');
  await click('[data-section="auctionDates"] .dsh-invest-market-research-search button:first-child');
  expect((mounted.query('input[type=date]') as HTMLInputElement).value).toBe('2026-10-09');
  expect(fake.liveOf(dates)).toBe(1);
  expect(fake.liveOf(list)).toBe(1);
  mounted.rerender(createElement('div'));
  expect(fake.live()).toBe(0);
});

it('竞价日期为空或未配置时不发筛选请求', async () => {
  const dates = 'market:auction-dates';
  const fake = framesData({ [dates]: { rows: [] } });
  mounted = mount(createElement(Selected, { ctx: context(fake), view: 'opportunities', params: {} }));
  await flush();
  expect(fake.callsOf('market:auction-opportunities')).toBe(0);
  const missing = framesData({}, { errors: { [dates]: { code: 'unconfigured' } } });
  mounted.rerender(createElement(Selected, { key: 'missing', ctx: context(missing), view: 'opportunities', params: {} }));
  await flush();
  expect(mounted.text()).toMatch(/API key/i);
  expect(missing.callsOf('market:auction-opportunities')).toBe(0);
});

it('基金切换指标时只保留当前订阅，零值、原始小数和同类分组可见', async () => {
  const fact = { zh: '指标', en: 'Metric', value: 0, trend: true };
  const fund = '000001.OF';
  const fake = framesData({
    'market:fund-rsi': { rows: [{ name: '2026-10-12', facts: [fact] }, { name: '2026-10-13', facts: [{ ...fact, value: 1 }] }] },
    'market:fund-drawdown-comparison': { rows: [{ name: fund, facts: [{ ...fact, value: '3.134500' }] }] },
    'market:fund-diagnosis': { rows: [{ name: '1', code: fund, note: '000300.SH', facts: [fact] }] },
  });
  mounted = mount(createElement(Views, { ctx: context(fake), choices: ['rsi', 'compare', 'diagnosis'], params: { fund } }));
  await flush();
  expect(mounted.query('[data-research="rsi"] svg')).toBeTruthy();
  await click('[data-segment="90"]');
  expect(fake.callsOf('market:fund-rsi')).toBe(2);
  await click('[data-segment="compare"]');
  expect(fake.liveOf('market:fund-rsi')).toBe(0);
  expect(mounted.query('dd')?.textContent).toBe('3.134500');
  await click('[data-segment="diagnosis"]');
  expect(mounted.text()).toContain('000300.SH');
  expect(mounted.query('dd')?.textContent).toBe('0');
  expect(fake.live()).toBe(1);
});

it('shows the selected disclosure with zero and missing weights kept distinct', async () => {
  const fake = framesData({
    'market:fund-stock-dates': { rows: [{ name: '2025-03-31', code: 'Q1' }] },
    'market:fund-stocks': { rows: [{ name: 'Stock', facts: [
      { zh: '占比', en: 'Weight', value: 0, format: 'percent' },
      { zh: '市值', en: 'Value', value: null, format: 'amount' },
    ] }] },
  });
  mounted = mount(createElement(ResearchPanel, { ctx: context(fake), view: 'stockDates', params: { fund: '110011.OF' } }));
  await flush();
  expect(fake.callsOf('market:fund-stocks')).toBe(0);
  await click('.dsh-invest-market-drill');
  expect(fake.liveOf('market:fund-stocks')).toBe(1);
  expect(mounted.query('dd')?.textContent).toBe('0.00%');
  expect(mounted.query('dl > div:last-child dd')?.textContent).toBe('—');
});
