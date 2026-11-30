/**
 * 把账户采样循环投影成一条「应用内置」定时任务声明。
 *
 * @module dsh-invest/host/trading/sampler-schedule
 */

import {
  instantOf,
  type ScheduleDeclarationChild,
  type ScheduleDeclarationLike,
  type ScheduleDeclarationRun,
  type ScheduleDeclarationText,
} from '../schedule-declaration.ts';

/** 装配侧只用到这一个读数。 */
export interface SamplerStatusSource {
  samplerStatus(): {
    readonly intervalMs: number;
    readonly running: boolean;
    readonly lastSampleAt?: number;
    readonly ok?: boolean;
    readonly error?: string;
  };
}

const TITLE: ScheduleDeclarationText = { zh: '账户采样', en: 'Account sampling' };
const CADENCE: ScheduleDeclarationText = {
  zh: '定期写持仓与结果台账',
  en: 'Periodically writes position and result ledgers',
};

/** 一条工作区的子项。 */
function childOf(root: string, runtime: SamplerStatusSource): ScheduleDeclarationChild {
  const status = runtime.samplerStatus();
  const nextAt = status.running && status.lastSampleAt !== undefined
    ? instantOf(status.lastSampleAt + status.intervalMs)
    : undefined;
  const at = instantOf(status.lastSampleAt);
  const lastRun: ScheduleDeclarationRun | undefined = at === undefined
    ? undefined
    : {
        at,
        ok: status.ok === true,
        ...(status.error === undefined ? {} : { error: status.error }),
      };
  return {
    id: root,
    title: { zh: root, en: root },
    cadence: status.intervalMs > 0
      ? { zh: `每 ${String(status.intervalMs / 1_000)} 秒`, en: `Every ${String(status.intervalMs / 1_000)}s` }
      : { zh: '已关闭', en: 'Disabled' },
    status: status.running && status.intervalMs > 0 ? 'active' : 'paused',
    ...(nextAt === undefined ? {} : { nextAt }),
    ...(lastRun === undefined ? {} : { lastRun }),
  };
}

/**
 * 造一条账户采样的声明。
 * @param runtimes - 现读所有工作区的交易运行时。
 * @returns 声明。
 */
export function samplerSchedulesDeclaration(
  runtimes: () => Iterable<readonly [string, SamplerStatusSource]>,
): ScheduleDeclarationLike {
  const children = (): readonly ScheduleDeclarationChild[] => {
    const out: ScheduleDeclarationChild[] = [];
    for (const [root, runtime] of runtimes()) out.push(childOf(root, runtime));
    return out;
  };
  return {
    id: 'core:account-sampler',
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
