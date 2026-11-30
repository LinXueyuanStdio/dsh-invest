import { describe, expect, it } from 'vitest';
import {
  createDeclarationRegistry,
  detailOf,
  summaryOf,
  type ScheduleDeclaration,
} from '../../src/host/declared.ts';

function declaration(overrides: Partial<ScheduleDeclaration> = {}): ScheduleDeclaration {
  return {
    id: 'core:catalog:refresh',
    owner: 'dsh-invest',
    title: { zh: '目录自动更新', en: 'Catalog refresh' },
    cadence: { zh: '每小时', en: 'Every hour' },
    status: () => 'active',
    nextAt: () => '2026-11-30T12:00:00.000Z',
    ...overrides,
  };
}

describe('声明注册表', () => {
  it('注册、列出、按身份撤销', () => {
    const registry = createDeclarationRegistry();
    const first = declaration();
    const dispose = registry.declare(first);
    expect(registry.list()).toEqual([first]);
    dispose();
    expect(registry.list()).toEqual([]);
    dispose();
    expect(registry.list()).toEqual([]);
    registry.dispose();
  });

  it('同 id 重复注册抛错', () => {
    const registry = createDeclarationRegistry();
    registry.declare(declaration());
    expect(() => registry.declare(declaration())).toThrow(/已经注册/);
    registry.dispose();
  });

  it('坏声明在注册时拒绝', () => {
    const registry = createDeclarationRegistry();
    expect(() => registry.declare(declaration({ id: '  ' }))).toThrow(/id/);
    expect(() => registry.declare(declaration({ title: { zh: '', en: 'x' } }))).toThrow(/title/);
    expect(() => registry.declare(declaration({ status: undefined as never }))).toThrow(/status/);
    registry.dispose();
  });

  it('撤销与清空都通知订阅者', () => {
    const registry = createDeclarationRegistry();
    let changes = 0;
    const unsubscribe = registry.subscribe(() => { changes += 1; });
    const dispose = registry.declare(declaration());
    expect(changes).toBe(1);
    dispose();
    expect(changes).toBe(2);
    registry.declare(declaration());
    registry.dispose();
    expect(registry.list()).toEqual([]);
    expect(changes).toBe(4);
    unsubscribe();
  });
});

describe('声明投影', () => {
  it('summary 带上状态、下次与子项数', () => {
    const summary = summaryOf(declaration({
      children: () => [{
        id: 'a',
        title: { zh: 'A', en: 'A' },
        status: 'active',
        nextAt: '2026-11-30T12:00:00.000Z',
      }],
      lastRun: () => ({ at: '2026-11-30T11:00:00.000Z', ok: true }),
    }));
    expect(summary).toMatchObject({
      id: 'core:catalog:refresh',
      owner: 'dsh-invest',
      status: 'active',
      nextAt: '2026-11-30T12:00:00.000Z',
      childrenCount: 1,
    });
    expect(summary.lastRun?.ok).toBe(true);
  });

  it('声明方法抛错时逐项降级，不带走列表', () => {
    const summary = summaryOf(declaration({
      status: () => { throw new Error('boom'); },
      nextAt: () => { throw new Error('boom'); },
    }));
    expect(summary.status).toBe('error');
    expect(summary.nextAt).toBeUndefined();
  });

  it('detail 展开子项；children 抛错时给出 error', () => {
    const ok = detailOf(declaration({
      children: () => [{
        id: 'a',
        title: { zh: 'A', en: 'A' },
        status: 'active',
      }],
    }));
    expect(ok.children).toHaveLength(1);
    expect(ok.error).toBeUndefined();

    const bad = detailOf(declaration({
      children: () => { throw new Error('no children'); },
    }));
    expect(bad.children).toEqual([]);
    expect(bad.error).toBe('no children');
  });

  it('状态取值不在集合里时按 error', () => {
    expect(summaryOf(declaration({ status: () => 'weird' as never })).status).toBe('error');
  });
});
