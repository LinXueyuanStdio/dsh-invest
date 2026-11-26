/**
 * 浏览器侧 dataset 数据面(`ctx.invest.data`)。
 *
 * 这一层**只有推送**:`subscribe` / `refresh` / `peek` / `status`。刻意没有 `read`,
 * 与 [`dataset-store.ts`](./dataset-store.ts) 同一条理由 —— 一旦暴露一次性读取,
 * 卡片就会在「等推送」与「自己拉一次」之间分叉,前端轮询会以第二种形态长回来,
 * 随之而来的是第二套缓存与第二套重试。宿主侧的读路径(读缓存/单飞/轮询)只服务
 * WS Hub,不经过这里。
 *
 * 参数归一(R7):缺省 / `null` 与 `{}` 是同一份身份。store 自己也会归一,但入口
 * 先折成 `{}`,订阅帧与 key 才都认这一份。
 *
 * @module dsh-invest/client/data-api
 */

import type { DatasetEvent } from '../shared/invest/dataset.ts';
import type {
  DatasetDataHandler,
  DatasetErrorHandler,
  StreamStatus,
} from './stream-types.ts';
import type { DatasetStore } from './dataset-store.ts';

/**
 * 页面级 dataset 订阅面。
 *
 * 形状是**四个方法**,不是 store 的别名:卡片只需要「订阅/刷新/旧值/页面状态」,
 * 可见性与 teardown 归装配方(`index.ts` 的 `apply`)。子插件拿到的是一个门面,
 * 而不是能停掉整页推送的账本。
 */
export interface InvestDataApi {
  /**
   * 订阅一份 dataset;返回退订(幂等)。
   * @param dataset - `<plugin>:<local>` 形状的 dataset id。
   * @param params - 参数;缺省 / null 与 `{}` 同一份身份。
   * @param onData - 每帧数据;`stale` 表示上游这次没刷新成功。
   * @param onError - 宿主拒绝这条订阅时调用。
   * @param onStatus - 这条 dataset 订阅的状态变化;注册时立即回调一次。
   * @returns 退订函数。
   */
  subscribe(
    dataset: string,
    params: unknown,
    onData: DatasetDataHandler,
    onError?: DatasetErrorHandler,
    onStatus?: (status: StreamStatus) => void,
  ): () => void;
  /** 让宿主重读一次这份 dataset;没有活跃订阅时什么也不做。 */
  refresh(dataset: string, params?: unknown): void;
  /** 这份身份最后收到的一帧(`lastTtlMs` 内);没有则 undefined。 */
  peek(dataset: string, params?: unknown): DatasetEvent | undefined;
  /** 页面/market 连接状态;dataset 订阅自己的状态在 `subscribe` 的 `onStatus` 上。 */
  status(): StreamStatus;
}

/**
 * 造数据面。
 * @param options - 页面唯一的 dataset 账本(refcount/宽限/旧值都在它那里)。
 * @returns 数据面。
 */
export function createInvestDataApi(options: {
  readonly store: DatasetStore;
}): InvestDataApi {
  const store = options.store;
  /**
   * R7:缺省 / `null` 与 `{}` 同一份身份。
   * @param params - 调用方给的参数。
   * @returns 可送进 store 的参数。
   */
  const paramsOf = (params: unknown): unknown => (params === undefined || params === null ? {} : params);

  return {
    subscribe: (dataset, params, onData, onError, onStatus) =>
      store.subscribe(dataset, paramsOf(params), onData, onError, onStatus),
    refresh: (dataset, params) => { store.refresh(dataset, paramsOf(params)); },
    peek: (dataset, params) => store.peek(dataset, paramsOf(params)),
    status: () => store.status(),
  };
}
