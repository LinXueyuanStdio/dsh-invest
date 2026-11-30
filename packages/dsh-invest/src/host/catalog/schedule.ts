/**
 * 把 catalog 的自动刷新投影成一条「应用内置」定时任务声明。
 *
 * 声明交给 `dsh-invest-schedule` 的 `ctx.investSchedule.declare`，由它只读展示；
 * 刷新仍由 {@link CatalogCoordinator} 自己的 timer 驱动。core 不认识 schedule 包，
 * 这里也不 import 它 —— 形状在这里结构重述一次，装配处按可选服务注入。
 *
 * @module dsh-invest/host/catalog/schedule
 */

import type { CatalogSlotState } from '../../shared/invest/catalog.ts';
import type { CatalogService } from './service.ts';

interface BilingualText {
  readonly zh: string;
  readonly en: string;
}

type DeclaredStatus = 'active' | 'paused' | 'ended' | 'disabled' | 'error';

interface DeclaredRun {
  readonly at: string;
  readonly ok: boolean;
  readonly error?: string;
}

interface DeclaredChild {
  readonly id: string;
  readonly title: BilingualText;
  readonly status: DeclaredStatus;
  readonly nextAt?: string;
  readonly lastRun?: DeclaredRun;
  readonly detail?: BilingualText;
}

/** 与 `dsh-invest-schedule` 的 `ScheduleDeclaration` 同形（该包是可选的，不能 import）。 */
export interface CatalogScheduleDeclaration {
  readonly id: string;
  readonly owner: string;
  readonly title: BilingualText;
  readonly cadence: BilingualText;
  status(): DeclaredStatus;
  nextAt(): string | undefined;
  lastRun?(): DeclaredRun | undefined;
  children?(): readonly DeclaredChild[];
}

const TITLE: BilingualText = { zh: '目录自动更新', en: 'Catalog refresh' };
const CADENCE: BilingualText = {
  zh: '按市场节奏：收盘后 / 6 小时 / 1 小时 / 1 天',
  en: 'Per market: after close / 6h / 1h / 1d',
};

/** 毫秒时间戳 → 规范 ISO；0/非有限值视为没有。 */
function instantOf(at: number | undefined): string | undefined {
  if (at === undefined || !Number.isFinite(at) || at <= 0) return undefined;
  return new Date(at).toISOString();
}

/** 一个 slot 的运行摘要。 */
function runOf(slot: CatalogSlotState): DeclaredRun | undefined {
  const at = instantOf(slot.indexedAt);
  if (at === undefined) return undefined;
  const error = slot.lastError?.message;
  return {
    at,
    ok: slot.state !== 'failed',
    ...(error === undefined ? {} : { error }),
  };
}

/** 聚合状态：存储不可用 → disabled；有失败 slot → error；其余 active。 */
function statusOf(catalog: CatalogService): DeclaredStatus {
  if (!catalog.available()) return 'disabled';
  return catalog.slots().some((slot) => slot.state === 'failed') ? 'error' : 'active';
}

/** 最近一次写入过目录的时刻。 */
function latestRunOf(slots: readonly CatalogSlotState[]): DeclaredRun | undefined {
  let latest: DeclaredRun | undefined;
  for (const slot of slots) {
    const run = runOf(slot);
    if (run === undefined) continue;
    if (latest === undefined || run.at > latest.at) latest = run;
  }
  return latest;
}

/**
 * 造一条 catalog 的声明。
 * @param catalog - 目录服务面。
 * @returns 声明；读取时现查 slot 状态。
 */
export function catalogScheduleDeclaration(catalog: CatalogService): CatalogScheduleDeclaration {
  // 一次列表会问 status / nextAt / lastRun / children；1 秒内复用同一份 slot 表。
  let cachedAt = 0;
  let cached: readonly CatalogSlotState[] = [];
  const slots = (): readonly CatalogSlotState[] => {
    const now = Date.now();
    if (now - cachedAt < 1_000) return cached;
    cached = catalog.slots();
    cachedAt = now;
    return cached;
  };

  return {
    id: 'core:catalog:refresh',
    owner: 'dsh-invest',
    title: TITLE,
    cadence: CADENCE,
    status: () => statusOf(catalog),
    nextAt: () => {
      let next: number | undefined;
      for (const slot of slots()) {
        const at = slot.nextRefreshAt;
        if (at === undefined || !Number.isFinite(at)) continue;
        next = next === undefined ? at : Math.min(next, at);
      }
      return instantOf(next);
    },
    lastRun: () => latestRunOf(slots()),
    children: () => slots().map((slot) => {
      const nextAt = instantOf(slot.nextRefreshAt);
      const lastRun = runOf(slot);
      return {
        id: slot.id,
        title: { zh: `${slot.venue} · ${slot.market}`, en: `${slot.venue} · ${slot.market}` },
        status: slot.state === 'failed' ? 'error' as const : 'active' as const,
        ...(nextAt === undefined ? {} : { nextAt }),
        ...(lastRun === undefined ? {} : { lastRun }),
        detail: { zh: `${String(slot.rows)} 行`, en: `${String(slot.rows)} rows` },
      };
    }),
  };
}
