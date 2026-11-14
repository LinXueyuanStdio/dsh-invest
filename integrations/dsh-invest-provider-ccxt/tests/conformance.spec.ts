import { describe, it } from 'vitest';
import { describeVenue, type ExistingVenue } from 'dsh-invest/testing';
import type { CcxtExchangeInfo } from '../src/host/discovery.ts';
import { SOURCES, type CcxtSource } from '../src/shared/descriptor.ts';
import { ccxtLongTailManifests, ccxtManifests } from '../src/shared/manifest.ts';

/*
 * 每个 manifest 都跑一遍核心的一致性套件（`dsh-invest/testing`）。
 * 失败时用例名会指明是哪条不变量；新增 provider 时照抄这一份即可。
 *
 * 这里传的是**运行时真实参数**：curated 带发现后的 `execution`（adapter 的
 * `executorIds` 与 manifest 投影必须对得上），另加一条长尾，覆盖多市场。
 * 不传空构造，否则 V6（adapter 声明的执行器）会空转成永远绿。
 */

/** 发现阶段的假元数据；`marketTypes` 必须与 curated 的市场身份一致。 */
function fakeInfo(id: string, marketTypes: readonly string[]): CcxtExchangeInfo {
  return {
    id,
    timeframes: ['1m', '1h', '1d'],
    hasFetchOHLCV: true,
    sandbox: true,
    marketTypes,
    spot: marketTypes.includes('spot'),
    perp: marketTypes.some((marketType) => marketType !== 'spot'),
    has: {
      createOrder: true,
      cancelOrder: true,
      fetchBalance: true,
      fetchPositions: true,
      fetchOrders: true,
      fetchMyTrades: true,
      setLeverage: true,
      setMarginMode: true,
    },
    requiredCredentials: ['apiKey', 'secret'],
    rateLimitMs: 200,
    apiUrl: 'https://ccxt.test/api',
  };
}

const infos = new Map<string, CcxtExchangeInfo>(
  SOURCES.map((source: CcxtSource) => [source.id, fakeInfo(source.id, [source.market])]),
);
infos.set('mixed', fakeInfo('mixed', ['spot', 'linear-usdt']));

const manifests = [
  ...ccxtManifests(SOURCES, infos),
  ...ccxtLongTailManifests([infos.get('mixed')!]),
];

const existing: ExistingVenue[] = [];
for (const manifest of manifests) {
  // 用例是延后执行的：每次循环必须快照「此前已注册的」，否则所有 manifest 都会看到彼此。
  const known = [...existing];
  for (const check of describeVenue(manifest, { existing: known })) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
  existing.push({ id: manifest.id, markets: [] });
}
