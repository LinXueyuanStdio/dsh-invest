/** 测试用的可写源表；生产侧只有只读投影。 */
import type { InvestSourcesRegistry, SourceRegistration } from '../../src/host/sources/contracts.ts';
import { sourceInfoOf } from '../../src/host/sources/project.ts';
import type { PluginSourceInfo } from '../../src/shared/sources.ts';
import type { Venue } from '../../src/host/feed/venues.ts';

export interface TestSourcesRegistry extends InvestSourcesRegistry {
  register(source: SourceRegistration): () => void;
  signature(): string;
}

export function createTestSources(): TestSourcesRegistry {
  const entries = new Map<string, SourceRegistration>();
  let revision = 0;
  return {
    register(source) {
      const id = source.descriptor.id.trim();
      if (entries.has(id)) throw new Error(`数据源 ${id} 已经注册`);
      entries.set(id, source);
      revision += 1;
      return () => {
        if (entries.get(id) !== source) return;
        entries.delete(id);
        revision += 1;
      };
    },
    list(): readonly PluginSourceInfo[] {
      return [...entries.values()].map((one) => sourceInfoOf(one));
    },
    venues(): readonly Venue[] {
      return [...entries.values()].flatMap((one) => one.venue === undefined ? [] : [one.venue]);
    },
    signature: () => String(revision),
  };
}
