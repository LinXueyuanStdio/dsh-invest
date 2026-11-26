import { describe, expect, it, vi } from 'vitest';
import { projectDetail } from '../../../src/host/invest/detail.ts';
import type { DetailFacet } from '../../../src/shared/invest/manifest.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';

const facet = (overrides: Partial<DetailFacet> = {}): DetailFacet => ({
  caps: { sections: ['profile'] },
  accepts: () => true,
  profile: async (_q, port) => {
    await port.fetchJson('https://example.test/profile');
    return { ok: false, code: 'not-covered', message: 'x' };
  },
  ...overrides,
});

describe('projectDetail', () => {
  it('id/label/priority 与旧 provider 一致，方法通过 EgressPort 转发', async () => {
    const provider = projectDetail(sampleManifest(), facet());
    expect(provider.id).toBe('sse:detail');
    expect(provider.label).toEqual({ zh: '上交所 ETF', en: 'SSE ETFs' });
    expect(provider.priority).toBe(100);
    const fetchJson = vi.fn(async () => ({ status: 200, body: {} }));
    await provider.profile!({ venue: 'sse', ticker: '510050', locale: 'zh' }, {
      fetchJson,
      now: () => 1,
      warn: () => {},
    });
    expect(fetchJson).toHaveBeenCalledWith('https://example.test/profile');
  });

  it('读成功与可重试失败记到 hooks；not-covered 不记失败', async () => {
    const events: string[] = [];
    const hooks = {
      success: (venue: string) => { events.push(`ok:${venue}`); },
      failure: (venue: string) => { events.push(`fail:${venue}`); },
    };
    const ports = { fetchJson: async () => ({ status: 200, body: {} }), now: () => 1, warn: () => {} };
    const ok = projectDetail(sampleManifest(), facet({
      profile: async () => ({ ok: true, data: { title: 'x', sections: [] }, asOf: 1 }),
    }), hooks);
    await ok.profile!({ venue: 'sse', ticker: '510050', locale: 'zh' }, ports);
    const failing = projectDetail(sampleManifest(), facet({
      profile: async () => ({ ok: false, code: 'upstream-error', message: '429', retryable: true }),
    }), hooks);
    await failing.profile!({ venue: 'sse', ticker: '510050', locale: 'zh' }, ports);
    // 默认 facet 回 not-covered：调用方的问题，不记成 provider 的失败。
    const missing = projectDetail(sampleManifest(), facet(), hooks);
    await missing.profile!({ venue: 'sse', ticker: '510050', locale: 'zh' }, ports);
    expect(events).toEqual(['ok:sse', 'fail:sse']);
  });

  it('manifest 顶层 requiresApiKey 投影到 provider（detail-only 源没有市场可声明）', () => {
    const manifest = sampleManifest({
      markets: [],
      requiresApiKey: true,
      facets: { detail: facet() },
    });
    expect(projectDetail(manifest, manifest.facets.detail!).requiresApiKey).toBe(true);
    expect(projectDetail(sampleManifest(), facet()).requiresApiKey).toBeUndefined();
  });

    it('announcements 与 news 一样被投影，并走同一条 hooks 记录', async () => {
      const events: string[] = [];
      const hooks = {
        success: (venue: string) => { events.push(`ok:${venue}`); },
        failure: (venue: string) => { events.push(`fail:${venue}`); },
      };
      const provider = projectDetail(sampleManifest(), {
        caps: { sections: ['announcements'] },
        accepts: () => true,
        announcements: async (_q, port) => {
          await port.fetchJson('https://example.test/announcements');
          return { ok: true, data: { items: [] }, asOf: 1 };
        },
      }, hooks);
      expect(provider.announcements).toBeTypeOf('function');
      await provider.announcements!({ venue: 'sse', ticker: '510050', locale: 'zh' }, {
        fetchJson: async () => ({ status: 200, body: {} }),
        now: () => 1,
        warn: () => {},
      });
      expect(events).toEqual(['ok:sse']);
    });
  it('accepts 抛错按 false；只投影实现了的 section', () => {
    const provider = projectDetail(sampleManifest(), facet({ accepts: () => { throw new Error('boom'); } }));
    expect(provider.accepts({ venue: 'sse', ticker: '510050' })).toBe(false);
    expect(provider.news).toBeUndefined();
  });
});
