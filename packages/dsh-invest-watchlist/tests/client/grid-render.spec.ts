/**
 * 单元格渲染:数字/名称/走势/分组标题,以及空走势的占位。
 */

import { describe, expect, it } from 'vitest';
import { cellOf, paletteFrom } from '../../src/client/grid-render.ts';
import type { ResolvedColumn } from '../../src/client/columns.ts';

const palette = paletteFrom(null);

function column(id: string): ResolvedColumn {
  return { contribution: { id }, width: 90, visible: true } as unknown as ResolvedColumn;
}

describe('cellOf', () => {
  it('走势列少于两点时给占位符', () => {
    const cell = cellOf(column('dsh-invest-watchlist:spark'), '', 0, false, palette, undefined);
    expect(cell.kind).toBe('text');
    expect((cell as { displayData: string }).displayData).toBe('—');
  });

  it('走势列有数据时是自定义 cell', () => {
    const cell = cellOf(column('dsh-invest-watchlist:spark'), '1,2,3', 0, false, palette, undefined);
    expect(cell.kind).toBe('custom');
    expect((cell as unknown as { data: { values: number[] } }).data.values).toEqual([1, 2, 3]);
  });

  it('股票名称做标题,代码与市场退到副行', () => {
    const cell = cellOf(column('dsh-invest-watchlist:name'), '贵州茅台\u0000600519\u0000SH\u0000实时', 0, false, palette, undefined);
    expect(cell.kind).toBe('custom');
    expect((cell as unknown as { data: unknown }).data).toMatchObject({
      kind: 'name',
      text: '贵州茅台',
      sub: '600519 · SH',
    });
  });

  it('加密货币用代码做标题,交易类型与市场做副行(旧形态带 spot: 前缀)', () => {
    const cell = cellOf(column('dsh-invest-watchlist:name'), 'spot:BTC/USDT\u0000BTC/USDT\u0000BINANCE\u0000live', 0, false, palette, undefined);
    expect((cell as unknown as { data: unknown }).data).toMatchObject({
      kind: 'name',
      text: 'BTC/USDT',
      sub: '现货 · BINANCE',
    });
  });

  it('数字列的涨跌色进 themeOverride', () => {
    const cell = cellOf(
      column('dsh-invest-watchlist:pct'),
      1.2,
      0,
      false,
      palette,
      (() => '+1.2%') as never,
      (() => ({ color: 'var(--wl-up)' })) as never,
    );
    expect((cell as unknown as { themeOverride?: { textDark?: string } }).themeOverride?.textDark).toBe(palette.up);
  });

  it('价格列合并涨幅(主)与最新价(副)', () => {
    const cell = cellOf(
      column('dsh-invest-watchlist:price'),
      1507.96,
      0,
      false,
      palette,
      undefined,
      undefined,
      { 'dsh-invest-watchlist:pct': 1.55 },
    );
    expect((cell as unknown as { data: unknown }).data).toMatchObject({
      kind: 'quote',
      text: '+1.55%',
      sub: '1,507.96',
    });
  });

  it('解析期拆掉前缀后,交易类型来自第六段', () => {
    const cell = cellOf(column('dsh-invest-watchlist:name'), 'BTC/USDT\u0000BTC/USDT\u0000BINANCE\u0000live\u0000\u0000spot', 0, false, palette, undefined);
    expect((cell as unknown as { data: unknown }).data).toMatchObject({
      kind: 'name',
      text: 'BTC/USDT',
      sub: '现货 · BINANCE',
    });
  });

  it('分组标题行是 section cell', () => {
    const cell = cellOf(column('dsh-invest-watchlist:name'), '股票\u000021', 0, true, palette, undefined);
    expect(cell.kind).toBe('custom');
    expect((cell as unknown as { data: unknown }).data).toMatchObject({ kind: 'section', text: '股票', sub: '21' });
  });
});
