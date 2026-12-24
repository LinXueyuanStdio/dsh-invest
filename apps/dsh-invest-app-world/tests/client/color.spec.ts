import { describe, expect, it } from 'vitest';
import {
  changeColor,
  changeScaleStops,
  hexRgb,
  levelColor,
  levelScaleStops,
  mixHex,
  rgba,
} from '../../src/client/color.ts';

const CN = { up: '#f6465d', down: '#0ecb81' };
const INTL = { up: '#0ecb81', down: '#f6465d' };

describe('地球色阶', () => {
  it('水平色阶的两端跟随宿主涨跌色：CN 红涨绿跌，INTL 互换', () => {
    expect(levelColor(1, CN)).toBe(mixHex('#2d4356', CN.up, 0.94));
    expect(levelColor(0, CN)).toBe(mixHex('#2d4356', CN.down, 0.94));
    expect(levelColor(1, INTL)).toBe(levelColor(0, CN));
    expect(levelColor(0, INTL)).toBe(levelColor(1, CN));
  });

  it('低值更好的图例把涨色放在低值那一端', () => {
    expect(levelScaleStops(CN, 'high')[0]).toBe(levelColor(0, CN));
    expect(levelScaleStops(CN, 'low')[0]).toBe(levelColor(1, CN));
    expect(levelScaleStops(CN, 'low')[2]).toBe(levelColor(0, CN));
  });

  it('变化色阶正用涨色、负用跌色，平色居中', () => {
    expect(changeColor(1, CN)).toBe(mixHex('#31424e', CN.up, 0.96));
    expect(changeColor(-1, CN)).toBe(mixHex('#31424e', CN.down, 0.96));
    expect(changeColor(0, CN)).toBe('#31424e');
    expect(changeScaleStops(INTL)).toEqual([changeColor(-1, INTL), '#31424e', changeColor(1, INTL)]);
  });

  it('解析、混合、rgba 与非法输入的退路', () => {
    expect(hexRgb('#ff0080')).toEqual([255, 0, 128]);
    expect(hexRgb('oops')).toEqual([106, 120, 134]);
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#000000', '#ffffff', 2)).toBe('#ffffff');
    expect(rgba('#ff0000', 0.25)).toBe('rgba(255, 0, 0, 0.25)');
  });
});
