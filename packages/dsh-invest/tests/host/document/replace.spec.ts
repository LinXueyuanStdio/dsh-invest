import { mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { createDocumentStore } from '../../../src/host/document/store.ts';

vi.mock('node:os', async (original) => ({
  ...await original<typeof import('node:os')>(),
  platform: () => 'win32',
}));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, rename: vi.fn(fs.rename) };
});

test('Windows 文件短暂占用时仍原子保存周期，备份与版本只推进一次', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-invest-replace-'));
  try {
    const file = join(dir, 'chart.json');
    const store = createDocumentStore({ file });
    await store.load();
    expect(await store.commit({ timeframe: '15' }, 0)).toEqual({ ok: true, revision: 1 });
    const busy = Object.assign(new Error('busy'), { code: 'EPERM' });
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    vi.mocked(rename).mockRejectedValueOnce(busy).mockImplementationOnce(actual.rename).mockRejectedValueOnce(busy);
    expect(await store.commit({ timeframe: '1' }, 1)).toEqual({ ok: true, revision: 2 });
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ timeframe: '1', revision: 2 });
    expect(JSON.parse(await readFile(file + '.bak', 'utf8'))).toMatchObject({ timeframe: '15', revision: 1 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
