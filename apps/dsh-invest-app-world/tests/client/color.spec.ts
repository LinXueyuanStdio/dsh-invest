import { describe, expect, it } from 'vitest';
import {
  changeColor,
  changeScaleStops,
  hexRgb,
  levelColor,
  levelScaleStops,
  mixHex,
  movementInk,
  rgba,
} from '../../src/client/color.ts';

const CN = { up: '#f6465d', down: '#0ecb81' };
const INTL = { up: '#0ecb81', down: '#f6465d' };

describe('地球色阶', () => {
  it('水平色阶用单色相亮度表达数值，与宿主涨跌配色无关', () => {
    const stops = levelScaleStops();
    expect(stops).toEqual([levelColor(0), levelColor(0.5), levelColor(1)]);
    const luminance = (hex: string): number => {
      const [r, g, b] = hexRgb(hex);
      return r * 0.2126 + g * 0.7152 + b * 0.0722;
    };
    expect(luminance(stops[2])).toBeGreaterThan(luminance(stops[1]));
    expect(luminance(stops[1])).toBeGreaterThan(luminance(stops[0]));
    expect(levelColor(-1)).toBe(stops[0]);
    expect(levelColor(2)).toBe(stops[2]);
  });

  it('变化色阶正用涨色、负用跌色，平色居中', () => {
    expect(changeColor(1, CN)).toBe(mixHex('#31424e', CN.up, 0.96));
    expect(changeColor(-1, CN)).toBe(mixHex('#31424e', CN.down, 0.96));
    expect(changeColor(0, CN)).toBe('#31424e');
    expect(changeScaleStops(INTL)).toEqual([changeColor(-1, INTL), '#31424e', changeColor(1, INTL)]);
  });

  it('微小涨跌仍有方向，平盘和缺测不会被当成涨跌', () => {
    for (const palette of [CN, INTL]) {
      expect(movementInk(0.001, palette)).toBe(palette.up);
      expect(movementInk(-0.001, palette)).toBe(palette.down);
      expect(movementInk(0, palette)).toBeUndefined();
      expect(movementInk(null, palette)).toBeUndefined();
      expect(changeColor(0.001, palette)).not.toBe(changeColor(0, palette));
    }
    expect(changeColor(0.001, CN)).toBe(changeColor(-0.001, INTL));
  });

  it('解析、混合、rgba 与非法输入的退路', () => {
    expect(hexRgb('#ff0080')).toEqual([255, 0, 128]);
    expect(hexRgb('oops')).toEqual([106, 120, 134]);
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#000000', '#ffffff', 2)).toBe('#ffffff');
    expect(rgba('#ff0000', 0.25)).toBe('rgba(255, 0, 0, 0.25)');
  });
});
