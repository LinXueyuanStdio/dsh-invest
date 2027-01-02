/**
 * 落盘快照与 hub 的接线：同一个库文件跨两次 hub 实例（模拟进程重启），
 * 第二次上游失败时首个 sink 仍先拿到上一次成功投递的那一帧。
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

describe('hub × 快照的 dataset / scene 身份', () => {
  it('跨进程场景只回放相同版本、工作区和参数的旧值，恢复后写入新源', async () => {
    const file = join(dir, 'datasets.sqlite');
    const seed = fileURLToPath(new URL('./fixtures/seed-snapshot.ts', import.meta.url));
    execFileSync(process.execPath, [seed, file], { timeout: 5_000 });
    const offline = { ok: false as const, error: { code: 'rate-limited' as const, message: 'offline', retryable: true } };
    const params = { symbol: 'A', limit: 1 };
    let online = false;
    const snapshots = track(createDatasetSnapshotStore({ file }));
    const boot = (version: number) => track(createDatasetHub({
      reader: readerOf(offline), providerOf: () => undefined, snapshots, schedule,
      scenes: {
        has: () => true, version: () => version, floorMs: () => 5_000,
        read: async () => online ? { ok: true, source: 'demo:new', data: [99], asOf: 2_000 } : offline,
      },
    }));
    const collect = async (hub: ReturnType<typeof boot>, workspace: string, symbol: string) => {
      const events: Array<DatasetEvent | string> = [];
      const sub = await hub.subscribe('market:sample', { ...params, symbol }, workspace, {
        push: frame => { events.push(frame); return true; },
        error: failure => { events.push(failure.code); },
      }, 'scene');
      return { events, sub };
    };
    const upgraded = boot(3);
    expect((await collect(upgraded, 'work', 'A')).events).toEqual(['rate-limited']);
    upgraded.dispose();
    const hub = boot(2);
    expect((await collect(hub, 'other', 'A')).events).toEqual(['rate-limited']);
    expect((await collect(hub, 'work', 'B')).events).toEqual(['rate-limited']);
    const { events, sub } = await collect(hub, 'work', 'A');
    expect(events).toEqual([{ data: [42], source: 'demo:rows', stale: true, asOf: 1_000 }, 'rate-limited']);
    online = true;
    hub.refreshScenes({ scene: 'market:sample', workspace: 'work' });
    await Promise.resolve();
    const latest = { data: [99], source: 'demo:new', asOf: 2_000 };
    expect(events.at(-1)).toEqual(latest);
    hub.dispose();
    snapshots.dispose();
    const reopened = track(createDatasetSnapshotStore({ file }));
    expect(reopened.get(sub.key, 2)).toEqual({ ...latest, stale: true });
  });

  it('同名 dataset 与 scene 各回放自己那一帧', async () => {
    const file = join(dir, 'identity.sqlite');
    const sceneFrames: DatasetEvent[] = [];
    const datasetFrames: DatasetEvent[] = [];
    const scenePort = {
      has: (id: string) => id === 'market:global',
      version: () => 2,
      floorMs: () => 5_000,
      read: async () => ({ ok: true as const, data: { kind: 'scene' }, asOf: 2_000 }),
    };
    const firstStore = track(createDatasetSnapshotStore({ file, flushMs: 0 }));
    const firstHub = track(createDatasetHub({
      providerOf: () => provider,
      scenes: scenePort,
      reader: readerOf({ ok: true, data: { kind: 'dataset' }, asOf: 1_000 }),
      schedule,
      snapshots: firstStore,
    }));
    await firstHub.subscribe('market:global', {}, undefined, {
      push: (frame: DatasetEvent) => { datasetFrames.push(frame); return true; },
    });
    await firstHub.subscribe('market:global', {}, undefined, {
      push: (frame: DatasetEvent) => { sceneFrames.push(frame); return true; },
    }, 'scene');
    expect(datasetFrames[0]?.data).toEqual({ kind: 'dataset' });
    expect(sceneFrames[0]?.data).toEqual({ kind: 'scene' });
    firstHub.dispose();
    firstStore.flush();

    const secondStore = track(createDatasetSnapshotStore({ file }));
    const secondHub = track(createDatasetHub({
      providerOf: () => provider,
      scenes: scenePort,
      reader: readerOf({ ok: false, error: { code: 'rate-limited', message: 'slow', retryable: true } }),
      schedule,
      snapshots: secondStore,
    }));
    const replayedScene: DatasetEvent[] = [];
    const replayedDataset: DatasetEvent[] = [];
    await secondHub.subscribe('market:global', {}, undefined, {
      push: (frame: DatasetEvent) => { replayedScene.push(frame); return true; },
    }, 'scene');
    await secondHub.subscribe('market:global', {}, undefined, {
      push: (frame: DatasetEvent) => { replayedDataset.push(frame); return true; },
    });
    expect(replayedScene[0]).toEqual({ data: { kind: 'scene' }, asOf: 2_000, stale: true });
    expect(replayedDataset[0]).toEqual({ data: { kind: 'dataset' }, asOf: 1_000, stale: true });
  });
});
