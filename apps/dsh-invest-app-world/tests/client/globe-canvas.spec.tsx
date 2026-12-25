import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { GlobeCanvas } from '../../src/client/components/globe-canvas.tsx';
import { mount } from './helpers/kit.ts';
import { TEST_SHAPES } from './helpers/world-data.ts';

it('点击偏离国土的数值标注会选中对应国家，拖动不会触发选择', () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 800, 600));
  const select = vi.fn();
  // 标注点在球心，读数框位于它上方的海面。
  const country = { ...TEST_SHAPES[0]!, label: [58, 23] as const };
  const mounted = mount(
    <GlobeCanvas
      active reducedMotion showLabels autoRotate={false} metricLabel="人均国内生产总值" locale="zh" ariaLabel="地球"
      countries={[country]} selectedId={null} hoveredId={null}
      bounds={{ top: 0, right: 800, bottom: 600, obstacles: [] }}
      readings={new Map([['CHN', { value: '$1,234', year: '2024' }]])}
      fills={new Map([['CHN', '#aabbcc']])} onHover={() => {}} onSelect={select}
    />,
  );
  try {
    const canvas = mounted.query('[data-testid="world-globe-canvas"]')!;
    const pointer = (name: string, x: number) => {
      act(() => { canvas.dispatchEvent(new PointerEvent(name, {
        pointerId: 1, pointerType: 'mouse', bubbles: true, clientX: x, clientY: 255,
      })); });
    };
    pointer('pointerdown', 400);
    pointer('pointerup', 400);
    expect(select).toHaveBeenCalledWith('CHN');
    pointer('pointerdown', 400);
    pointer('pointermove', 475);
    pointer('pointerup', 475);
    expect(select).toHaveBeenCalledTimes(1);
  } finally {
    mounted.unmount();
    rect.mockRestore();
  }
});

it('底板上方的标注包含指标和年份，点击与键盘按实际球心选中国家', () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 640, 810));
  const ctx = document.createElement('canvas').getContext('2d')!;
  const write = vi.spyOn(ctx, 'fillText');
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  const select = vi.fn();
  const country = {
    ...TEST_SHAPES[0]!, label: [58, 23] as const,
    geometry: { type: 'Polygon', coordinates: [[[53, 20], [62, 20], [62, 28], [53, 28], [53, 20]]] } as const,
  };
  const mounted = mount(
    <GlobeCanvas
      active reducedMotion showLabels autoRotate={false} metricLabel="GDP growth" locale="en" ariaLabel="Earth"
      countries={[country]} selectedId="CHN" hoveredId={null}
      bounds={{ top: 100, right: 640, bottom: 450, obstacles: [] }}
      readings={new Map([['CHN', { value: '5%', year: '2025' }]])}
      fills={new Map([['CHN', '#aabbcc']])} onHover={() => {}} onSelect={select}
    />,
  );
  try {
    const canvas = mounted.query('[data-testid="world-globe-canvas"]')!;
    expect(write.mock.calls.map(call => call[0])).toEqual(expect.arrayContaining(['China', 'GDP growth', '2025', '5%']));
    // 使用初始视角实际投影出的标注位置，不能再按原画布中点计算。
    const [, x, y] = write.mock.calls.find(call => call[0] === 'GDP growth')!;
    expect(y).toBeLessThan(275);
    expect(y).toBeGreaterThan(100);
    for (const name of ['pointerdown', 'pointerup']) {
      act(() => { canvas.dispatchEvent(new PointerEvent(name, {
        pointerId: 1, pointerType: 'mouse', bubbles: true, clientX: x + 3, clientY: y,
      })); });
    }
    expect(select).toHaveBeenCalledWith('CHN');
    act(() => { canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(select).toHaveBeenCalledTimes(2);
    expect(select).toHaveBeenLastCalledWith('CHN');
  } finally {
    mounted.unmount();
    context.mockRestore();
    rect.mockRestore();
  }
});
