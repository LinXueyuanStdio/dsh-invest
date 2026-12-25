import { describe, expect, it } from 'vitest';
import { easeFrame, frameGlobe } from '../../src/client/globe/framing.ts';

describe('面板与地球取景', () => {
  const full = { top: 60, right: 1400, bottom: 900, obstacles: [] };

  it('侧栏让球心向左移动，底板让球心上移，半屏下地球仍在可见区内', () => {
    const original = frameGlobe(1400, 900, full);
    const side = frameGlobe(1400, 900, { ...full, right: 1020 });
    expect(side.cx).toBe(510);
    expect(side.cy).toBe(original.cy);
    expect(side.cx + side.radius).toBeLessThan(1020);
    const preview = frameGlobe(1400, 900, { ...full, left: 300, right: 1020 });
    expect(preview.cx - preview.radius).toBeGreaterThan(300);
    expect(preview.cx + preview.radius).toBeLessThan(1020);
    const mobile = frameGlobe(390, 810, { ...full, top: 140, right: 390, bottom: 395 });
    expect(mobile.cy - mobile.radius).toBeGreaterThan(140);
    expect(mobile.cy + mobile.radius).toBeLessThan(395);
    const expanded = frameGlobe(390, 810, { ...full, top: 140, right: 390, bottom: 170 });
    expect(expanded.cy).toBeLessThan(mobile.cy);
    expect(expanded.radius).toBeGreaterThan(100);
  });

  it('小屏避开巡游卡，宽屏的小卡片不改变取景', () => {
    const tour = { x: 8, y: 600, w: 332, h: 200 };
    const narrow = frameGlobe(390, 810, { ...full, top: 140, right: 390, bottom: 810, tour });
    expect(narrow.cy + narrow.radius).toBeLessThan(tour.y);
    expect(frameGlobe(1400, 900, { ...full, tour })).toEqual(frameGlobe(1400, 900, full));
  });

  it('不同帧率下移动距离一致，反向后连续回到原位', () => {
    const start = frameGlobe(1400, 900, full);
    const goal = frameGlobe(1400, 900, { ...full, right: 1000 });
    const step = easeFrame(start, goal, 1 / 60);
    const twice = easeFrame(step, goal, 1 / 60);
    expect(twice.cx).toBeCloseTo(easeFrame(start, goal, 1 / 30).cx);
    let back = easeFrame(twice, start, 1 / 60);
    expect(back.cx).toBeGreaterThan(twice.cx);
    expect(back.cx).toBeLessThan(start.cx);
    for (let i = 0; i < 60; i++) back = easeFrame(back, start, 1 / 60);
    expect(back).toBe(start);
  });
});
