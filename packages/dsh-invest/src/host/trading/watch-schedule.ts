/**
 * 把盯盘循环投影成一条「应用内置」定时任务声明。
 *
 * @module dsh-invest/host/trading/watch-schedule
 */

import {
  instantOf,
  type ScheduleDeclarationChild,
  type ScheduleDeclarationLike,
  type ScheduleDeclarationRun,
  type ScheduleDeclarationText,
} from '../schedule-declaration.ts';

/** 装配侧只用到这一个读数。 */
export interface MarketWatchStatusSource {
  status(): {
    readonly running: boolean;
    readonly watches: number;
    readonly intervalMs: number;
    readonly lastTickAt?: number;
  };
}

const TITLE: ScheduleDeclarationText = { zh: '盯盘循环', en: 'Market watch' };
const CADENCE: ScheduleDeclarationText = {
  zh: '按工作区重建订阅并喂价',
  en: 'Rebuilds subscriptions and prices per workspace',
};

/** 一条工作区的子项。 */
function childOf(root: string, watch: MarketWatchStatusSource): ScheduleDeclarationChild {
  const status = watch.status();
  const nextAt = status.lastTickAt === undefined ? undefined : instantOf(status.lastTickAt + status.intervalMs);
  const at = instantOf(status.lastTickAt);
  const lastRun: ScheduleDeclarationRun | undefined = at === undefined ? undefined : { at, ok: true };
  return {
    id: root,
    title: { zh: root, en: root },
    cadence: { zh: `每 ${String(status.intervalMs / 1_000)} 秒`, en: `Every ${String(status.intervalMs / 1_000)}s` },
    status: status.running ? 'active' : 'paused',
    ...(nextAt === undefined ? {} : { nextAt }),
    ...(lastRun === undefined ? {} : { lastRun }),
    detail: {
      zh: `${String(status.watches)} 条订阅`,
      en: `${String(status.watches)} subscription(s)`,
    },
  };
}

/**
 * 造一条盯盘循环的声明。
 * @param watches - 现读所有工作区的盯盘循环。
 * @returns 声明。
 */
export function marketWatchSchedulesDeclaration(
  watches: () => Iterable<readonly [string, MarketWatchStatusSource]>,
): ScheduleDeclarationLike {
  const children = (): readonly ScheduleDeclarationChild[] => {
    const out: ScheduleDeclarationChild[] = [];
    for (const [root, watch] of watches()) out.push(childOf(root, watch));
    return out;
  };
  return {
    id: 'core:market-watch',
    owner: 'dsh-invest',
    title: TITLE,
    cadence: CADENCE,
    status: () => (children().some((child) => child.status === 'active') ? 'active' : 'paused'),
    nextAt: () => {
      let next: number | undefined;
      for (const child of children()) {
        const at = child.nextAt === undefined ? undefined : Date.parse(child.nextAt);
        if (at === undefined || !Number.isFinite(at)) continue;
        next = next === undefined ? at : Math.min(next, at);
      }
      return instantOf(next);
    },
    lastRun: () => {
      let latest: ScheduleDeclarationRun | undefined;
      for (const child of children()) {
        const run = child.lastRun;
        if (run === undefined) continue;
        if (latest === undefined || run.at > latest.at) latest = run;
      }
      return latest;
    },
    children,
  };
}
