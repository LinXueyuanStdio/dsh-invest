/**
 * 行级动作与导入/导出。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRowActions,
  downloadJson,
  emptyDocument,
  parseImportedDocument,
  pickJsonFile,
  pickTextFile,
  serializeDocument,
} from '../../src/client/actions.ts';
import type { WatchlistDocument, WatchlistItem } from 'dsh-invest/client/service';
import type { WatchlistStore } from '../../src/client/store.ts';

const t = (key: string): string => key;

/** 测试夹具：按新投影形状补齐 provider/ticker/family。 */
function identityOf(instrumentId: string, patch: Partial<WatchlistItem>): Partial<WatchlistItem> {
  const [provider = '', ...rest] = instrumentId.split(':');
  const market = patch.market;
  const family = patch.family
    ?? (market === 'linear-usdt' || market === 'inverse-usdt' ? 'perp' : market === 'spot' ? 'spot' : undefined);
  return {
    ...(provider === '' ? {} : { provider }),
    ...(rest.length === 0 ? {} : { ticker: rest.join(':') }),
    ...(family === undefined ? {} : { family }),
  };
}


/** 一条 membership。 */
function item(patch: Partial<WatchlistItem> = {}): WatchlistItem {
  const instrumentId = patch.instrumentId ?? 'cn:600519';
  const identity = identityOf(instrumentId, patch);
  return {
    id: 'i-1',
    instrumentId: instrumentId as never,
    groupId: 'g1',
    order: 0,
    addedAt: 1,
    pinned: false,
    ...identity,
    ...patch,
  };
}

/** 记录调用的假 store。 */
function fakeStore() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const store = {
    remove: async (...args: unknown[]) => { calls.push({ method: 'remove', args }); return true; },
    pin: async (...args: unknown[]) => { calls.push({ method: 'pin', args }); return true; },
    move: async (...args: unknown[]) => { calls.push({ method: 'move', args }); return true; },
    add: async (...args: unknown[]) => { calls.push({ method: 'add', args }); return true; },
    removeInstrument: async (...args: unknown[]) => { calls.push({ method: 'removeInstrument', args }); return true; },
  } as unknown as WatchlistStore;
  return { store, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('行级动作', () => {
  it('四个顶层动作:移除/置顶/移动/复制', () => {
    const { store } = fakeStore();
    const actions = createRowActions({
      store,
      item: item(),
      groups: [
        { id: 'g1', name: 'A', parentId: null, order: 0 },
        { id: 'g2', name: 'B', parentId: null, order: 1 },
      ],
      t,
    });
    expect(actions.map((action) => action.id)).toEqual([
      'watchlist:remove', 'watchlist:pin', 'watchlist:move', 'watchlist:copy',
    ]);
    expect(actions[2]?.children?.map((child) => child.id)).toEqual(['watchlist:move:g2']);
  });

  it('移除/置顶/移动调用 store;取消置顶用当前值取反', async () => {
    const { store, calls } = fakeStore();
    const actions = createRowActions({
      store,
      item: item({ pinned: true }),
      groups: [
        { id: 'g1', name: 'A', parentId: null, order: 0 },
        { id: 'g2', name: 'B', parentId: null, order: 1 },
      ],
      t,
    });
    await actions[0]?.run();
    await actions[1]?.run();
    await actions[2]?.children?.[0]?.run();
    expect(calls).toEqual([
      { method: 'remove', args: [['i-1']] },
      { method: 'pin', args: [['i-1'], false] },
      { method: 'move', args: [['i-1'], 'g2'] },
    ]);
    expect(actions[1]?.label).toBe('action.unpin');
  });

  it('内建动作带菜单图标:置顶与取消置顶换图标', () => {
    const { store } = fakeStore();
    const unpinned = createRowActions({ store, item: item(), groups: [], t });
    expect(unpinned.map((action) => action.icon)).toEqual(['remove', 'pin', 'move', 'copy']);
    const pinned = createRowActions({ store, item: item({ pinned: true }), groups: [], t });
    expect(pinned[1]?.icon).toBe('unpin');
  });

  it('只有一个分组时移动没有子项', () => {
    const { store } = fakeStore();
    const actions = createRowActions({
      store,
      item: item(),
      groups: [{ id: 'g1', name: 'A', parentId: null, order: 0 }],
      t,
    });
    expect(actions[2]?.children).toBeUndefined();
  });

  it('复制代码走 clipboard(没有 clipboard 也不抛)', async () => {
    const { store } = fakeStore();
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const actions = createRowActions({ store, item: item(), groups: [], t });
    await actions[3]?.run();
    expect(writeText).toHaveBeenCalledWith('600519');
    vi.stubGlobal('navigator', {});
    await expect(actions[3]?.run()).resolves.toBeUndefined();
  });
});

describe('导出', () => {
  it('序列化只有用户意图,不含价格字段', () => {
    const doc = emptyDocument(1, '自选');
    const text = serializeDocument(doc);
    expect(text).toContain('"schemaVersion": 2');
    expect(text).not.toMatch(/price|pct|chg|amount|turnover|prevClose/);
  });

  it('下载创建 blob URL 并 revoke', () => {
    const create = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.fn();
    const original = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const element = original(tag);
      if (tag === 'a') element.click = click;
      return element;
    }) as typeof document.createElement);
    downloadJson('watchlist.json', '{}');
    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith('blob:x');
    vi.restoreAllMocks();
  });
});

describe('导入', () => {
  it('v2 直接可用;未知字段保留', () => {
    const doc: WatchlistDocument = {
      ...emptyDocument(1, '自选'),
      items: [{ id: 'i', instrumentId: 'cn:1' as never, groupId: 'g-default', order: 0, addedAt: 1 }],
      future: 1,
    } as WatchlistDocument;
    const parsed = parseImportedDocument(JSON.stringify(doc), 99);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document.items).toHaveLength(1);
      expect((parsed.document as unknown as Record<string, unknown>)['future']).toBe(1);
    }
  });

  it('v1 补 id/addedAt/tags', () => {
    const parsed = parseImportedDocument(JSON.stringify({
      schemaVersion: 1,
      revision: 2,
      groups: [{ id: 'g', name: 'G', parentId: null, order: 0 }],
      items: [{ instrumentId: 'cn:1', groupId: 'g', order: 0 }],
      updatedAt: 5,
    }), 99);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document.schemaVersion).toBe(2);
      expect(parsed.document.items[0]).toMatchObject({ id: 'm-0', addedAt: 5, tags: [] });
    }
  });

  it('拒绝:非 JSON / 非对象 / 非自选 / 未知版本 / 价格字段', () => {
    expect(parseImportedDocument('{', 1)).toEqual({ ok: false, message: 'not-json' });
    expect(parseImportedDocument('[]', 1)).toEqual({ ok: false, message: 'not-object' });
    expect(parseImportedDocument('{}', 1)).toEqual({ ok: false, message: 'not-watchlist' });
    expect(parseImportedDocument(JSON.stringify({ schemaVersion: 9, groups: [], items: [] }), 1))
      .toEqual({ ok: false, message: 'unsupported-version' });
    expect(parseImportedDocument(JSON.stringify({
      schemaVersion: 2, groups: [], items: [{ id: 'i', instrumentId: 'cn:1', groupId: 'g', order: 0, addedAt: 1, price: 1 }],
    }), 1)).toEqual({ ok: false, message: 'price-field:$.items[0].price' });
  });

  it('缺 id/order/name 时给出稳定兜底', () => {
    const parsed = parseImportedDocument(JSON.stringify({
      groups: [{}, null],
      items: [{}, null],
    }), 7);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.document.groups.map((group) => group.id)).toEqual(['g-0', 'g-1']);
      expect(parsed.document.items.map((one) => one.id)).toEqual(['m-0', 'm-1']);
      expect(parsed.document.items[0]?.addedAt).toBe(7);
    }
  });
});

describe('文件选择器', () => {
  /** 刚建出来的文件 input(选文件器把它 append 到 body 再 click)。 */
  function fileInput(): HTMLInputElement {
    const input = [...document.querySelectorAll('input[type="file"]')].at(-1) as HTMLInputElement | undefined;
    if (input === undefined) throw new Error('没有创建文件 input');
    return input;
  }

  it('取消选择返回 null,并摘掉 input', async () => {
    const pending = pickTextFile();
    const input = fileInput();
    expect(input.accept).toBe('.txt,.csv,text/plain');
    input.dispatchEvent(new Event('change'));
    await expect(pending).resolves.toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it('读出所选文件的文本,accept 可覆盖', async () => {
    const pending = pickTextFile('.watchlist');
    const input = fileInput();
    expect(input.accept).toBe('.watchlist');
    Object.defineProperty(input, 'files', {
      value: [{ text: async () => 'BINANCE:BTCUSDT\n' }],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await expect(pending).resolves.toBe('BINANCE:BTCUSDT\n');
  });

  it('读文件失败折成 null(不抛),JSON 选择器仍是 JSON 类型', async () => {
    const pending = pickJsonFile();
    const input = fileInput();
    expect(input.accept).toBe('application/json,.json');
    Object.defineProperty(input, 'files', {
      value: [{ text: async () => { throw new Error('读不出来'); } }],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));
    await expect(pending).resolves.toBeNull();
  });
});

describe('重置', () => {
  it('空文档带一个默认分组、没有价格字段', () => {
    const doc = emptyDocument(3, '自选');
    expect(doc.revision).toBe(0);
    expect(doc.groups).toHaveLength(1);
    expect(doc.groups[0]?.id).toBe('g-default');
    expect(doc.items).toEqual([]);
    expect(JSON.stringify(doc)).not.toMatch(/price|pct|chg/);
  });
});
