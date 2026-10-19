/**
 * 表格呈现偏好:默认值、归一化、以及 localStorage 失败时的降级。
 *
 * 这里刻意不依赖 jsdom 的全局 `localStorage`:用例注入自己的 Storage,才能把
 * 「读抛错」「写抛错」「没有存储」三种环境各自钉住 —— 它们的失败形态不一样,
 * 而在浏览器里都表现为「设置没保存」。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TABLE_PREFS,
  HOTBAR_KEYS,
  TABLE_PREFS_STORAGE_KEY,
  normalizeTablePrefs,
  readTablePrefs,
  writeTablePrefs,
  type TablePrefs,
} from '../../src/client/table-prefs.ts';

/** 一个内存 Storage(可指定读/写抛错)。 */
function fakeStorage(
  initial: Record<string, string> = {},
  options: { throwOnRead?: boolean; throwOnWrite?: boolean } = {},
): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    clear: () => { map.clear(); },
    getItem: (key: string) => {
      if (options.throwOnRead === true) throw new Error('denied');
      return map.get(key) ?? null;
    },
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => { map.delete(key); },
    setItem: (key: string, value: string) => {
      if (options.throwOnWrite === true) throw new Error('quota');
      map.set(key, value);
    },
  } as Storage;
}

/** 一份每项都偏离默认值的偏好,用来证明往返不丢字段。 */
const CUSTOM: TablePrefs = {
  iconStyle: 'monochrome',
  fullNames: true,
  symbolPanel: false,
  resizable: false,
  colorBySign: false,
  colorStrength: true,
  redNegativeFunding: true,
  candleColors: true,
  summaryRow: true,
  chartTarget: true,
  hotbar: { group: false, search: true, filter: false, rowmode: true, columns: false, more: true },
  hotbarOrder: ['more', 'search', 'filter', 'rowmode', 'columns', 'group'],
  openGroupId: 'g2',
};

describe('表格呈现偏好', () => {
  it('默认值:符号按涨跌上色,工具栏默认顺序与全开', () => {
    expect(DEFAULT_TABLE_PREFS.colorBySign).toBe(true);
    expect(DEFAULT_TABLE_PREFS.hotbarOrder).toEqual(['group', 'search', 'filter', 'rowmode', 'columns', 'more']);
    expect(DEFAULT_TABLE_PREFS.iconStyle).toBe('show');
    // 参照截图(table-setting-hotbar.png)里 Summary row / Chart target 都是 ON。
    expect(DEFAULT_TABLE_PREFS.summaryRow).toBe(true);
    expect(DEFAULT_TABLE_PREFS.chartTarget).toBe(true);
    expect(DEFAULT_TABLE_PREFS.hotbar).toEqual({
      group: true, search: true, filter: true, rowmode: true, columns: true, more: true,
    });
    expect(HOTBAR_KEYS).toEqual(DEFAULT_TABLE_PREFS.hotbarOrder);
    // 「首先打开」的缺省是空串 = 全部,与「没有选过」是同一件事(不需要哨兵值)。
    expect(DEFAULT_TABLE_PREFS.openGroupId).toBe('');
    // 归一化返回的是副本:调用方改它不该污染导出的默认值。
    const copy = normalizeTablePrefs(null);
    expect(copy).toEqual(DEFAULT_TABLE_PREFS);
    copy.hotbar.search = false;
    copy.hotbarOrder = ['more'];
    expect(DEFAULT_TABLE_PREFS.hotbar.search).toBe(true);
    expect(DEFAULT_TABLE_PREFS.hotbarOrder).toHaveLength(6);
  });

  it('写进去再读回来,每个字段都还原', () => {
    const storage = fakeStorage();
    writeTablePrefs(CUSTOM, storage);
    expect(readTablePrefs(storage)).toEqual(CUSTOM);
    expect(storage.getItem(TABLE_PREFS_STORAGE_KEY)).toContain('monochrome');
  });

  it('未知图标风格/未知布尔值/非对象输入逐个字段退回默认', () => {
    expect(normalizeTablePrefs({ iconStyle: 'neon' }).iconStyle).toBe('show');
    expect(normalizeTablePrefs({ iconStyle: 'hide' }).iconStyle).toBe('hide');
    // 字符串 "false" 不是 false:存储里写坏的布尔值只能退回默认。
    expect(normalizeTablePrefs({ colorBySign: 'false' }).colorBySign).toBe(true);
    expect(normalizeTablePrefs({ fullNames: 1 }).fullNames).toBe(false);
    expect(normalizeTablePrefs(null)).toEqual(DEFAULT_TABLE_PREFS);
    expect(normalizeTablePrefs('nope')).toEqual(DEFAULT_TABLE_PREFS);
    expect(normalizeTablePrefs(undefined)).toEqual(DEFAULT_TABLE_PREFS);
  });

  it('工具栏显隐逐键归一:缺的键补默认,写坏的值退回默认', () => {
    expect(normalizeTablePrefs({ hotbar: { search: false, rowmode: false } }).hotbar).toEqual({
      group: true, search: false, filter: true, rowmode: false, columns: true, more: true,
    });
    expect(normalizeTablePrefs({ hotbar: { more: 'no', columns: null } }).hotbar).toEqual(
      DEFAULT_TABLE_PREFS.hotbar,
    );
    expect(normalizeTablePrefs({ hotbar: 'x' }).hotbar).toEqual(DEFAULT_TABLE_PREFS.hotbar);
  });

  it('工具栏顺序:去重、丢掉未知键、缺的键按默认顺序补在后面', () => {
    expect(normalizeTablePrefs({ hotbarOrder: ['more', 'more', 'search'] }).hotbarOrder)
      .toEqual(['more', 'search', 'group', 'filter', 'rowmode', 'columns']);
    expect(normalizeTablePrefs({ hotbarOrder: ['nope', 7] }).hotbarOrder).toEqual(HOTBAR_KEYS);
    expect(normalizeTablePrefs({ hotbarOrder: 'nope' }).hotbarOrder).toEqual(HOTBAR_KEYS);
    expect(normalizeTablePrefs({ hotbarOrder: [...HOTBAR_KEYS].reverse() }).hotbarOrder)
      .toEqual([...HOTBAR_KEYS].reverse());
    // 每个键都只能出现一次:工具栏重复渲染会画出两个 search 框。
    const order = normalizeTablePrefs({ hotbarOrder: ['search', 'search', 'search'] }).hotbarOrder;
    expect(new Set(order).size).toBe(HOTBAR_KEYS.length);
  });

  it('「首先打开」的分组 id 只接受字符串,写坏的值退回「全部」', () => {
    expect(normalizeTablePrefs({ openGroupId: 'g2' }).openGroupId).toBe('g2');
    expect(normalizeTablePrefs({ openGroupId: '' }).openGroupId).toBe('');
    // 存储里可能是别的版本/别的分支写下的值:非字符串一律当成「没选过」。
    expect(normalizeTablePrefs({ openGroupId: 7 }).openGroupId).toBe('');
    expect(normalizeTablePrefs({ openGroupId: null }).openGroupId).toBe('');
    expect(normalizeTablePrefs({ openGroupId: { id: 'g2' } }).openGroupId).toBe('');
  });

  it('坏 JSON 与空串都退回默认', () => {
    expect(readTablePrefs(fakeStorage({ [TABLE_PREFS_STORAGE_KEY]: '{' }))).toEqual(DEFAULT_TABLE_PREFS);
    expect(readTablePrefs(fakeStorage({ [TABLE_PREFS_STORAGE_KEY]: '' }))).toEqual(DEFAULT_TABLE_PREFS);
  });

  it('没有存储时失败开放:读给默认,写不抛', () => {
    expect(readTablePrefs(null)).toEqual(DEFAULT_TABLE_PREFS);
    expect(() => writeTablePrefs(CUSTOM, null)).not.toThrow();
  });

  it('存储抛错时失败开放:读给默认,写不抛', () => {
    const throwing = fakeStorage({}, { throwOnRead: true, throwOnWrite: true });
    expect(readTablePrefs(throwing)).toEqual(DEFAULT_TABLE_PREFS);
    expect(() => writeTablePrefs(CUSTOM, throwing)).not.toThrow();
  });

  it('写之前先归一:坏值不会被落盘', () => {
    const storage = fakeStorage();
    writeTablePrefs({ ...CUSTOM, iconStyle: 'neon' as TablePrefs['iconStyle'] }, storage);
    expect(readTablePrefs(storage).iconStyle).toBe('show');
  });

  it('localStorage 的读取本身抛错时也退到默认(不把隐私模式当错误)', () => {
    const getter = vi.spyOn(globalThis, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readTablePrefs()).toEqual(DEFAULT_TABLE_PREFS);
    expect(() => writeTablePrefs(CUSTOM)).not.toThrow();
    getter.mockRestore();
  });

  it('拿不到 localStorage 时写默认值到真实存储', () => {
    const storage = fakeStorage();
    writeTablePrefs(CUSTOM, storage);
    expect(JSON.parse(storage.getItem(TABLE_PREFS_STORAGE_KEY) ?? '{}'))
      .toMatchObject({ iconStyle: 'monochrome', hotbarOrder: CUSTOM.hotbarOrder });
  });
});
