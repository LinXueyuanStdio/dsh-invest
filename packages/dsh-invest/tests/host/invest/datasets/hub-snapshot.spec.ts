/**
 * 落盘快照与 hub 的接线：同一个库文件跨两次 hub 实例（模拟进程重启），
 * 第二次上游失败时首个 sink 仍先拿到上一次成功投递的那一帧。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatasetHub } from '../../../../src/host/invest/datasets/hub.ts';
import type { DatasetReader, DatasetReadResult } from '../../../../src/host/invest/datasets/read.ts';
import { createDatasetSnapshotStore } from '../../../../src/host/invest/datasets/snapshot-store.ts';
import type { DatasetEvent, DatasetProvider } from '../../../../src/shared/invest/dataset.ts';

const schedule = (fn: () => void, ms: number): (() => void) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

const provider: DatasetProvider = {
  id: 'demo:rows',
  title: { zh: 'demo', en: 'demo' },
  read: async () => ({}),
};

function readerOf(result: DatasetReadResult): DatasetReader {
  return {
    read: async () => result,
    invalidate: () => {},
    stats: () => ({ entries: 0, bytes: 0, inFlight: 0, failures: 0, cacheHits: 0, cacheMisses: 0 }),
    dispose: () => {},
  };
}

let dir = '';
const opened: Array<{ dispose(): void }> = [];

function track<T extends { dispose(): void }>(value: T): T {
  opened.push(value);
  return value;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-invest-hub-snapshot-'));
});

afterEach(() => {
  for (const value of opened.splice(0)) value.dispose();
  rmSync(dir, { recursive: true, force: true });
});

describe('hub × 落盘快照', () => {
  it('重启后上游失败，首个 sink 仍先拿到旧帧', async () => {
    const file = join(dir, 'datasets.sqlite');
    const firstFrames: DatasetEvent[] = [];
    const firstStore = track(createDatasetSnapshotStore({ file, flushMs: 0 }));
    const firstHub = track(createDatasetHub({
      providerOf: () => provider,
      reader: readerOf({ ok: true, data: { rows: [1, 2] }, asOf: 1_000 }),
      schedule,
      snapshots: firstStore,
    }));
    const first = await firstHub.subscribe('demo:rows', {}, undefined, {
      push: (frame: DatasetEvent) => { firstFrames.push(frame); return true; },
    });
    expect(firstFrames[0]?.data).toEqual({ rows: [1, 2] });
    first.stop();
    await new Promise((resolve) => { setTimeout(resolve, 5); });

    const frames: DatasetEvent[] = [];
    const errors: Array<{ code: string; message: string }> = [];
    const secondStore = track(createDatasetSnapshotStore({ file }));
    const secondHub = track(createDatasetHub({
      providerOf: () => provider,
      reader: readerOf({ ok: false, error: { code: 'rate-limited', message: 'slow down', retryable: true } }),
      schedule,
      snapshots: secondStore,
    }));
    await secondHub.subscribe('demo:rows', {}, undefined, {
      push: (frame: DatasetEvent) => { frames.push(frame); return true; },
      error: (failure: { code: string; message: string }) => { errors.push(failure); },
    });
    await new Promise((resolve) => { setTimeout(resolve, 5); });

    expect(frames[0]).toEqual({ data: { rows: [1, 2] }, asOf: 1_000, stale: true });
    expect(errors[0]?.code).toBe('rate-limited');
  });
});
