/**
 * venue 驱动注册表：`(venue, marketType) → driver`。
 *
 * 同一个键重复注册直接抛错——两个实现同时声称覆盖一格，任何选源结果都是猜的。
 *
 * @module dsh-invest/host/lake/venues/registry
 */

import type { BarSource } from './types.ts';

/** 驱动注册表。 */
export interface VenueRegistry {
  register(driver: BarSource): void;
  get(venue: string, marketType: string): BarSource | undefined;
  list(): readonly BarSource[];
}

/** 造一个空注册表。 */
export function createVenueRegistry(): VenueRegistry {
  const drivers: BarSource[] = [];
  const byKey = new Map<string, BarSource>();
  return {
    register(driver: BarSource): void {
      if (driver.id === '') throw new TypeError('lake: driver id 不能为空');
      if (driver.marketTypes.length === 0) throw new TypeError(`lake: driver ${driver.id} 没有 marketTypes`);
      if (driver.kinds.length === 0) throw new TypeError(`lake: driver ${driver.id} 没有 kinds`);
      for (const marketType of driver.marketTypes) {
        const key = `${driver.id}:${marketType}`;
        if (byKey.has(key)) throw new TypeError(`lake: driver 重复注册 ${key}`);
        byKey.set(key, driver);
      }
      drivers.push(driver);
    },
    get(venue: string, marketType: string): BarSource | undefined {
      return byKey.get(`${venue}:${marketType}`);
    },
    list(): readonly BarSource[] {
      return drivers;
    },
  };
}
