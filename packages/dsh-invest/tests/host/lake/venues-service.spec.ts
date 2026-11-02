import { describe, expect, it, vi } from 'vitest';
import type { FetchJson } from '../../../src/host/feed/index.ts';
import { createVenueRegistry } from '../../../src/host/lake/venues/registry.ts';
import { createLakeVenueService } from '../../../src/host/lake/venues/service.ts';
import type { BarRequest, BarSource } from '../../../src/host/lake/venues/types.ts';
import { fakeBars } from './helpers.ts';

const request: BarRequest = {
  venue: 'binance',
  marketType: 'usdm',
  symbol: 'BTCUSDT',
  kind: 'trade',
  tf: '5m',
  from: 0,
  to: 60_000,
  limit: 1,
};

/** 工厂返回的驱动真正用到工厂拿到的出站面,才能验证晚绑定。 */
function httpDriver(id: string, marketTypes: readonly string[]): (http: FetchJson) => BarSource {
  return (http) => ({
    ...fakeBars(id, marketTypes),
    fetchBars: async () => {
      await http('https://example.test/bars');
      return { records: [] };
    },
  });
}

describe('investLakeVenues 临时兼容层', () => {
  it('每次注册只调用一次工厂，注册表拿到的是带 bars 的 VenueDriver 外壳', () => {
    const registry = createVenueRegistry();
    const service = createLakeVenueService(registry, () => undefined);
    const bars = fakeBars('binance', ['usdm']);
    const factory = vi.fn(() => bars);
    service.register(factory);

    expect(factory).toHaveBeenCalledTimes(1);
    const driver = registry.get('binance', 'usdm');
    expect(driver).toMatchObject({ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'] });
    expect(driver?.bars).toBe(bars);
  });

  it('list() 映射回 BarSource[]', () => {
    const registry = createVenueRegistry();
    const service = createLakeVenueService(registry, () => undefined);
    const bars = fakeBars('binance', ['usdm']);
    service.register(() => bars);

    expect(service.list()).toEqual([bars]);
  });

  it('disposer 撤销注册，重复调用安全', () => {
    const registry = createVenueRegistry();
    const service = createLakeVenueService(registry, () => undefined);
    service.register(() => fakeBars('binance', ['usdm']));
    const dispose = service.register(() => fakeBars('gate', ['spot']));

    dispose();
    expect(registry.get('gate', 'spot')).toBeUndefined();
    expect(service.list().map((driver) => driver.id)).toEqual(['binance']);
    expect(() => dispose()).not.toThrow();
  });

  it('出站面尚未就绪时，驱动取数 reject 并带上原因', async () => {
    const registry = createVenueRegistry();
    const service = createLakeVenueService(registry, () => undefined);
    service.register(httpDriver('binance', ['usdm']));

    const driver = registry.get('binance', 'usdm');
    expect(driver).toBeDefined();
    await expect(driver!.bars.fetchBars(request)).rejects.toThrow('lake: 出站面尚未就绪');
  });
});
