import { mkdtemp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  globalInvestDir,
  migrateInvestDir,
  parseArgs,
  planMerge,
} from '../../scripts/migrate-invest-dir.mjs';

async function tempRoot(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

describe('一次性目录迁移 .dsh-invest → .dsh/invest', () => {
  it('把工作区旧目录整体搬进 .dsh/invest，并删掉搬空的旧目录', async () => {
    const root = await tempRoot('dsh-move-');
    const legacy = join(root, '.dsh-invest');
    await mkdir(join(legacy, 'charts', 'btc'), { recursive: true });
    await writeFile(join(legacy, 'settings.json'), '{"schemaVersion":2}');
    await writeFile(join(legacy, 'charts', 'btc', 'chart.json'), '{}');

    const [report] = await migrateInvestDir({ roots: [root], write: true });
    if (report === undefined) throw new Error('missing report');

    expect(report.present).toBe(true);
    expect(report.conflicts).toEqual([]);
    expect(await readFile(join(root, '.dsh', 'invest', 'settings.json'), 'utf8')).toBe('{"schemaVersion":2}');
    expect(await readFile(join(root, '.dsh', 'invest', 'charts', 'btc', 'chart.json'), 'utf8')).toBe('{}');
    await expect(readdir(legacy)).rejects.toThrow();
  });

  it('目标已有 lake/ 时按条目合并，不覆盖已有目录', async () => {
    const root = await tempRoot('dsh-merge-');
    await mkdir(join(root, '.dsh', 'invest', 'lake', '_meta'), { recursive: true });
    await writeFile(join(root, '.dsh', 'invest', 'lake', '_meta', 'index.json'), '{"lake":true}');
    await mkdir(join(root, '.dsh-invest', 'cache'), { recursive: true });
    await writeFile(join(root, '.dsh-invest', 'cache', 'bars.sqlite'), 'bars');

    const [report] = await migrateInvestDir({ roots: [root], write: true });
    if (report === undefined) throw new Error('missing report');

    expect(report.conflicts).toEqual([]);
    expect(await readFile(join(root, '.dsh', 'invest', 'lake', '_meta', 'index.json'), 'utf8')).toBe('{"lake":true}');
    expect(await readFile(join(root, '.dsh', 'invest', 'cache', 'bars.sqlite'), 'utf8')).toBe('bars');
  });

  it('同名文件冲突时两边都保留，旧目录不删', async () => {
    const root = await tempRoot('dsh-conflict-');
    await mkdir(join(root, '.dsh', 'invest'), { recursive: true });
    await writeFile(join(root, '.dsh', 'invest', 'settings.json'), 'new');
    await mkdir(join(root, '.dsh-invest'), { recursive: true });
    await writeFile(join(root, '.dsh-invest', 'settings.json'), 'old');

    const [report] = await migrateInvestDir({ roots: [root], write: true });
    if (report === undefined) throw new Error('missing report');

    expect(report.conflicts).toHaveLength(1);
    expect(await readFile(join(root, '.dsh', 'invest', 'settings.json'), 'utf8')).toBe('new');
    expect(await readFile(join(root, '.dsh-invest', 'settings.json'), 'utf8')).toBe('old');
  });

  it('不加 write 时只出计划，一个字节都不动', async () => {
    const root = await tempRoot('dsh-dry-');
    await mkdir(join(root, '.dsh-invest'), { recursive: true });
    await writeFile(join(root, '.dsh-invest', 'watchlist.json'), '{}');

    const [report] = await migrateInvestDir({ roots: [root] });
    if (report === undefined) throw new Error('missing report');

    expect(report.moves).toHaveLength(1);
    expect(await readdir(join(root, '.dsh-invest'))).toEqual(['watchlist.json']);
    await expect(readdir(join(root, '.dsh'))).rejects.toThrow();
  });

  it('没有旧目录时报告「不存在」，不建新目录', async () => {
    const root = await tempRoot('dsh-none-');
    const [report] = await migrateInvestDir({ roots: [root], write: true });
    if (report === undefined) throw new Error('missing report');
    expect(report.present).toBe(false);
    expect(await exists(join(root, '.dsh'))).toBe(false);
  });

  it('planMerge 只把目标里没有的条目列进 moves', async () => {
    const root = await tempRoot('dsh-plan-');
    await mkdir(join(root, 'source', 'cache'), { recursive: true });
    await mkdir(join(root, 'target', 'cache'), { recursive: true });
    await writeFile(join(root, 'source', 'cache', 'a.sqlite'), 'a');
    await writeFile(join(root, 'source', 'extra.json'), '{}');

    const plan = await planMerge(join(root, 'source'), join(root, 'target'));

    expect(plan.moves.map((move: { from: string }) => move.from)).toEqual([join(root, 'source', 'cache', 'a.sqlite'), join(root, 'source', 'extra.json')]);
    expect(plan.conflicts).toEqual([]);
  });

  it('--home 把 ~/.dsh-invest 并进 $DSH_HOME/invest', async () => {
    const home = await tempRoot('dsh-home-');
    const dsh = await tempRoot('dsh-dsh-');
    const previousHome = process.env.HOME;
    process.env.HOME = home;
    try {
      await mkdir(join(home, '.dsh-invest'), { recursive: true });
      await writeFile(join(home, '.dsh-invest', 'watchlist.json'), '{"items":[]}');
      const reports = await migrateInvestDir({ roots: [], home: true, write: true, env: { DSH_HOME: dsh } });
      expect(reports).toHaveLength(1);
      expect(await readFile(join(dsh, 'invest', 'watchlist.json'), 'utf8')).toBe('{"items":[]}');
    } finally {
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
    }
  });

  it('globalInvestDir 认 DSH_HOME', () => {
    expect(globalInvestDir({ DSH_HOME: '/x/dsh' } as NodeJS.ProcessEnv)).toBe(join('/x/dsh', 'invest'));
  });

  it('parseArgs 只把非开关当目录', () => {
    expect(parseArgs(['/w', '--write', '--home'])).toEqual({ roots: ['/w'], write: true, home: true });
    expect(parseArgs([])).toEqual({ roots: [], write: false, home: false });
  });
});

async function exists(path: string): Promise<boolean> {
  try {
    await readdir(path);
    return true;
  } catch {
    return false;
  }
}
