import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLakeRuntime } from '../../../src/host/lake/index.ts';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import { acquireWriterLock } from '../../../src/host/lake/lock.ts';

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

const http: FetchJson = async () => ({ status: 200, body: { symbols: [] } });

describe('lake runtime', () => {
  it('启动、读状态、停止后可再次抢锁', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-wire-'));
    const runtime = createLakeRuntime({ root, http, warn: () => {} });
    await runtime.start();
    expect(runtime.status().state).toBe('idle');
    const res = { statusCode: 0, body: '', setHeader() {}, end(body?: string) { res.body = body ?? ''; } };
    const handled = await runtime.handle({ method: 'GET', url: '/lake/status' }, res as never, '/lake/status');
    expect(handled).toBe(true);
    expect(JSON.parse(res.body).readOnly).toBe(false);
    await runtime.stop();
    const lock = await acquireWriterLock(root);
    expect(lock).toBeDefined();
    await lock?.release();
  });

  it('抢不到锁时只读且不抛', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-wire-'));
    const held = await acquireWriterLock(root);
    expect(held).toBeDefined();
    const runtime = createLakeRuntime({ root, http, warn: () => {} });
    await runtime.start();
    expect(runtime.status().readOnly).toBe(true);
    await runtime.stop();
    await held?.release();
  });
});
