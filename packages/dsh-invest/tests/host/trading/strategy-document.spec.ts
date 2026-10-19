import { describe, expect, test } from 'vitest';
import { defaultStrategyMarkdown, ensureStrategyDocument, readStrategyDocument, strategyPath, writeStrategyDocument } from '../../../src/host/trading/strategy-document.ts';
import type { FileStore } from '../../../src/host/trading/file-store.ts';
import type { Portfolio } from '../../../src/shared/trading/index.ts';

function portfolio(): Portfolio {
  return { id: 'p1', name: 'BTC 突破', slug: 'btc-breakout', accountIds: [], createdAt: 1, updatedAt: 1 };
}

function store(files = new Map<string, string>()): FileStore {
  return {
    async readText(path: string) {
      const value = files.get(path);
      if (value === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      return value;
    },
    async replace(path: string, data: string | Uint8Array) { files.set(path, String(data)); },
    async append() {}, async read() { return new Uint8Array(); }, async list() { return []; }, async dirs() { return []; }, async remove() {},
  } as unknown as FileStore;
}

describe('strategy document', () => {
  test('creates a default file on first read and keeps it afterwards', async () => {
    const files = new Map<string, string>();
    const first = await readStrategyDocument(store(files), portfolio());
    expect(first.path).toBe('strategies/btc-breakout/strategy.md');
    expect(first.markdown).toBe(defaultStrategyMarkdown(portfolio()));
    files.set(first.path, '# edited\n');
    expect((await readStrategyDocument(store(files), portfolio())).markdown).toBe('# edited\n');
  });

  test('writes normalized content and rejects empty documents', async () => {
    const files = new Map<string, string>();
    const written = await writeStrategyDocument(store(files), portfolio(), '# hi');
    expect(written.markdown).toBe('# hi\n');
    expect(files.get(strategyPath(portfolio()))).toBe('# hi\n');
    await expect(writeStrategyDocument(store(files), portfolio(), '  ')).rejects.toThrow('strategy document is empty');
  });

  test('keeps an existing trailing newline and rethrows non-missing read errors', async () => {
    const files = new Map<string, string>();
    expect((await writeStrategyDocument(store(files), portfolio(), '# hi\n')).markdown).toBe('# hi\n');
    const broken = { ...store(files), async readText() { throw new Error('disk down'); } } as unknown as FileStore;
    await expect(readStrategyDocument(broken, portfolio())).rejects.toThrow('disk down');
    await expect(ensureStrategyDocument(broken, portfolio())).rejects.toThrow('disk down');
  });

  test('ensure does not overwrite an existing document', async () => {
    const files = new Map([[strategyPath(portfolio()), '# keep\n']]);
    await ensureStrategyDocument(store(files), portfolio());
    expect(files.get(strategyPath(portfolio()))).toBe('# keep\n');
  });
});
