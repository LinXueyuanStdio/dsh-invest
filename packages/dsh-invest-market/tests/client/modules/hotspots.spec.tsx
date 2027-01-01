/**
 * 两组板块热点：涨跌幅与打开动作。
 *
 * @module dsh-invest-market/tests/client/modules/hotspots
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { HotspotsGrid } from '../../../src/client/components/modules/hotspots.tsx';
import { DICT_EN } from '../../../src/client/i18n.ts';
import type { HotspotsPayload } from '../../../src/client/market-data.ts';
import type { OpenInstrumentTarget } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 一份两组都有内容的热点载荷（第一组带一个 15% 的异常值）。 */
const PAYLOAD: HotspotsPayload = {
  industry: [
    { code: 'BK1295', name: '其他数字媒体', changePct: 15 },
    { code: 'BK1296', name: '视频媒体', changePct: 3.75 },
    { code: 'BK1292', name: '广告媒体', changePct: 1.5 },
  ],
  concept: [
    { code: 'BK1051', name: '昨日连板', changePct: 1.17 },
    { code: 'BK1645', name: '昨日打板', changePct: -0.6 },
  ],
  unavailable: [],
};

/** 挂两组热点。 */
function mountHotspots(options: {
  value?: HotspotsPayload;
  onOpenInstrument?: (target: OpenInstrumentTarget) => void;
} = {}): Mounted {
  return mount(createElement(HotspotsGrid, {
    value: options.value ?? PAYLOAD,
    t: (key: string) => (DICT_EN as Record<string, string>)[key] ?? key,
    retry: () => undefined,
    closed: false,
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
  }));
}

describe('HotspotsGrid', () => {
  it('行业和概念按原始顺序显示涨跌幅，负值使用跌色', () => {
    mounted = mountHotspots();
    const cards = mounted.queryAll('.dsh-invest-market-card');
    expect(cards.map((one) => one.getAttribute('data-module'))).toEqual(['industry', 'concept']);
    expect(mounted.queryAll('.dsh-invest-market-primary').map(el => el.textContent))
      .toEqual(['+15.00%', '+3.75%', '+1.50%', '+1.17%', '-0.60%']);
    expect(mounted.query('.dsh-invest-market-primary.is-down')?.textContent).toBe('-0.60%');
  });

  it('点可点的板块行打开 board 模板', async () => {
    const open = vi.fn();
    mounted = mountHotspots({ onOpenInstrument: open });
    const rows = mounted.queryAll('.dsh-invest-market-row.is-clickable') as HTMLElement[];
    expect(rows.length).toBeGreaterThan(0);
    await flush(() => { rows[0]?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      template: 'market:board',
      assetClass: 'index',
    }));
  });

  it('无对应详情目标的板块可查看同组排名、均值和领涨股', async () => {
    const open = vi.fn();
    mounted = mountHotspots({ onOpenInstrument: open, value: { ...PAYLOAD, industry: [
      { code: 'hy_bank', name: '银行', changePct: 1, leader: '某银行', leaderTicker: '600000', leaderPct: -2 },
      { code: 'hy_metal', name: '金属', changePct: 3 },
    ] } });
    await flush(() => (mounted!.query('.dsh-invest-market-row') as HTMLElement).click());
    expect(open).not.toHaveBeenCalled();
    const detail = document.querySelector('.dsh-invest-market-board-detail');
    expect(detail?.textContent).toContain('+2.00%');
    expect(detail?.querySelector('[data-tone="down"]')?.textContent).toContain('-2.00%');
    await flush(() => detail!.querySelector('button')!.click());
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ ticker: '600000', template: 'stock', name: '某银行' }));
  });

  it('一组声明不可用时只坏那一组，另外一组照常', () => {
    mounted = mountHotspots({ value: { ...PAYLOAD, unavailable: ['concept'] } });
    const concept = mounted.queryAll('.dsh-invest-market-card')
      .find((one) => one.getAttribute('data-module') === 'concept');
    const industry = mounted.queryAll('.dsh-invest-market-card')
      .find((one) => one.getAttribute('data-module') === 'industry');
    expect(concept?.textContent).toContain(DICT_EN['state.error']);
    expect(industry?.querySelectorAll('.dsh-invest-market-row').length).toBe(PAYLOAD.industry.length);
  });

  it('空组给空态', () => {
    mounted = mountHotspots({ value: { ...PAYLOAD, industry: [] } });
    const industry = mounted.queryAll('.dsh-invest-market-card')
      .find((one) => one.getAttribute('data-module') === 'industry');
    expect(industry?.textContent).toContain(DICT_EN['state.empty']);
  });
});
