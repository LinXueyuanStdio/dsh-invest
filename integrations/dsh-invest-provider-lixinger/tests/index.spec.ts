/**
 * 插件入口：注册一份 dataset 与一张配置卡片；服务缺席/注册失败也不抛。
 *
 * @module tests/index
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, ProviderConfigBackend } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';
import {
  COMPANY_ANNOUNCEMENT_DATASET,
  COMPANY_DIVIDEND_DATASET,
  COMPANY_EQUITY_CHANGE_DATASET,
  COMPANY_PLEDGE_DATASET,
  COMPANY_FINANCIALS_DATASET,
  COMPANY_FUNDAMENTAL_DATASET,
  COMPANY_PROFILE_DATASET,
  FUND_DIVIDEND_DATASET,
  FUND_NET_VALUE_DATASET,
  FUND_PROFILE_DATASET,
  INDEX_CANDLESTICK_DATASET,
  INDEX_CONSTITUENTS_DATASET,
  INDEX_FUNDAMENTAL_DATASET,
  INDEX_PROFILE_DATASET,
  TRACKING_FUND_DATASET,
} from '../src/shared/dataset.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  // 降级路径本来就会告警；这里只静音，不断言文案。
  vi.spyOn(console, 'warn').mockImplementation(() => { /* 静音 */ });
});

/** 一个只记录注册的宿主替身。 */
function fakeCtx(options: { providerConfig?: boolean } = {}) {
  const datasets: DatasetProvider[] = [];
  const backends: ProviderConfigBackend[] = [];
  const disposers: Array<() => void> = [];
  const invest = {
    provideDatasets: (providers: readonly DatasetProvider[]) => {
      datasets.push(...providers);
      const dispose = () => {
        for (const provider of providers) {
          const index = datasets.indexOf(provider);
          if (index >= 0) datasets.splice(index, 1);
        }
      };
      return dispose;
    },
    credentials: { resolve: async () => undefined },
    ...(options.providerConfig === false
      ? {}
      : {
          provideProviderConfig: (backend: ProviderConfigBackend) => {
            backends.push(backend);
            return () => {
              const index = backends.indexOf(backend);
              if (index >= 0) backends.splice(index, 1);
            };
          },
        }),
  };
  const ctx = {
    invest,
    effect: (fn: () => (() => void) | void) => {
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
  };
  return { ctx, datasets, backends, disposers };
}

describe('apply', () => {
  it('插件名是包名，静态 inject 只有 invest', () => {
    expect(name).toBe('dsh-invest-provider-lixinger');
    expect(inject).toEqual(['invest']);
  });

  it('注册一份 dataset（带 plugin 归属）与一张配置卡片', () => {
    const { ctx, datasets, backends } = fakeCtx();
    apply(ctx as never);

    expect(datasets.map((one) => one.id)).toEqual([
      TRACKING_FUND_DATASET,
      INDEX_FUNDAMENTAL_DATASET,
      INDEX_CONSTITUENTS_DATASET,
      INDEX_PROFILE_DATASET,
      COMPANY_FUNDAMENTAL_DATASET,
      COMPANY_FINANCIALS_DATASET,
      COMPANY_PROFILE_DATASET,
      COMPANY_DIVIDEND_DATASET,
      COMPANY_EQUITY_CHANGE_DATASET,
      COMPANY_PLEDGE_DATASET,
      COMPANY_ANNOUNCEMENT_DATASET,
      INDEX_CANDLESTICK_DATASET,
      FUND_PROFILE_DATASET,
      FUND_NET_VALUE_DATASET,
      FUND_DIVIDEND_DATASET,
    ]);
    expect(datasets[0]?.plugin).toBe('dsh-invest-provider-lixinger');
    expect(backends.map((one) => one.id)).toEqual(['lixinger']);
  });

  it('撤销后两处注册都撤掉', () => {
    const { ctx, datasets, backends, disposers } = fakeCtx();
    apply(ctx as never);
    expect(datasets).toHaveLength(15);
    expect(backends).toHaveLength(1);

    for (const dispose of disposers) dispose();
    expect(datasets).toHaveLength(0);
    expect(backends).toHaveLength(0);
  });

  it('宿主没有配置面时只少一张卡片，dataset 照旧注册', () => {
    const { ctx, datasets, backends } = fakeCtx({ providerConfig: false });
    expect(() => apply(ctx as never)).not.toThrow();
    expect(datasets).toHaveLength(15);
    expect(backends).toHaveLength(0);
  });
});
