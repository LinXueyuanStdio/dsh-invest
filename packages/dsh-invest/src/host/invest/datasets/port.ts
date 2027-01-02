import type { EgressPort } from '../../../shared/invest/manifest.ts';
import { FeedError, type FetchJson } from '../../feed/index.ts';

export interface DatasetPort extends EgressPort {
  /** 仅当本次读取的所有 HTTP 请求均被本地出站闸门拒绝时有值。 */
  readonly throttled?: FeedError;
}

/** 限流信息只属于这次读取，不能跨请求、跨工作区复用。 */
export function createDatasetPort(resolve: () => Promise<FetchJson>, signal?: AbortSignal): DatasetPort {
  let blocked: FeedError | undefined;
  let other = false;
  return {
    get throttled() { return other ? undefined : blocked; },
    async openTcp(host, port) {
      // 多个 dataset 可以共用同一条 TCP 会话，取消由 provider 按活跃消费者管理。
      const { openTcp } = await resolve();
      if (!openTcp) throw new Error('当前工作区没有 TCP 出站能力');
      return openTcp(host, port);
    },
    async fetchJson(url, init) {
      try {
        const fetchJson = await resolve();
        signal?.throwIfAborted();
        const response = await fetchJson(url, { ...init, signal });
        other = true;
        return response;
      } catch (error) {
        if (error instanceof FeedError && error.code === 'rate-limited') blocked = error;
        else other = true;
        throw error;
      }
    },
  };
}
