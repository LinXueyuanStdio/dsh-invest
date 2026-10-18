/**
 * 本地 vendor 的加载点:只验证它把参数交给 Grid Lite,并保留 credit/版本。
 */

import { describe, expect, it, vi } from 'vitest';

const gridMock = vi.hoisted(() => ({
  grid: vi.fn((_container: unknown, _options: unknown) => ({ marker: 'instance' })),
  version: '9.9.9',
}));

vi.mock('../../vendor/grid-lite.cjs', () => ({
  default: { Grid: { grid: gridMock.grid }, version: gridMock.version },
}));

import { GRID_CREDIT_TEXT, GRID_LITE_VERSION, createGrid } from '../../src/client/grid-vendor.ts';

describe('grid-vendor', () => {
  it('createGrid 把容器与选项交给 Grid.grid', () => {
    const container = document.createElement('div');
    const options = { data: { columns: {} }, columns: [] };
    const instance = createGrid(container, options);
    expect(gridMock.grid).toHaveBeenCalledWith(container, options);
    expect(instance).toEqual({ marker: 'instance' });
  });

  it('版本与 credit 文案来自库/常量', () => {
    expect(GRID_LITE_VERSION).toBe('9.9.9');
    expect(GRID_CREDIT_TEXT).toBe('Highcharts Grid Lite');
  });
});
