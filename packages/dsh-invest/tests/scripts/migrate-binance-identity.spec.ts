import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migrateInstrument, migrateValue } from '../../scripts/migrate-binance-identity.mjs';

describe('一次性 Binance 身份迁移', () => {
  it('旧 venue 与前缀写法都折成合并后的 instrument', () => {
    expect(migrateInstrument('BINANCEFUTURES:BTCUSDT')).toBe('BINANCE:linear-usdt:BTCUSDT');
    expect(migrateInstrument('binancefutures:ethusdt')).toBe('BINANCE:linear-usdt:ethusdt');
    expect(migrateInstrument('BINANCE:BTCUSDT.P')).toBe('BINANCE:linear-usdt:BTCUSDT');
    expect(migrateInstrument('BINANCECOINM:BTCUSD_PERP')).toBe('BINANCE:BTCUSD_PERP');
    expect(migrateInstrument('BINANCE:BTCUSDT')).toBe('BINANCE:BTCUSDT');
    expect(migrateInstrument('510050')).toBe('510050');
  });

  it('只改值，不改键与其它字符串', () => {
    const next = migrateValue({ symbol: 'BINANCEFUTURES:BTCUSDT', label: 'BINANCEFUTURES', list: ['BINANCE:BTCUSDT.P'] });
    expect(next).toEqual({ symbol: 'BINANCE:linear-usdt:BTCUSDT', label: 'BINANCEFUTURES', list: ['BINANCE:linear-usdt:BTCUSDT'] });
  });

  it('真实 chart.json 会被改写并留备份', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-migrate-'));
    const dir = join(root, '.dsh-invest', 'charts', 'demo');
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'chart.json');
    await writeFile(file, JSON.stringify({ symbol: 'BINANCEFUTURES:BTCUSDT', workspace: { symbol: 'BINANCE:BTCUSDT.P' } }));
    const { collectFiles } = await import('../../scripts/migrate-binance-identity.mjs');
    expect((await collectFiles(root)).length).toBe(1);
    execFileSync(process.execPath, ['scripts/migrate-binance-identity.mjs', root, '--write'], {
      cwd: new URL('../..', import.meta.url).pathname,
      stdio: 'ignore',
    });
    const migrated = JSON.parse(await readFile(file, 'utf8'));
    expect(migrated).toMatchObject({
      symbol: 'BINANCE:linear-usdt:BTCUSDT',
      workspace: { symbol: 'BINANCE:linear-usdt:BTCUSDT' },
    });
    expect(await readFile(`${file}.bak-identity`, 'utf8')).toContain('BINANCEFUTURES');
  });
});
