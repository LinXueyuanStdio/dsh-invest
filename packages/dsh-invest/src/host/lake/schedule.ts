/**
 * 把行情湖的同步循环投影成一条「应用内置」定时任务声明。
 *
 * 调度仍由 {@link LakeRuntime} 的 60s timer 驱动；这里只读下一拍与上一拍结果。
 *
 * @module dsh-invest/host/lake/schedule
 */

import {
  instantOf,
  type ScheduleDeclarationLike,
  type ScheduleDeclarationRun,
  type ScheduleDeclarationStatus,
  type ScheduleDeclarationText,
} from '../schedule-declaration.ts';
import type { LakeRuntime } from './index.ts';

const TITLE: ScheduleDeclarationText = { zh: '行情湖同步', en: 'Market lake sync' };
const CADENCE: ScheduleDeclarationText = {
  zh: '每分钟检查一次下载缺口',
  en: 'Checks download gaps every minute',
};

/** 造一条行情湖同步的声明。 */
export function lakeScheduleDeclaration(lake: () => LakeRuntime | undefined): ScheduleDeclarationLike {
  return {
    id: 'core:lake:sync',
    owner: 'dsh-invest',
    title: TITLE,
    cadence: CADENCE,
    status: (): ScheduleDeclarationStatus => {
      const runtime = lake();
      if (runtime === undefined) return 'disabled';
      const status = runtime.schedule();
      if (!status.started) return 'paused';
      return status.readOnly ? 'paused' : 'active';
    },
    nextAt: () => instantOf(lake()?.schedule().nextAt),
    lastRun: (): ScheduleDeclarationRun | undefined => {
      const status = lake()?.schedule();
      const run = status?.lastRun;
      if (run === undefined) return undefined;
      return {
        at: new Date(run.at).toISOString(),
        ok: run.ok,
        ...(run.error === undefined ? {} : { error: run.error }),
      };
    },
  };
}
