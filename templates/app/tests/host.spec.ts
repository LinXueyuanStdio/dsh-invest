import { expect, it, vi } from 'vitest';
import type { InvestSeam } from 'dsh-invest';
import { apply, name } from '../src/index.ts';
import { sceneId, sourceId } from '../src/shared/sentiment.ts';

it('注册场景并校验读数，卸载时先撤销绑定', () => {
  const cleanup: string[] = [];
  const provideScene = vi.fn((_scene: Parameters<InvestSeam['provideScene']>[0]) => () => cleanup.push('scene'));
  const provideSceneBinding = vi.fn(() => () => cleanup.push('binding'));
  let dispose: (() => void) | void;
  apply({ inject: (_deps, attach) => { dispose = attach({ get: () => ({ provideScene, provideSceneBinding }) }); } });
  const scene = provideScene.mock.calls[0]![0];
  expect(scene.id).toBe(sceneId);
  expect(provideSceneBinding).toHaveBeenCalledWith({ scene: sceneId, sceneVersion: scene.version, source: sourceId, plugin: name });
  const zero = { date: '2026-01-01', value: 0, classification: 'Extreme Fear' };
  expect(scene.validate({ points: [] })).toBe(true);
  expect(scene.validate({ points: [zero] })).toBe(true);
  for (const data of [{}, { points: [zero, zero] }, { points: [{ ...zero, value: 101 }] }]) {
    expect(scene.validate(data)).not.toBe(true);
  }
  dispose!();
  expect(cleanup).toEqual(['binding', 'scene']);
});

it('绑定被拒绝时回滚本次注册', () => {
  const off = vi.fn();
  const service = { provideScene: () => off, provideSceneBinding: () => { throw new Error('duplicate'); } };
  expect(() => apply({ inject: (_deps, attach) => attach({ get: () => service }) })).toThrow('duplicate');
  expect(off).toHaveBeenCalledOnce();
});
