/**
 * provider 状态投影：把「谁在运行、配好了没有」拼成一份只读表。
 *
 * 数据只有两个来源，都是注册面上已有的：`venues()`（manifest 的 `plugin` 归属）
 * 与 provider 配置后端（`plugin` + `read()` 的 `configured`）。不猜启用状态 ——
 * 停用的 provider 不会注册，缺席就是缺席。
 *
 * @module dsh-invest/host/invest/provider-status
 */

import type { ProviderConfigBackend } from '../../shared/provider-config.ts';
import type { ProviderStatusEntry, ProviderStatusList } from '../../shared/provider-status.ts';
import type { VenueInfo } from '../../shared/invest/projection.ts';
import { projectProviderConfig } from './provider-config-routes.ts';

/** 投影入参。 */
export interface ProviderStatusInput {
  /** 当前注册的 venue 投影（带 `plugin` 归属）。 */
  readonly venues: readonly VenueInfo[];
  /** 当前注册的配置后端（带 `plugin` 归属）。 */
  readonly backends: readonly ProviderConfigBackend[];
  /** 配置注册表的 revision（诊断用）。 */
  readonly revision: number;
}

/** 一个包在投影过程中攒下的账。 */
interface Accumulator {
  venues: string[];
  configs: string[];
  configured: boolean;
  writable: boolean;
}

/**
 * 拼一份 provider 状态表。
 *
 * 同一份 `read()` 的失败只进 `errors`，不让整张表消失 —— 与 `/provider-config`
 * 同一条纪律：一个源读不出来，用户仍然要看得到其它源。
 * @param input - 当前的 venue 投影与配置后端。
 * @returns 按包名排序的状态表；读失败的后端单独列出。
 */
export async function projectProviderStatus(input: ProviderStatusInput): Promise<ProviderStatusList> {
  const byPackage = new Map<string, Accumulator>();
  const errors: Array<{ id: string; message: string }> = [];
  const bucket = (name: string): Accumulator => {
    const existing = byPackage.get(name);
    if (existing !== undefined) return existing;
    const created: Accumulator = { venues: [], configs: [], configured: false, writable: false };
    byPackage.set(name, created);
    return created;
  };

  for (const venue of input.venues) {
    if (venue.plugin === undefined) continue;
    bucket(venue.plugin).venues.push(venue.id);
  }

  for (const backend of input.backends) {
    if (backend.plugin === undefined) continue;
    const entry = bucket(backend.plugin);
    entry.configs.push(backend.id);
    try {
      const view = await projectProviderConfig(backend);
      entry.configured = entry.configured || view.configured;
      entry.writable = view.writable;
    } catch (error) {
      errors.push({ id: backend.id, message: error instanceof Error ? error.message : String(error) });
      // 读不出来的配置项不算「全部可写」：界面不该给一个存不进去的 Save。
      entry.writable = false;
    }
  }

  const providers: ProviderStatusEntry[] = [...byPackage.entries()]
    .map(([name, entry]) => ({
      package: name,
      venues: [...entry.venues].sort(),
      configs: [...entry.configs].sort(),
      configured: entry.configured,
      writable: entry.configs.length > 0 && entry.writable,
    }))
    .sort((left, right) => left.package.localeCompare(right.package));

  return { revision: input.revision, providers, errors };
}
