/**
 * `/provider-status` 的客户端读取（一处缓存，两处消费）。
 *
 * 插件详情页的徽章/分区与「设置 → 数据源」的管理板都要这份读数；各读一次是白白的
 * 重复，所以缓存按 **api 实例**分开、3 秒内复用（同一页里两个组件同时挂载只打一次）。
 *
 * @module dsh-invest/client/provider-status-hook
 */

import { useEffect, useState } from 'react';
import type { ProviderStatusApi } from './provider-status-api.ts';
import type { ProviderStatusEntry, ProviderStatusList } from '../shared/provider-status.ts';
import { describeError } from '../shared/errors.ts';

/** 三态读数。 */
export type StatusState =
  | { readonly state: 'unavailable' }
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly list: ProviderStatusList }
  | { readonly state: 'failed'; readonly message: string };

const CACHE_TTL_MS = 3_000;
/** 缓存按 api 实例分开：生产里壳只有一个，测试里每个用例各建一份。 */
let cached: { at: number; api: ProviderStatusApi; list: ProviderStatusList } | undefined;

/**
 * 一次状态读取（带短缓存）。
 * @param api - 状态客户端。
 * @returns 状态列表。
 */
export function readProviderStatus(api: ProviderStatusApi): Promise<ProviderStatusList> {
  const at = Date.now();
  if (cached !== undefined && cached.api === api && at - cached.at < CACHE_TTL_MS) {
    return Promise.resolve(cached.list);
  }
  return api.list().then((list) => {
    cached = { at: Date.now(), api, list };
    return list;
  });
}

/**
 * 订阅式读取。
 * @param api - 状态客户端；缺席时返回 `unavailable`（调用方据此画「读不到」而不是空）。
 * @returns 三态读数与一个重试入口（失败态要能原地重试，不要指望用户刷新页面）。
 */
export function useProviderStatus(api: ProviderStatusApi | undefined): {
  readonly status: StatusState;
  readonly reload: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<StatusState>(
    api === undefined ? { state: 'unavailable' } : { state: 'loading' },
  );
  useEffect(() => {
    if (api === undefined) {
      setStatus({ state: 'unavailable' });
      return undefined;
    }
    let live = true;
    setStatus({ state: 'loading' });
    void readProviderStatus(api).then(
      (list) => { if (live) setStatus({ state: 'ready', list }); },
      (error: unknown) => { if (live) setStatus({ state: 'failed', message: describeError(error) }); },
    );
    return () => { live = false; };
  }, [api, attempt]);
  return { status, reload: () => { setAttempt((count) => count + 1); } };
}

/**
 * 从读数里取某个包的条目。
 * @param status - 三态读数。
 * @param packageName - 包名。
 * @returns 条目；未就绪或没注册时 undefined。
 */
export function statusEntryOf(status: StatusState, packageName: string): ProviderStatusEntry | undefined {
  return status.state === 'ready'
    ? status.list.providers.find((one) => one.package === packageName)
    : undefined;
}
