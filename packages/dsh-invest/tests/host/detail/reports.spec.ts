import { describe, expect, test, vi } from 'vitest';
import { detailReports } from '../../../src/host/detail/reports.ts';
import type { InvestDetailsCatalog } from '../../../src/shared/detail.ts';
import type { SceneReport } from '../../../src/shared/invest/scene.ts';
import type { ScenePlane, SceneSourceInput } from '../../../src/host/invest/scenes/arbiter.ts';

const catalog: Pick<InvestDetailsCatalog, 'list'> = {
  list: () => [
    { id: 'a:news', label: { zh: 'a', en: 'a' }, sections: ['news'], priority: 20 },
    { id: 'b:news', label: { zh: 'b', en: 'b' }, sections: ['news', 'announcements'], priority: 10 },
    { id: 'c:profile', label: { zh: 'c', en: 'c' }, sections: ['profile'], priority: 1 },
  ],
};

describe('detailReports', () => {
  test('三个 section 各一份；候选按 priority；profile 不在里面', () => {
    const report = vi.fn((plane: ScenePlane, sources: readonly SceneSourceInput[], _workspace?: string): SceneReport => ({
      id: plane.id,
      version: plane.version,
      title: plane.title!,
      next: sources[0]?.source ?? null,
      reason: null,
      candidates: sources.map((source) => ({
        source: source.source, weight: 0, n: 0, okRate: null, p50Ms: null,
        excluded: false, blocked: false, lastError: null, lastSampleAt: null,
      })),
    }));
    const reports = detailReports(catalog, { report }, '/ws/a');
    expect(reports.map((one) => one.id)).toEqual([
      'detail:news', 'detail:announcements', 'detail:depth',
    ]);
    expect(report).toHaveBeenCalledTimes(3);
    expect(report.mock.calls[0]?.[1].map((one) => one.source)).toEqual(['b:news', 'a:news']);
    expect(report.mock.calls[1]?.[1].map((one) => one.source)).toEqual(['b:news']);
    expect(report.mock.calls[2]?.[1]).toEqual([]);
    expect(report.mock.calls[0]?.[2]).toBe('/ws/a');
  });
});
