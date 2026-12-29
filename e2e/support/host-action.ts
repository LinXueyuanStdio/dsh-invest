/** 通过本次隔离 DSH 写出的端点记录调用实际注册的宿主动作。 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';

interface Endpoint {
  readonly origin: string;
  readonly token: string;
  readonly workspace: string;
}

async function endpointOf(): Promise<Endpoint> {
  const home = process.env['DSH_E2E_HOME'];
  const workspace = process.env['DSH_E2E_WORKSPACE'];
  if (home === undefined || workspace === undefined) throw new Error('缺少 DSH_E2E_HOME / DSH_E2E_WORKSPACE');
  const dir = join(home, 'invest', 'hosts');
  const files = (await readdir(dir)).filter((file) => file.endsWith('.json'));
  for (const file of files) {
    const record = JSON.parse(await readFile(join(dir, file), 'utf8')) as Endpoint;
    if (record.workspace === workspace) return record;
  }
  throw new Error('没有找到当前工作区的 DSH 动作端点');
}

export async function hostAction(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const endpoint = await endpointOf();
  const response = await fetch(`${endpoint.origin}/dsh-invest/actions/${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-invest-token': endpoint.token },
    body: JSON.stringify({ args, cwd: endpoint.workspace }),
  });
  expect(response.status, name).toBe(200);
  return await response.json() as Record<string, unknown>;
}
