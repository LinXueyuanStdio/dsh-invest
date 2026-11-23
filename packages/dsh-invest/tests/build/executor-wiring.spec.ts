import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../../..');

/**
 * executor 运行时包：不进 workbench 的 bundle 行，也不许 provider 依赖内部实现。
 * `dsh-invest-executor-context` 不在表里 —— 它是执行会话里的一个页签插件（应用插件），
 * 与 asset / market 同级，不持有 clock/loop/持久化。
 */
const EXECUTOR_RUNTIME = [
  'dsh-invest-executor',
  'dsh-invest-executor-api',
  'dsh-invest-executor-bridge',
  'dsh-invest-executor-clock',
  'dsh-invest-executor-loop',
  'dsh-invest-executor-session',
  'dsh-invest-executor-session-format',
  'dsh-invest-executor-session-persistence',
  'dsh-invest-executor-session-persistence-jsonl',
  'dsh-invest-executor-session-projection',
  'dsh-invest-executor-session-title',
  'dsh-invest-executor-ticket',
  'dsh-invest-executor-action-ui',
  'dsh-invest-executor-session-ui',
];

/** provider 允许依赖的 executor 公开面：契约 + 它们自己的 ticket/UI 注册面。 */
const PROVIDER_EXECUTOR_IMPORTS = new Set([
  'dsh-invest-executor/contract',
  'dsh-invest-executor-ticket',
  'dsh-invest-executor-ui',
]);

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await filesUnder(path));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe('executor wiring guardrails', () => {
  it('keeps the executor runtime out of the workbench bundle rows', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'apps/dsh-invest-workbench/package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const patch = await readFile(join(root, 'apps/dsh-invest-workbench/cordis.patch.yml'), 'utf8');
    const executorContext = 'dsh-invest-executor-context';
    for (const name of Object.keys(pkg.dependencies)) {
      if (name === executorContext) continue;
      expect(name.startsWith('dsh-invest-executor')).toBe(false);
    }
    const declared = new Set(patch.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('name:')));
    for (const name of EXECUTOR_RUNTIME) expect(declared.has(`name: ${name}`)).toBe(false);
    expect(pkg.dependencies['dsh-invest']).toBe('workspace:^');
    expect(patch).toContain('name: dsh-invest');
  });

  it('does not create an executor-only integration package', async () => {
    const entries = await readdir(join(root, 'integrations'), { withFileTypes: true });
    expect(entries.filter((e) => e.isDirectory() && e.name.startsWith('dsh-invest-executor'))).toEqual([]);
  });

  it('lets providers import only the public executor contract, ticket and UI entrypoints', async () => {
    const integrations = join(root, 'integrations');
    for (const dir of await readdir(integrations, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      for (const file of await filesUnder(join(integrations, dir.name, 'src'))) {
        const text = await readFile(file, 'utf8');
        for (const match of text.matchAll(/from ['"](dsh-invest-executor[^'"]*)['"]/g)) {
          expect(PROVIDER_EXECUTOR_IMPORTS.has(match[1]!), `${file}: ${match[1]!}`).toBe(true);
        }
        expect(text, file).not.toMatch(/from ['"]dsh-invest\/src\//);
      }
    }
  });

  it('keeps packages/dsh-invest at its flat path', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8')) as { name: string };
    expect(pkg.name).toBe('dsh-invest');
    await expect(readFile(join(root, 'packages/core/dsh-invest/package.json'), 'utf8')).rejects.toThrow();
  });

  it('keeps workspace packages out of dependencies and keeps util-time as the one runtime edge', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8')) as {
      devDependencies: Record<string, string>;
      dependencies: Record<string, string>;
      files: string[];
    };
    expect(pkg.dependencies['@deepseek-ai/dsh-util-time']).toBe('0.2.2-rc.3');
    for (const name of EXECUTOR_RUNTIME) {
      expect(pkg.devDependencies[name]).toBe('workspace:*');
      expect(pkg.dependencies[name]).toBeUndefined();
    }
    expect(pkg.files).not.toContain('node_modules');
    const esbuild = await readFile(join(root, 'packages/dsh-invest/scripts/esbuild-config.mjs'), 'utf8');
    expect(esbuild).not.toContain('dsh-invest-executor');
  });

  it('keeps the clock and the loop in the host half and out of the runtime', async () => {
    const client = join(root, 'packages/dsh-invest/src/client');
    for (const file of await filesUnder(client)) {
      const text = await readFile(file, 'utf8');
      expect(text, file).not.toMatch(/from ['"]dsh-invest-executor-(clock|loop|session-persistence)/);
    }

    const host = join(root, 'packages/dsh-invest/src/host/trading');
    const runtime = await readFile(join(host, 'executor-session-runtime.ts'), 'utf8');
    expect(runtime).toContain("from 'dsh-invest-executor-clock'");
    expect(runtime).toContain("from 'dsh-invest-executor-loop'");
    expect(runtime).toContain('createClock(');
    expect(runtime).toContain('createExecutorLoop');
    expect(runtime).not.toContain('createExecutorClock');
    expect(runtime).not.toMatch(/\.pause\(|clock\.stop\(|clock\.start\(/);
    expect(runtime).not.toMatch(/\bBarInbox\b|createBarInbox|\.requestTick\(/);
    expect(runtime).not.toMatch(/\.pumpOne\(|\.claim\(|compose\.submit\(/);

    const compose = await readFile(join(host, 'executor-session-compose.ts'), 'utf8');
    expect(compose).toContain('createComposeExecutor');
    expect(compose).toContain('restoreInboxItems');
    expect(compose).toContain('handle.lastSeq');

    const adapter = await readFile(join(host, 'executor-adapter.ts'), 'utf8');
    expect(adapter).toContain('createExecutorWorker');
  });
});
