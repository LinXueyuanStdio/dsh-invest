import { describe, expect, it } from 'vitest';
import { catalogScheduleDeclaration } from '../../src/host/catalog/schedule.ts';
import type { CatalogService } from '../../src/host/catalog/service.ts';
import type { CatalogSlotState } from '../../src/shared/invest/catalog.ts';

function slot(overrides: Partial<CatalogSlotState>): CatalogSlotState {
  return {
    id: 'sse:equity',
    venue: 'sse',
    market: 'equity',
    generation: 1,
    source: 'test',
    contributors: [],
    asOf: 1,
    indexedAt: 1,
    rows: 10,
    bytes: 1,
    digest: 'x',
    state: 'active',
    stale: false,
    missing: [],
    ...overrides,
  };
}

function catalogOf(slots: readonly CatalogSlotState[], available = true): CatalogService {
  return {
    available: () => available,
    slots: () => slots,
  } as unknown as CatalogService;
}

describe('catalog 的内置任务声明', () => {
  it('以最早的下次刷新为 nextAt，并展开每个 slot', () => {
    const declaration = catalogScheduleDeclaration(catalogOf([
      slot({ id: 'sse:equity', nextRefreshAt: Date.parse('2026-11-30T02:00:00Z'), indexedAt: Date.parse('2026-11-30T01:00:00Z') }),
      slot({ id: 'sse:etf', venue: 'sse', market: 'etf', nextRefreshAt: Date.parse('2026-11-30T01:30:00Z') }),
    ]));
    expect(declaration.id).toBe('core:catalog:refresh');
    expect(declaration.status()).toBe('active');
    expect(declaration.nextAt()).toBe('2026-11-30T01:30:00.000Z');
    expect(declaration.lastRun?.()?.at).toBe('2026-11-30T01:00:00.000Z');
    const children = declaration.children?.() ?? [];
    expect(children.map((child) => child.id)).toEqual(['sse:equity', 'sse:etf']);
    expect(children[0]?.detail).toEqual({ zh: '10 行', en: '10 rows' });
  });

  it('有失败 slot 时聚合状态为 error，子项单独标 error', () => {
    const declaration = catalogScheduleDeclaration(catalogOf([
      slot({ id: 'a', state: 'failed', lastError: { code: 'upstream-error', message: 'boom', at: 1 } }),
      slot({ id: 'b' }),
    ]));
    expect(declaration.status()).toBe('error');
    const children = declaration.children?.() ?? [];
    expect(children[0]?.status).toBe('error');
    expect(children[0]?.lastRun?.error).toBe('boom');
    expect(children[1]?.status).toBe('active');
  });

  it('存储不可用时 status 为 disabled', () => {
    const declaration = catalogScheduleDeclaration(catalogOf([], false));
    expect(declaration.status()).toBe('disabled');
    expect(declaration.nextAt()).toBeUndefined();
  });
});
