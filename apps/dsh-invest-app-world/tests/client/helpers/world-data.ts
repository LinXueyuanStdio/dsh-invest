import { vi } from 'vitest';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { worldPayload } from './world-payloads.ts';

export * from './world-payloads.ts';

export interface WorldDataCall {
  readonly dataset: string;
  readonly params: Record<string, unknown>;
}

export interface WorldDataFake {
  readonly api: InvestDataApi;
  readonly calls: WorldDataCall[];
  readonly countOf: (dataset: string) => number;
  readonly lastParamsOf: (dataset: string) => Record<string, unknown> | undefined;
}

/**
 * 造一个数据面。`silent` 里列出的 dataset 不推帧（用于加载态测试）。
 */
export function worldData(silent: readonly string[] = []): WorldDataFake {
  const calls: WorldDataCall[] = [];
  const live = new Set<() => void>();
  const subscribe = (
    dataset: string,
    rawParams: unknown,
    onData: (event: { data: unknown; asOf: number }) => void,
    onError?: (error: unknown) => void,
    onStatus?: (status: string) => void,
  ) => {
    const params = typeof rawParams === 'object' && rawParams !== null
      ? rawParams as Record<string, unknown>
      : {};
    calls.push({ dataset, params });
    onStatus?.('live');
    const off = () => { live.delete(off); };
    live.add(off);
    if (silent.includes(dataset)) return off;
    const data = worldPayload(dataset, params);
    if (data === undefined) {
      onError?.({ code: 'not-covered', message: `no fixture for ${dataset}` });
      return off;
    }
    onData({ data, asOf: 1_790_000_000_000 });
    return off;
  };
  const api = {
    subscribe,
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
    scene: {
      subscribe,
      refresh: vi.fn(),
      peek: () => undefined,
    },
  } as unknown as InvestDataApi;
  return {
    api,
    calls,
    countOf: (dataset) => calls.filter((one) => one.dataset === dataset).length,
    lastParamsOf: (dataset) => [...calls].reverse().find((one) => one.dataset === dataset)?.params,
  };
}
