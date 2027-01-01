/**
 * 两市成交额：日频序列的标签、涨跌与柱形。
 *
 * @module dsh-invest-market/tests/client/modules/turnover
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { TurnoverBody } from '../../../src/client/components/modules/turnover.tsx';
import { DICT_EN, interpolate } from '../../../src/client/i18n.ts';
import type { TurnoverPayload } from '../../../src/client/market-data.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 英文文案：按字典 key 取并插值（与真实 Translate 同形）。 */
const translate = (key: string, params?: Record<string, string | number>): string =>
  interpolate((DICT_EN as Record<string, string>)[key] ?? key, params);

/** 挂一条成交额。 */
function turnover(payload: TurnoverPayload) {
  return createElement(TurnoverBody, {
    value: payload,
    t: translate,
    locale: 'en',
    closed: false,
  });
}

function mountTurnover(payload: TurnoverPayload): Mounted {
  return mount(turnover(payload));
}

async function press(key: string) {
  const slider = mounted!.query('[role=slider]')!;
  await flush(() => { slider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
}

describe('TurnoverBody', () => {
  it('最左柱能用区间外的前一日和前五日，均额排除选中日', async () => {
    const points = [1, 2, 3, 4, 5, 4, 6, 7, 8, 9].map((n, i) => ({
      date: '2026-11-' + (10 + i), amount: n * 1e9,
    }));
    mounted = mountTurnover({ points });
    expect(mounted.queryAll('.dsh-invest-market-turnover-bar')).toHaveLength(points.length);
    const fiveDays = mounted.query('button[aria-pressed]') as HTMLButtonElement;
    expect(fiveDays.textContent).toBe('5D');
    await flush(() => fiveDays.click());
    await press('Home');
    expect(mounted.query('[role=slider]')?.getAttribute('aria-valuetext')).toContain('2026-11-15 4.00B');
    expect(mounted.query('.dsh-invest-market-turnover-change')?.textContent).toBe('-1.00B -20.00%');
    expect(mounted.queryAll('strong').map(el => el.textContent)).toEqual(['5.00B', '3.00B']);
    await press('ArrowRight');
    expect(mounted.text()).toContain('2026-11-16');
    expect(mounted.text()).toContain('+2.00B +50.00%');
    mounted.rerender(turnover({ points: [...points, { date: '2026-11-20', amount: 2e9 }] }));
    expect(mounted.text()).toContain('2026-11-16');
    await press('Escape');
    expect(mounted.text()).toContain('2026-11-20');
  });

  it('前日为零时只展示增量，历史不足五日不补均值', async () => {
    mounted = mountTurnover({ points: [{ date: '2026-11-17', amount: 0 }, { date: '2026-11-18', amount: 1e9 }] });
    expect(mounted.query('.dsh-invest-market-turnover-change')?.textContent).toBe('+1.00B');
    expect(mounted.queryAll('strong').map(el => el.textContent)).toEqual(['0', '—']);
    await press('Home');
    expect(mounted.query('.dsh-invest-market-turnover-change')).toBeNull();
    expect(mounted.queryAll('strong').map(el => el.textContent)).toEqual(['—', '—']);
    await press('End');
    expect(mounted.text()).toContain('2026-11-18');
  });

  it('按最新交易日 / 上一交易日标注，并给出较上一日的涨跌', () => {
    mounted = mountTurnover({
      points: [
        { date: '2026-11-17', amount: 1_000_000_000_000 },
        { date: '2026-11-18', amount: 1_200_000_000_000 },
      ],
    });
    const text = mounted.text();
    expect(text).toContain(DICT_EN['turnover.latestDay'].replace('{date}', '2026-11-18'));
    expect(text).toContain(DICT_EN['turnover.previousDay']);
    expect(text).toContain(DICT_EN['turnover.caveat']);
    expect(text).toContain('+20.00%');
    expect(text).not.toContain('same minute');
  });

  it('柱形按最大日归一，最新一根有标记', () => {
    mounted = mountTurnover({
      points: [
        { date: '2026-11-17', amount: 500_000_000_000 },
        { date: '2026-11-18', amount: 1_000_000_000_000 },
      ],
    });
    const bars = mounted.queryAll('.dsh-invest-market-turnover-bar') as HTMLElement[];
    expect(bars).toHaveLength(2);
    expect(bars[0]?.style.height).toBe('50%');
    expect(bars[1]?.style.height).toBe('100%');
    expect(bars[1]?.classList.contains('is-latest')).toBe(true);
    expect(bars[0]?.classList.contains('is-latest')).toBe(false);
  });

  it('空序列画空态，不画 0.00', () => {
    mounted = mountTurnover({ points: [] });
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
    expect(mounted.query('.dsh-invest-market-turnover-amount')).toBeNull();
  });

  it('旧 provider 的载荷（没有 points）按空态画，不让整页崩', () => {
    mounted = mountTurnover({ series: [{ date: '2026-11-18', amount: 1 }] } as unknown as TurnoverPayload);
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
  });

  it('只有一个交易日时不给涨跌幅，上一交易日用占位符', () => {
    mounted = mountTurnover({ points: [{ date: '2026-11-18', amount: 1_200_000_000_000 }] });
    const text = mounted.text();
    expect(text).toContain('—');
    expect(text).not.toContain('%');
  });
});
