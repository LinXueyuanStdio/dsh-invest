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
      active reducedMotion showLabels autoRotate={false} locale="zh" ariaLabel="地球"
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
