/**
 * 场景选择诊断的浏览器侧客户端。
 *
 * 与 `provider-status-api` 同一条纪律：同源请求、带会话头、超时、形状再证；
 * 失败折成一句可读的 Error。读与写走同一条 `/dsh-invest/scenes` 路由。
 *
 * @module dsh-invest/client/scenes-api
 */

import { withSessionHeader } from './session.ts';
import type { FetchLike, FetchResponseLike } from './shell.ts';
import type { SceneCandidateReport, SceneChoices, SceneReport, SceneSelectionMode } from '../shared/invest/scene.ts';

const DEFAULT_TIMEOUT_MS = 8_000;

/** 一次诊断读取：读数 + 部署模式。 */
export interface ScenesState {
  readonly scenes: readonly SceneReport[];
  readonly mode: SceneSelectionMode;
}

/** 客户端面。 */
export interface ScenesApi {
  /** 当前场景读数与部署模式；工作区由会话头带过去。 */
  list(): Promise<ScenesState>;
  /** 设置/取消某个候选在这个工作区的排除。 */
  setExcluded(scene: string, source: string, excluded: boolean): Promise<void>;
  /** 手动指定/取消某个候选（`null` = 回到自动调度）。 */
  setPinned(scene: string, source: string | null): Promise<void>;
}

/** 卡片选源与诊断页共用工作区固定项。 */
export interface SceneSelectionApi extends Pick<ScenesApi, 'setPinned'> {
  choices(scene: string, queries: readonly unknown[]): Promise<SceneChoices>;
}

function isChoices(data: unknown): data is SceneChoices {
  const value = data as Partial<SceneChoices> | null;
  return (value?.mode === 'auto' || value?.mode === 'declared')
    && (value.pinned === null || typeof value.pinned === 'string')
    && Array.isArray(value.candidates) && value.candidates.every(candidate =>
      typeof candidate?.source === 'string' && candidate.source !== ''
      && ['available', 'unconfigured', 'unsupported', 'excluded', 'blocked'].includes(candidate.status)
      && (candidate.providerId === undefined || typeof candidate.providerId === 'string'));
}

/** 构造参数。 */
export interface ScenesApiOptions {
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
}

/** 读 JSON；非对象回 null。 */
async function jsonOf(response: FetchResponseLike): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await response.json();
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

/** 从错误信封里取一句可读的话。 */
function messageOf(body: Record<string, unknown> | null): string | undefined {
  const error = body?.['error'];
  if (typeof error === 'object' && error !== null && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  const message = body?.['message'];
  return typeof message === 'string' && message !== '' ? message : undefined;
}

/** 收窄候选；坏项整条丢掉。 */
function candidateOf(value: unknown): SceneCandidateReport | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const source = record['source'];
  if (typeof source !== 'string' || source === '') return undefined;
  const number = (input: unknown, fallback = 0): number =>
    typeof input === 'number' && Number.isFinite(input) ? input : fallback;
  const nullableNumber = (input: unknown): number | null =>
    typeof input === 'number' && Number.isFinite(input) ? input : null;
  const lastError = record['lastError'];
  return {
    source,
    weight: number(record['weight']),
    n: number(record['n']),
    okRate: nullableNumber(record['okRate']),
    p50Ms: nullableNumber(record['p50Ms']),
    excluded: record['excluded'] === true,
    blocked: record['blocked'] === true,
    breakerUntil: typeof record['breakerUntil'] === 'number' ? record['breakerUntil'] : null,
    ...(typeof record['configured'] === 'boolean' ? { configured: record['configured'] } : {}),
    lastError: typeof lastError === 'object' && lastError !== null
      && typeof (lastError as { code?: unknown }).code === 'string'
      && typeof (lastError as { at?: unknown }).at === 'number'
      ? {
        code: (lastError as { code: string }).code,
        at: (lastError as { at: number }).at,
      }
      : null,
    lastSampleAt: nullableNumber(record['lastSampleAt']),
  };
}

/** 收窄一个场景读数；坏项整条丢掉。 */
export function sceneReportOf(value: unknown): SceneReport | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const id = record['id'];
  const version = record['version'];
  const title = record['title'];
  if (typeof id !== 'string' || typeof version !== 'number' || !Number.isFinite(version)) return undefined;
  if (typeof title !== 'object' || title === null) return undefined;
  const zh = (title as { zh?: unknown }).zh;
  const en = (title as { en?: unknown }).en;
  if (typeof zh !== 'string' || typeof en !== 'string') return undefined;
  return {
    id,
    version,
    title: { zh, en },
    next: typeof record['next'] === 'string' ? record['next'] : null,
    reason: typeof record['reason'] === 'string' ? record['reason'] : null,
    pinned: typeof record['pinned'] === 'string' ? record['pinned'] : null,
    candidates: Array.isArray(record['candidates'])
      ? record['candidates'].map(candidateOf).filter((one): one is SceneCandidateReport => one !== undefined)
      : [],
  };
}

/**
 * 造一个场景诊断客户端。
 * @param options - 注入的 fetch 与超时。
 * @returns 客户端。
 */
export function createScenesApi(options: ScenesApiOptions = {}): ScenesApi & SceneSelectionApi {
  const doFetch: FetchLike = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    async choices(scene, queries) {
      const response = await doFetch(`/dsh-invest/scenes/${encodeURIComponent(scene)}/choices`, {
        method: 'POST',
        headers: withSessionHeader({ 'content-type': 'application/json' }),
        body: JSON.stringify({ queries }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      const data = body?.['data'];
      if (!response.ok || !isChoices(data)) throw new Error(messageOf(body) ?? '读取场景候选失败');
      return data;
    },

    async list() {
      const response = await doFetch('/dsh-invest/scenes', {
        method: 'GET',
        headers: withSessionHeader(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await jsonOf(response);
      if (!response.ok) throw new Error(messageOf(body) ?? `读取场景失败(HTTP ${response.status})`);
      const data = typeof body?.['data'] === 'object' && body?.['data'] !== null
        ? body['data'] as { scenes?: unknown; mode?: unknown }
        : undefined;
      const scenes = data?.scenes;
      if (!Array.isArray(scenes)) throw new Error('读取场景失败:响应形状不认识');
      const mode = data?.mode === 'declared' ? 'declared' : 'auto';
      return {
        scenes: scenes.map(sceneReportOf).filter((one): one is SceneReport => one !== undefined),
        mode,
      };
    },

    async setExcluded(scene, source, excluded) {
      const response = await doFetch(
        `/dsh-invest/scenes/${encodeURIComponent(scene)}/exclude`,
        {
          method: 'PUT',
          headers: withSessionHeader({ 'content-type': 'application/json' }),
          body: JSON.stringify({ source, excluded }),
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      if (!response.ok) {
        const body = await jsonOf(response);
        throw new Error(messageOf(body) ?? `写入排除项失败(HTTP ${response.status})`);
      }
    },

    async setPinned(scene, source) {
      const response = await doFetch(
        `/dsh-invest/scenes/${encodeURIComponent(scene)}/pin`,
        {
          method: 'PUT',
          headers: withSessionHeader({ 'content-type': 'application/json' }),
          body: JSON.stringify({ source }),
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      if (!response.ok) {
        const body = await jsonOf(response);
        throw new Error(messageOf(body) ?? `写入手动指定失败(HTTP ${response.status})`);
      }
    },
  };
}
