/**
 * dataset kind：把「一份 dataset + 参数」接到 DatasetHub，并按订阅者的版本投影。
 *
 * 版本的分工（D-54）：
 *  · `read`/`subscribe` 永远返回 provider 的 `current` 形状；
 *  · **当前版**在 publish 前用 `versions[current].schema` 校验一次（一份上游只验一次）；
 *  · 订阅者要旧版本时，用 `project` 投影，再用**目标版本**的 schema 复验 —— 投影错
 *    只坏那一条订阅，不污染同一份数据的其他订阅者。
 *
 * 身份的键是 `datasetTopicKey(workspace, dataset, params)`，**不含版本**：v1 与 v2
 * 的订阅共用一次上游读。
 *
 * @module dsh-invest/host/mux/kinds/dataset
 */

import {
  DATASET_FLOOR_MS,
  datasetTopicKey,
  type DatasetEvent,
  type DatasetProvider,
} from '../../../shared/invest/dataset.ts';
import type { DatasetHub } from '../../invest/datasets/hub.ts';
import { declaredVersions, validatePayload } from '../../invest/datasets/schema.ts';
import { isSceneId } from '../../../shared/invest/scene.ts';
import type { SceneReadPort } from '../../invest/scenes/port.ts';
import type { TopicSink } from '../../invest/hub/topics.ts';
import type { MuxPlanner } from '../broker.ts';
import type { MuxSink } from '../server.ts';

/** 构造参数。 */
export interface DatasetPlannerOptions {
  readonly hub: DatasetHub;
  /** 按 id 取 provider；被撤销后返回 undefined。 */
  readonly providerOf: (id: string) => DatasetProvider | undefined;
  /** 场景读端口：provider 表里没有的 id 交给它判是不是场景。 */
  readonly scenes?: Pick<SceneReadPort, 'has' | 'floorMs'>;
  readonly workspaceOf?: (sessionId?: string) => Promise<string | undefined> | string | undefined;
}

/** 归一后的 key。 */
interface DatasetKey {
  readonly dataset: string;
  readonly params?: Record<string, unknown>;
}

/** 一个 `bad-args` 错误。 */
function badArgs(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

/**
 * 归一并校验 key。
 * @param raw - 客户端给的原始值。
 * @returns `{ dataset, params? }`。
 */
export function normalizeDatasetKey(raw: unknown): DatasetKey {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) badArgs('key 必须是对象');
  const row = raw as Record<string, unknown>;
  const dataset = row['dataset'];
  /*
   * key 是「主题 id」：dataset id 或场景 id。场景是虚拟 dataset，客户端直接发它，
   * 而场景 id 允许多一段平面（`home:ranking:<id>`、`bars:history:stock:cn`）。
   * 只认 dataset 形状会把它们打成 bad-args；isSceneId 的字符集与 dataset id 相同，
   * 只是多允许冒号后的平面段。
   */
  if (typeof dataset !== 'string' || !isSceneId(dataset)) {
    badArgs('dataset / 场景 id 需要 <plugin>:<local> 形状的 id');
  }
  const params = row['params'];
  if (params !== undefined && (typeof params !== 'object' || params === null || Array.isArray(params))) {
    badArgs('params 必须是对象');
  }
  return {
    dataset,
    ...(params === undefined ? {} : { params: params as Record<string, unknown> }),
  };
}

/**
 * 造 dataset 的规划器。
 * @param options - DatasetHub、provider 查找与工作区解析。
 * @returns 规划器。
 */
export function createDatasetPlanner(options: DatasetPlannerOptions): MuxPlanner {
  return async (request) => {
    const key = normalizeDatasetKey(request.key);
    const provider = options.providerOf(key.dataset);

    let workspace: string | undefined;
    try {
      workspace = await options.workspaceOf?.(request.sessionId);
    } catch {
      workspace = undefined;
    }
    const identity = datasetTopicKey(workspace, key.dataset, key.params);

    /*
     * 场景是「虚拟 dataset」：`DatasetHub` 已经实现了「先场景、后 provider」的解析，
     * 这里不再自己判 provider 表；场景没有 provider 载荷 schema，版本协商不适用。
     */
    if (provider === undefined) {
      if (options.scenes?.has(key.dataset) === true) {
        const floorMs = options.scenes.floorMs(key.dataset);
        return {
          identity,
          open: async (sink) => {
            const subscription = await options.hub.subscribe(key.dataset, key.params ?? {}, workspace, {
              push(event) {
                sink.push(event.data, {
                  asOf: event.asOf,
                  ...(event.stale === true ? { stale: true as const } : {}),
                  ...(event.source === undefined ? {} : { source: event.source }),
                  ...(event.degraded === true ? { degraded: true as const } : {}),
                });
                return true;
              },
              status: (state) => sink.status(state),
              error: (failure) => sink.error(failure.code, failure.message),
            } satisfies TopicSink<DatasetEvent>);
            return {
              stop: () => { subscription.stop(); },
              refresh: () => { options.hub.refresh(subscription.key); },
              mode: 'poll' as const,
              intervalMs: Math.max(1_000, floorMs),
            };
          },
        };
      }
      throw Object.assign(new Error(`没有注册 dataset '${key.dataset}'`), { code: 'not-covered' });
    }

    const { current, versions } = declaredVersions(provider);
    const served = request.schemaVersion ?? current;
    if (versions[served] === undefined) {
      throw Object.assign(new Error(`dataset '${key.dataset}' 不支持 v${String(served)}`), {
        code: 'schema-version-unsupported',
        details: { versions: Object.keys(versions).map(Number).sort((a, b) => a - b) },
      });
    }
    const control = provider.control === true;

    return {
      identity,
      version: served,
      delivery: provider.delivery === 'journal' ? 'journal' : 'latest',
      ...(served === current
        ? {}
        : {
            project: (payload: unknown): unknown => {
              if (typeof provider.project !== 'function') {
                // 注册期已经拦过；这里只是防御一个运行期被改掉的 provider。
                throw new Error(`dataset '${key.dataset}' 没有 project`);
              }
              const projected = provider.project(payload, served);
              const verdict = validatePayload(versions[served]?.schema, projected);
              if (verdict !== true) throw new Error(verdict);
              return projected;
            },
          }),
      open: async (sink: MuxSink) => {
        const subscription = await options.hub.subscribe(key.dataset, key.params ?? {}, workspace, {
          push(event: DatasetEvent) {
            // current 载荷的校验已经在 DatasetHub 的 publish 点做过一次（§B3）。
            sink.push(event.data, {
              asOf: event.asOf,
              ...(event.stale === true ? { stale: true as const } : {}),
              ...(event.source === undefined ? {} : { source: event.source }),
              ...(event.degraded === true ? { degraded: true as const } : {}),
            });
            return true;
          },
          status: (state) => sink.status(state),
          error: (failure) => sink.error(failure.code, failure.message),
        } satisfies TopicSink<DatasetEvent>);
        return {
          stop: () => { subscription.stop(); },
          refresh: () => { options.hub.refresh(subscription.key); },
          mode: control ? 'stream' : 'poll',
          intervalMs: control ? 0 : Math.max(DATASET_FLOOR_MS, provider.minIntervalMs ?? DATASET_FLOOR_MS),
        };
      },
    };
  };
}
