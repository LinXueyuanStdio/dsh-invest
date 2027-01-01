/**
 * canvas.* 宿主动作:与界面同一条编辑路径,工作区来自调用上下文。
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActionRegistry, InvestAction } from 'dsh-invest';
import { registerCanvasActions } from '../../src/host/actions.ts';
import { createCanvasStore } from '../../src/host/store.ts';

let workspace = '';
let actions: Map<string, InvestAction>;
let dispose: () => void;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'dsh-canvas-actions-'));
  actions = new Map();
  const registry = {
    register(action: InvestAction) {
      actions.set(action.name, action);
      return () => { actions.delete(action.name); };
    },
  } as unknown as ActionRegistry;
  dispose = registerCanvasActions(registry, { store: createCanvasStore(), env: () => undefined });
});

afterEach(async () => {
  dispose();
  await rm(workspace, { recursive: true, force: true });
});

async function run(name: string, args: unknown): Promise<Record<string, unknown>> {
  const action = actions.get(name);
  if (action === undefined) throw new Error(`没有注册动作 ${name}`);
  return await action.run(args, { cwd: workspace }) as Record<string, unknown>;
}

describe('canvas.* 动作', () => {
  it('注册了全部动作,撤销一次全摘掉', () => {
    expect([...actions.keys()].sort()).toEqual([
      'canvas.add_card',
      'canvas.apply_ops',
      'canvas.connect',
      'canvas.create',
      'canvas.delete',
      'canvas.disconnect',
      'canvas.get',
      'canvas.list',
      'canvas.move_card',
      'canvas.remove_card',
      'canvas.rename',
      'canvas.resize_card',
      'canvas.set_subscription',
      'canvas.update_card',
    ]);
    dispose();
    expect(actions.size).toBe(0);
  });

  it('create → add_card → connect → move/resize → set_subscription', async () => {
    const created = await run('canvas.create', { name: 'Logic' });
    const slug = created['canvasSlug'] as string;
    expect(slug).toBe('logic');

    const added = await run('canvas.add_card', {
      canvasSlug: slug,
      cardType: 'quote',
      x: 10,
      y: 20,
      subscription: { datasetId: 'sina:global', sceneId: 'market:global' },
    });
    expect((added['document'] as { cards: unknown[] }).cards).toHaveLength(1);

    const second = await run('canvas.add_card', { canvasSlug: slug, cardType: 'note', x: 300, y: 40 });
    const cardIds = (second['document'] as { cards: Array<{ cardId: string }> }).cards.map((one) => one.cardId);
    const connected = await run('canvas.connect', { canvasSlug: slug, fromCardId: cardIds[0], toCardId: cardIds[1], label: 'then' });
    expect((connected['document'] as { edges: Array<{ label?: string }> }).edges[0]?.label).toBe('then');

    const moved = await run('canvas.move_card', { canvasSlug: slug, cardId: cardIds[0], x: 64, y: 96 });
    const card = (moved['document'] as { cards: Array<{ cardId: string; x: number; y: number }> }).cards
      .find((one) => one.cardId === cardIds[0]);
    expect(card).toMatchObject({ x: 64, y: 96 });

    const resized = await run('canvas.resize_card', { canvasSlug: slug, cardId: cardIds[0], width: 10, height: 10 });
    const resizedCard = (resized['document'] as { cards: Array<{ cardId: string; width: number; height: number }> }).cards
      .find((one) => one.cardId === cardIds[0]);
    expect(resizedCard?.width).toBeGreaterThanOrEqual(240);
    expect(resizedCard?.height).toBeGreaterThanOrEqual(140);

    const subscribed = await run('canvas.set_subscription', {
      canvasSlug: slug,
      cardId: cardIds[0],
      subscription: { datasetId: 'eastmoney:hot-stocks', params: { limit: 5 } },
    });
    const subscribedCard = (subscribed['document'] as { cards: Array<{ cardId: string; subscription?: { datasetId: string } }> }).cards
      .find((one) => one.cardId === cardIds[0]);
    expect(subscribedCard?.subscription?.datasetId).toBe('eastmoney:hot-stocks');
  });

  it('apply_ops 一批只写一次盘,并回报变化摘要', async () => {
    const { canvasSlug: slug } = await run('canvas.create', { name: 'Batch' }) as { canvasSlug: string };
    const applied = await run('canvas.apply_ops', {
      canvasSlug: slug,
      operations: [
        { operationType: 'add_card', cardType: 'note', cardId: 'c-1', x: 0, y: 0 },
        { operationType: 'add_card', cardType: 'quote', cardId: 'c-2', x: 300, y: 0 },
        { operationType: 'connect', fromCardId: 'c-1', toCardId: 'c-2' },
        { operationType: 'set_subscription', cardId: 'c-2', subscription: { datasetId: 'sina:global' } },
      ],
    });
    expect((applied['document'] as { revision: number }).revision).toBe(2);
    expect((applied['document'] as { cards: unknown[] }).cards).toHaveLength(2);
    expect((applied['summary'] as { addedEdgeIds: string[] }).addedEdgeIds).toHaveLength(1);
    const read = await run('canvas.get', { canvasSlug: slug });
    expect((read['document'] as { edges: unknown[] }).edges).toHaveLength(1);
  });

  it('apply_ops 里任何一条失败都不写盘', async () => {
    const { canvasSlug: slug } = await run('canvas.create', { name: 'Atomic' }) as { canvasSlug: string };
    await run('canvas.add_card', { canvasSlug: slug, cardType: 'note', cardId: 'c-1' });
    const before = await run('canvas.get', { canvasSlug: slug });
    await expect(run('canvas.apply_ops', {
      canvasSlug: slug,
      operations: [
        { operationType: 'add_card', cardType: 'note' },
        { operationType: 'connect', fromCardId: 'c-1', toCardId: 'missing' },
      ],
    })).rejects.toMatchObject({ code: 'bad-args' });
    const after = await run('canvas.get', { canvasSlug: slug });
    expect((after['document'] as { revision: number }).revision)
      .toBe((before['document'] as { revision: number }).revision);
    expect((after['document'] as { cards: unknown[] }).cards).toHaveLength(1);
  });

  it('删卡连带删线;断线只删线', async () => {
    const { canvasSlug: slug } = await run('canvas.create', { name: 'x' }) as { canvasSlug: string };
    const first = await run('canvas.add_card', { canvasSlug: slug, cardType: 'note' });
    const second = await run('canvas.add_card', { canvasSlug: slug, cardType: 'note' });
    const ids = (second['document'] as { cards: Array<{ cardId: string }> }).cards.map((one) => one.cardId);
    const connected = await run('canvas.connect', { canvasSlug: slug, fromCardId: ids[0], toCardId: ids[1] });
    const edgeId = connected['edgeId'] as string;

    const disconnected = await run('canvas.disconnect', { canvasSlug: slug, edgeId: edgeId });
    expect((disconnected['document'] as { edges: unknown[] }).edges).toHaveLength(0);

    await run('canvas.connect', { canvasSlug: slug, fromCardId: ids[0], toCardId: ids[1] });
    const removed = await run('canvas.remove_card', { canvasSlug: slug, cardId: ids[0] });
    expect((removed['document'] as { edges: unknown[] }).edges).toHaveLength(0);
    expect((removed['removedEdges'] as string[]).length).toBe(1);
    expect((first['document'] as { cards: unknown[] }).cards).toHaveLength(1);
  });

  it('update_card 改标题 / 停用 / 层叠', async () => {
    const { canvasSlug: slug } = await run('canvas.create', { name: 'x' }) as { canvasSlug: string };
    const added = await run('canvas.add_card', { canvasSlug: slug, cardType: 'note' });
    const cardId = (added['card'] as { cardId: string }).cardId;
    const updated = await run('canvas.update_card', { canvasSlug: slug, cardId: cardId, title: '判断', enabled: false, zIndex: 9 });
    const card = (updated['document'] as { cards: Array<{ cardId: string; title?: string; enabled: boolean; zIndex: number }> }).cards[0];
    expect(card).toMatchObject({ title: '判断', enabled: false, zIndex: 9 });
    const cleared = await run('canvas.update_card', { canvasSlug: slug, cardId: cardId, title: null });
    expect((cleared['document'] as { cards: Array<{ title?: string }> }).cards[0]?.title).toBeUndefined();
  });

  it('改名的目录不变;删除移进 .trash;list 反映出来', async () => {
    const { canvasSlug: slug } = await run('canvas.create', { name: 'Old' }) as { canvasSlug: string };
    const renamed = await run('canvas.rename', { canvasSlug: slug, name: 'New' });
    expect((renamed['document'] as { name: string }).name).toBe('New');
    const list = await run('canvas.list', {});
    expect((list['canvases'] as Array<{ canvasSlug: string }>).map((one) => one.canvasSlug)).toEqual([slug]);
    await run('canvas.delete', { canvasSlug: slug });
    const after = await run('canvas.list', {});
    expect(after['canvases']).toEqual([]);
  });

  it('没有 cwd 与 env 时是 bad-args;自环连线也是', async () => {
    const action = actions.get('canvas.list')!;
    await expect(action.run({}, {})).rejects.toMatchObject({ code: 'bad-args' });

    const { canvasSlug: slug } = await run('canvas.create', { name: 'x' }) as { canvasSlug: string };
    const added = await run('canvas.add_card', { canvasSlug: slug, cardType: 'note' });
    const cardId = (added['card'] as { cardId: string }).cardId;
    await expect(run('canvas.connect', { canvasSlug: slug, fromCardId: cardId, toCardId: cardId }))
      .rejects.toMatchObject({ code: 'bad-args' });
  });

  it('读一份不存在的画布是 bad-args(对 agent 是「参数里那个 slug 不对」)', async () => {
    await expect(run('canvas.get', { canvasSlug: 'nope' })).rejects.toMatchObject({ code: 'bad-args' });
  });

  it('坏文件是 not-implemented,不是 bad-args(改参数没用)', async () => {
    const { canvasSlug: slug } = await run('canvas.create', { name: 'Broken' }) as { canvasSlug: string };
    const file = join(workspace, '.dsh', 'invest', 'canvas', slug, 'layout.json');
    await writeFile(file, '{ nope', 'utf8');
    await expect(run('canvas.get', { canvasSlug: slug })).rejects.toMatchObject({ code: 'not-implemented' });
    // 动作没有把原文件改掉。
    expect(await readFile(file, 'utf8')).toBe('{ nope');
  });
});
