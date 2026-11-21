import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const root = join(import.meta.dirname, '../../../..');

test('workspace includes the nested package group and keeps the flat group', async () => {
  const yaml = await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8');
  expect(yaml).toContain("- 'packages/*'");
  expect(yaml).toContain("- 'packages/*/*'");
});

test('packages/dsh-invest stays at the flat path', async () => {
  const pkg = JSON.parse(
    await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8'),
  ) as { name?: string };
  expect(pkg.name).toBe('dsh-invest');
});

const executorPackages = [
  'packages/core/dsh-invest-executor',
  'packages/core/dsh-invest-executor-loop',
  'packages/core/dsh-invest-executor-clock',
  'packages/session/dsh-invest-executor-session',
  'packages/session/dsh-invest-executor-session-format',
  'packages/session/dsh-invest-executor-session-persistence',
  'packages/session/dsh-invest-executor-session-persistence-jsonl',
  'packages/session/dsh-invest-executor-session-projection',
  'packages/session/dsh-invest-executor-session-title',
  'packages/client/dsh-invest-executor-session-ui',
  'packages/client/dsh-invest-executor-action-ui',
  'packages/client/dsh-invest-executor-ticket',
  'packages/api/dsh-invest-executor-bridge',
  'packages/api/dsh-invest-executor-api',
] as const;

type Manifest = {
  name?: string;
  version?: string;
  private?: boolean;
  type?: string;
  exports?: Record<string, { types?: string; import?: string }>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

test('all 14 executor manifests are private source-exporting packages', async () => {
  const names = new Set<string>();
  for (const dir of executorPackages) {
    const pkg = JSON.parse(await readFile(join(root, dir, 'package.json'), 'utf8')) as Manifest;
    const expectedName = dir.split('/').at(-1);
    expect(pkg.name, dir).toBe(expectedName);
    expect(names.has(pkg.name!), dir).toBe(false);
    names.add(pkg.name!);
    expect(pkg.private, dir).toBe(true);
    expect(pkg.version, dir).toBe('0.1.0');
    expect(pkg.type, dir).toBe('module');
    expect(pkg.scripts?.test, dir).toBe('vitest run');
    expect(pkg.scripts?.typecheck, dir).toBe(
      'tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.tests.json',
    );
    expect(pkg.exports?.['.']?.import, dir).toBe('./src/index.ts');
    expect(pkg.exports?.['.']?.types, dir).toBe('./src/index.ts');
    await readFile(join(root, dir, 'src/index.ts'), 'utf8');
  }
  expect(names.size).toBe(14);
});

test('the clock skeleton only carries its two declared edges', async () => {
  const pkg = JSON.parse(
    await readFile(join(root, 'packages/core/dsh-invest-executor-clock/package.json'), 'utf8'),
  ) as Manifest;
  expect(pkg.exports?.['.']?.import).toBe('./src/index.ts');
  const allowed = new Set(['dsh-invest-executor-session-format', '@deepseek-ai/dsh-util-time']);
  for (const name of Object.keys(pkg.dependencies ?? {})) expect(allowed.has(name)).toBe(true);
  expect(pkg.peerDependencies ?? {}).toEqual({});
});

test('dsh-invest-executor exposes the contract-only subpath used by plan 14', async () => {
  const pkg = JSON.parse(
    await readFile(join(root, 'packages/core/dsh-invest-executor/package.json'), 'utf8'),
  ) as Manifest;
  expect(pkg.exports?.['./contract']?.import).toBe('./src/contract.ts');
  expect(pkg.exports?.['./contract']?.types).toBe('./src/contract.ts');
  await readFile(join(root, 'packages/core/dsh-invest-executor/src/contract.ts'), 'utf8');
});
