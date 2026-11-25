/**
 * 工作区凭据层：设置文件 > 工作区 .env；不碰全局域。
 */

import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createWorkspaceCredentials,
  maskWorkspaceSecret,
  workspaceSecretsPath,
} from '../../../src/host/trading/workspace-credentials.ts';

let root = '';

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-workspace-credentials-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('createWorkspaceCredentials', () => {
  it('工作区设置优先于工作区 .env；撤掉设置后露出 .env', async () => {
    await writeFile(join(root, '.env'), 'DEMO_TOKEN=from-env\n', 'utf8');
    const layer = createWorkspaceCredentials(() => root);
    expect(await layer.resolve('DEMO_TOKEN')).toEqual({ value: 'from-env', source: 'workspace-env' });

    await layer.set('DEMO_TOKEN', 'from-settings');
    expect(await layer.resolve('DEMO_TOKEN')).toEqual({ value: 'from-settings', source: 'workspace' });
    expect(JSON.parse(await readFile(workspaceSecretsPath(root), 'utf8'))).toMatchObject({
      version: 1,
      refs: { DEMO_TOKEN: 'from-settings' },
    });
    const mode = (await stat(workspaceSecretsPath(root))).mode & 0o777;
    expect(mode).toBe(0o600);

    await layer.unset('DEMO_TOKEN');
    expect(await layer.resolve('DEMO_TOKEN')).toEqual({ value: 'from-env', source: 'workspace-env' });
  });

  it('没有工作区根时什么都不读、写是 no-op', async () => {
    const layer = createWorkspaceCredentials(() => undefined);
    expect(await layer.resolve('DEMO_TOKEN')).toBeUndefined();
    await expect(layer.set('DEMO_TOKEN', 'x')).resolves.toBeUndefined();
    await expect(layer.unset('DEMO_TOKEN')).resolves.toBeUndefined();
  });

  it('掩码只留末四位，短值全掩', () => {
    expect(maskWorkspaceSecret('1234567890')).toBe('••••7890');
    expect(maskWorkspaceSecret('short')).toBe('••••');
  });
});
