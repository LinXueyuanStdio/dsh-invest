/**
 * 详情实例的持久化：每个模板记住活动 tab，全局实例记住最后一只标的。
 *
 * 键全部走 localStorage；隐私模式/配额满时读写静默失败，界面退回默认值。
 *
 * @module dsh-invest/client/instrument/persistence
 */

import { isAssetClass } from '../../shared/market/ids.ts';
import type { InstrumentDetailPersistence, InstrumentDetailTarget } from './types.ts';

/** 最小存储面（测试注入内存实现）。 */
export interface DetailStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** 构造参数。 */
export interface DetailPersistenceOptions {
  /** 缺省用 `globalThis.localStorage`；传 null 关闭持久化。 */
  readonly storage?: DetailStorage | null;
  /** 键前缀；缺省 `dsh-invest:detail`。 */
  readonly prefix?: string;
}

const LAST_KEY = 'last';

function defaultStorage(): DetailStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * 造一个持久化面。
 * @param options - 存储与键前缀。
 * @returns 读写面；坏值一律当没有。
 */
export function createDetailPersistence(options: DetailPersistenceOptions = {}): InstrumentDetailPersistence {
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const prefix = options.prefix ?? 'dsh-invest:detail';

  const read = (key: string): string | undefined => {
    if (storage === null) return undefined;
    try {
      const value = storage.getItem(key);
      return value === null || value.trim() === '' ? undefined : value;
    } catch {
      return undefined;
    }
  };

  const write = (key: string, value: string): void => {
    if (storage === null) return;
    try {
      storage.setItem(key, value);
    } catch {
      // 隐私模式/配额:记不住就退回默认值,不影响页面。
    }
  };

  return {
    readTab(persistKey, templateId) {
      return read(`${prefix}:tab:${persistKey}:${templateId}`);
    },
    writeTab(persistKey, templateId, tabId) {
      if (tabId.trim() === '') return;
      write(`${prefix}:tab:${persistKey}:${templateId}`, tabId);
    },
    readLast() {
      const raw = read(`${prefix}:${LAST_KEY}`);
      if (raw === undefined) return undefined;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return undefined;
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined;
      const record = parsed as Record<string, unknown>;
      const instrumentId = stringField(record, 'instrumentId');
      const ticker = stringField(record, 'ticker');
      /* 旧记录没有 ticker：完全迁移后不再为它兜底，直接当成没有最后标的。 */
      if (instrumentId === undefined || ticker === undefined) return undefined;
      const venue = stringField(record, 'venue');
      const assetClass = record['assetClass'];
      const market = stringField(record, 'market');
      const provider = stringField(record, 'provider');
      const name = stringField(record, 'name');
      const code = stringField(record, 'code');
      return {
        instrumentId,
        ticker,
        ...(venue === undefined ? {} : { venue }),
        ...(isAssetClass(assetClass) ? { assetClass } : {}),
        ...(market === undefined ? {} : { market }),
        ...(provider === undefined ? {} : { provider }),
        ...(name === undefined ? {} : { name }),
        ...(code === undefined ? {} : { code }),
      };
    },
    writeLast(target: InstrumentDetailTarget) {
      write(`${prefix}:${LAST_KEY}`, JSON.stringify(target));
    },
  };
}
