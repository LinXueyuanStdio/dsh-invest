/**
 * 限售解禁日历：按日期分组、窗口切换、截断提示与点行切标的。
 *
 * @module dsh-invest-market/tests/client/modules/lockup
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { LockupBoard } from '../../../src/client/components/modules/lockup.tsx';
import { DICT_EN, interpolate } from '../../../src/client/i18n.ts';
import type { LockupPayload } from '../../../src/shared/lockup-scene.ts';
import type { OpenInstrumentTarget } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const VALUE: LockupPayload = {
  from: '2026-12-25',
  to: '2027-03-25',
  count: 3,
  rows: [
    { ticker: '688653', name: '康希通信', date: '2026-12-25', type: '首发原股东限售股份', shares: 108_068_400, ableShares: 108_068_400, marketCap: 1_261_158_263, ratioPct: 25.46, holders: 4, confirmed: true },
    { ticker: '600732', name: '爱旭股份', date: '2026-12-25', type: '股权激励限售股份', shares: 1_615_725, ratioPct: 0.08, marketCap: 18_629_309, confirmed: false },
    { ticker: '301568', name: '思泰克', date: '2026-12-28', shares: 63_375_450, ratioPct: 15.92, marketCap: 683_028_792 },
  ],
};

function mountLockup(options: {
  readonly value?: LockupPayload;
  readonly days?: 30 | 90 | 180 | 365;
  readonly onDaysChange?: (days: 30 | 90 | 180 | 365) => void;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
} = {}): Mounted {
  return mount(createElement(LockupBoard, {
    value: options.value ?? VALUE,
    t: (key: string, params?: Record<string, string | number>) =>
      interpolate((DICT_EN as Record<string, string>)[key] ?? key, params),
    locale: 'en',
    closed: false,
    days: options.days ?? 90,
    onDaysChange: options.onDaysChange ?? (() => undefined),
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
  }));
}

describe('LockupBoard', () => {
  it('按解禁日分组，给出占比 / 市值 / 实际值标记与窗口汇总', () => {
    mounted = mountLockup();
    expect(mounted.queryAll('.dsh-invest-market-lockup-day')).toHaveLength(2);
    const days = mounted.queryAll('.dsh-invest-market-lockup-day');
    expect(days[0]?.textContent).toContain('12-25');
    expect(days[0]?.textContent).toContain('康希通信');
    expect(days[0]?.textContent).toContain('爱旭股份');
    expect(days[0]?.textContent).toContain('25.46%');
    expect(days[0]?.textContent).toContain('1.26B');
    expect(days[0]?.textContent).toContain('Confirmed');
    expect(days[0]?.textContent).toContain('Estimate');
    expect(days[1]?.textContent).toContain('12-28');
    expect(mounted.text()).toContain('Next 90 days · 3 batches');
  });

  it('总数大于返回行数时说明只显示了前几批', () => {
    mounted = mountLockup({ value: { ...VALUE, count: 10 } });
    expect(mounted.text()).toContain('Showing 3 of 10 batches');
  });

  it('点窗口按钮回调对应天数', async () => {
    const onDaysChange = vi.fn();
    mounted = mountLockup({ onDaysChange });
    const button = mounted.query('.dsh-invest-market-lockup-range[data-days="30"]') as HTMLElement | null;
    await flush(() => { button?.click(); });
    expect(onDaysChange).toHaveBeenCalledWith(30);
    const pressed = mounted.query('.dsh-invest-market-lockup-range[aria-pressed="true"]');
    expect(pressed?.getAttribute('data-days')).toBe('90');
  });

  it('点行切到 A 股个股模板', async () => {
    const open = vi.fn();
    mounted = mountLockup({ onOpenInstrument: open });
    const first = mounted.query('.dsh-invest-market-lockup-row') as HTMLElement | null;
    await flush(() => { first?.click(); });
    expect(open).toHaveBeenCalledWith({ venue: 'tencent', ticker: '688653', template: 'stock', name: '康希通信' });
  });

  it('长日历分页不拆散当日的汇总，换窗口回到第一页', async () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ ...VALUE.rows[0]!, name: `公司${i}` }));
    mounted = mountLockup({ value: { ...VALUE, count: rows.length, rows } });
    const next = mounted.query('.dsh-invest-market-lockup-pages button:last-child') as HTMLButtonElement;
    const day = mounted.query('.dsh-invest-market-lockup-day-meta')?.textContent;
    expect(mounted.queryAll('.dsh-invest-market-lockup-row')).toHaveLength(8);
    await flush(() => next.click());
    expect(next.disabled).toBe(true);
    expect(mounted.queryAll('.dsh-invest-market-lockup-row')).toHaveLength(2);
    expect(mounted.text()).toContain('公司9');
    expect(mounted.query('.dsh-invest-market-lockup-day-meta')?.textContent).toBe(day);
    const range = mounted.query('[data-days="30"]') as HTMLButtonElement;
    await flush(() => range.click());
    expect(mounted.text()).toContain('公司0');
    expect(next.disabled).toBe(false);
  });

  it('空表给空态', () => {
    mounted = mountLockup({ value: { from: '2026-12-25', to: '2027-03-25', count: 0, rows: [] } });
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
  });
});
