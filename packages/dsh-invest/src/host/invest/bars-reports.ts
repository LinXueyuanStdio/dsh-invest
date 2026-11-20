/**
 * `bars:history` 的 `/scenes` 投影。
 *
 * bars 没有请求上下文（ticker / 周期），`next` 只是「按当前账本最可能先问谁」；
 * Router 每次读取仍按真实 instrument 过滤候选。候选来自目录的 venue 表，
 * 不新增 binding。
 *
 * @module dsh-invest/host/invest/bars-reports
 */

import type { SceneReport } from '../../shared/invest/scene.ts';
import type { Venue } from '../feed/venues.ts';
import type { InvestDirectory } from './directory.ts';
import { BARS_SCENE, type BarSelection } from './bars-selection.ts';
import type { ScenePlane, SceneSourceInput } from './scenes/arbiter.ts';

/** 只需要仲裁器的 report。 */
export interface BarsReporter {
  report(plane: ScenePlane, sources: readonly SceneSourceInput[], workspace?: string): SceneReport;
}

/**
 * 一份 bars 诊断读数。
 * @param directory - 目录（venues）。
 * @param reporter - 仲裁器。
 * @param workspace - 按工作区读排除项。
 * @returns 一份报告。
 */
export function barsReports(
  directory: Pick<InvestDirectory, 'venues'>,
  reporter: BarsReporter,
  workspace?: string,
): readonly SceneReport[] {
  const venues: readonly Venue[] = directory.venues().filter((venue) =>
    venue.caps?.history !== undefined || (venue.timeframes?.length ?? 0) > 0);
  const sources: SceneSourceInput[] = venues.map((venue, order) => ({ source: venue.id, order }));
  return [reporter.report(BARS_SCENE, sources, workspace)];
}
