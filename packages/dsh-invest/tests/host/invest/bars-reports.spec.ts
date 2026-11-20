import { describe, expect, test, vi } from 'vitest';
import { barsReports } from '../../../src/host/invest/bars-reports.ts';
import type { InvestDirectory } from '../../../src/host/invest/directory.ts';
import type { Venue } from '../../../src/host/feed/index.ts';
import type { SceneReport } from '../../../src/shared/invest/scene.ts';
import type { ScenePlane, SceneSourceInput } from '../../../src/host/invest/scenes/arbiter.ts';

function venue(id: string, history: boolean): Venue {
  return {
    id,
    provider: id,
    timeframes: history ? ['D'] : [],
    maxLimit: 100,
    notCoveredStatus: [],
    ...(history ? { caps: { history: { markets: ['stock'], timeframes: ['1d'] } } } : {}),
  } as unknown as Venue;
}

describe('barsReports', () => {
  test('候选是提供 history 的 venue；没有上下文的 next 由仲裁器给', () => {
    const directory = {
      venues: () => [venue('a', true), venue('b', false), venue('c', true)],
    } as unknown as Pick<InvestDirectory, 'venues'>;
    const report = vi.fn((plane: ScenePlane, sources: readonly SceneSourceInput[], workspace?: string): SceneReport => ({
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
    const reports = barsReports(directory, { report }, '/ws/a');
    expect(reports).toHaveLength(1);
    expect(reports[0]?.id).toBe('bars:history');
    expect(report.mock.calls[0]?.[1].map((one) => one.source)).toEqual(['a', 'c']);
    expect(report.mock.calls[0]?.[2]).toBe('/ws/a');
  });
});
