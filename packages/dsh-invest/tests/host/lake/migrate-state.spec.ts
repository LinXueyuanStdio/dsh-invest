import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { blockedWindows, readAttempts } from '../../../src/host/lake/attempts.ts';
import { IntentsCorruptError, readIntents } from '../../../src/host/lake/intents.ts';
import { ensureLake } from '../../../src/host/lake/init.ts';
import { legacyObjectPath, migrateLegacyState } from '../../../src/host/lake/migrate-state.ts';
import { readSettlements } from '../../../src/host/lake/settlements.ts';
import { stateDbFor } from '../../../src/host/lake/state.ts';
import { readSuppressions } from '../../../src/host/lake/suppressions.ts';

const T0 = Date.UTC(2026, 10, 2, 0, 0, 0);
let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function fresh(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-migrate-state-'));
  await mkdir(join(root, '_meta'), { recursive: true });
  return root;
}

function intentFile(revision = 3): string {
  return JSON.stringify({
    version: 1,
    revision,
    intents: [{
      id: 'in_1',
      venue: 'binance',
      marketType: 'usdm',
      target: { kind: 'latest', from: T0 },
      selector: { kind: 'all', symbols: [], frozen: false },
      kinds: ['trade'],
      tfs: ['5m'],
      createdAt: T0,
    }],
  });
}

describe('lake legacy state migration', () => {
  it('五份旧信封原样搬进 _state/invest.sqlite，删掉源文件', async () => {
    const at = await fresh();
    await writeFile(legacyObjectPath(at, 'intents.json'), intentFile(), 'utf8');
    await writeFile(legacyObjectPath(at, 'settlements.json'), JSON.stringify({
      version: 1, revision: 2, items: { in_1: { status: 'done', finishedAt: T0 } },
    }), 'utf8');
    await writeFile(legacyObjectPath(at, 'completions.json'), JSON.stringify({
      version: 1, items: { in_1: { resolvedTo: T0, at: T0 + 1 } },
    }), 'utf8');
    await writeFile(legacyObjectPath(at, 'suppressions.json'), JSON.stringify({ version: 1, items: [] }), 'utf8');
    await writeFile(legacyObjectPath(at, 'schemas.json'), JSON.stringify({ schemaVersion: 1, kinds: {} }), 'utf8');

    await migrateLegacyState(at);

    expect((await readIntents(at)).revision).toBe(3);
    expect(Object.keys((await readSettlements(at)).items)).toEqual(['in_1']);
    expect((await readSuppressions(at)).items).toEqual([]);
    expect(stateDbFor(at).read('completions')).toContain('resolvedTo');
    expect(stateDbFor(at).read('schemas')).toContain('kinds');
    // 源文件删掉，不再留 74 MB/几 MB 的 `.migrated` 副本。
    expect(await readdir(join(at, '_meta'))).toEqual([]);
    expect(await readdir(join(at, '_state'))).toContain('invest.sqlite');
  });

  it('历史 error 尝试：暂时性的删掉，其余转成 empty×3（不再有 error 行）', async () => {
    const at = await fresh();
    const series = 'binance:usdm:BTCUSDT:trade:1d';
    const db = stateDbFor(at);
    db.appendEvent({
      type: 'attempt', intentId: 'in_1', seriesId: series, from: T0, to: T0 + 86_400_000,
      at: T0, outcome: 'error', code: 'rate-limited', message: '上游请求正在退避，下一轮自动重试。',
    });
    db.appendEvent({
      type: 'attempt', intentId: 'in_1', seriesId: series, from: T0, to: T0 + 86_400_000,
      at: T0 + 1, outcome: 'error', code: '-1121', message: 'invalid symbol',
    });

    const warnings: string[] = [];
    await migrateLegacyState(at, (message) => { warnings.push(message); });

    const attempts = (await readAttempts(at)).filter((event) => event.type === 'attempt');
    expect(attempts.some((event) => event.type === 'attempt' && event.outcome === 'error')).toBe(false);
    // rate-limited 删掉；invalid symbol 变成 3 条带 code 的 empty，仍然一次迁移就挡住。
    expect(attempts).toHaveLength(3);
    expect(attempts.every((event) =>
      event.type === 'attempt' && event.outcome === 'empty' && event.code === '-1121')).toBe(true);
    expect(blockedWindows(attempts, series, 0)).toEqual([[T0, T0 + 86_400_000]]);
    expect(warnings.some((message) => message.includes('历史 error 尝试'))).toBe(true);

    // 幂等：再跑一次不新增行。
    await migrateLegacyState(at);
    expect((await readAttempts(at)).filter((event) => event.type === 'attempt')).toHaveLength(3);
  });

  it('幂等：没有旧文件时什么都不做', async () => {
    const at = await fresh();
    await migrateLegacyState(at);
    await migrateLegacyState(at);
    expect(await readIntents(at)).toEqual({ version: 1, revision: 0, intents: [] });
    // 迁移本身不该在「没有东西可迁」时把 `_state/` 造出来。
    expect(await readdir(join(at, '_meta'))).toEqual([]);
  });

  /*
   * 迁移不判断形状：坏值原样入座，第一次读时照旧抛它自己的损坏错误。
   * 在这里替用户「修」成空，等于把一次可诊断的损坏变成一次静默的数据丢失。
   */
  it('坏信封原样入库，读的时候才抛原来的损坏错误', async () => {
    const at = await fresh();
    const broken = '{not json';
    await writeFile(legacyObjectPath(at, 'intents.json'), broken, 'utf8');
    await migrateLegacyState(at);
    expect(stateDbFor(at).read('intents')).toBe(broken);
    await expect(readIntents(at)).rejects.toBeInstanceOf(IntentsCorruptError);
  });

  it('库里的行已经有了就不覆盖（上次删文件失败的情形）', async () => {
    const at = await fresh();
    stateDbFor(at).write('intents', intentFile(9));
    await writeFile(legacyObjectPath(at, 'intents.json'), intentFile(3), 'utf8');
    await migrateLegacyState(at);
    expect((await readIntents(at)).revision).toBe(9);
    // 旧文件仍然是「已经迁过」的，删掉。
    expect(await readdir(join(at, '_meta'))).toEqual([]);
  });

  /*
   * 迁移要等写锁在手才做，所以「升级后先起了一个只读实例」的那段窗口里，读入口
   * 必须仍然能看见旧文件 —— 否则旧代码还占着湖时，新实例会显示一片空。
   */
  it('库还没有这一行时，读回退到旧 _meta 文件（只读实例的窗口期）', async () => {
    const at = await fresh();
    await writeFile(legacyObjectPath(at, 'intents.json'), intentFile(5), 'utf8');
    expect((await readIntents(at)).revision).toBe(5);
    // 读不该把库造出来 —— 回退是纯读。
    expect(await readdir(join(at, '_state')).catch(() => [])).toEqual([]);

    await migrateLegacyState(at);
    expect((await readIntents(at)).revision).toBe(5);
    expect(await readdir(join(at, '_meta'))).toEqual([]);
  });

  it('ensureLake 先迁移再写 schemas，旧 schemas 不被空行顶掉', async () => {
    const at = await fresh();
    await writeFile(legacyObjectPath(at, 'schemas.json'), JSON.stringify({
      schemaVersion: 99,
      kinds: { trade: [{ name: 'eventTime', type: 'INT64' }] },
    }), 'utf8');
    await ensureLake(at);
    const schemas = JSON.parse(stateDbFor(at).read('schemas') as string) as { schemaVersion: number };
    expect(schemas.schemaVersion).toBe(99);
  });
});
