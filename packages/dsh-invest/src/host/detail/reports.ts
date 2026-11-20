/**
 * 详情三个「选一个」section 的 `/scenes` 投影。
 *
 * 详情没有请求上下文（ticker / venue），所以 `next` 只是「按当前账本最可能先问谁」，
 * 不是某一次读取的承诺；面板每次读取仍按真实 query 重排。候选来自 manifest 的
 * detail 切面（`catalog.list()`），不新增 binding。
 *
 * @module dsh-invest/host/detail/reports
 */

import type { InvestDetailsCatalog } from '../../shared/detail.ts';
import type { SceneReport } from '../../shared/invest/scene.ts';
import { detailSceneOf } from './selection.ts';
import type { ScenePlane, SceneSourceInput } from '../invest/scenes/arbiter.ts';

/** 只需要仲裁器的 report。 */
export interface DetailReporter {
  report(plane: ScenePlane, sources: readonly SceneSourceInput[], workspace?: string): SceneReport;
}

/** 参与场景选择的 section；profile 是合并式，不在里面。 */
const SELECTED_SECTIONS = ['news', 'announcements', 'depth'] as const;

/**
 * 三个详情场景的诊断读数。
 * @param catalog - 详情目录（manifest 投影）。
 * @param reporter - 仲裁器。
 * @param workspace - 按工作区读排除项。
 * @returns 每个 section 一份报告。
 */
export function detailReports(
  catalog: Pick<InvestDetailsCatalog, 'list'>,
  reporter: DetailReporter,
  workspace?: string,
): readonly SceneReport[] {
  const infos = [...catalog.list()].sort((left, right) =>
    (left.priority ?? 100) - (right.priority ?? 100) || left.id.localeCompare(right.id));
  return SELECTED_SECTIONS.map((section) => {
    const scene = detailSceneOf(section)!;
    const sources: SceneSourceInput[] = infos
      .filter((info) => info.sections.includes(section))
      .map((info, order) => ({ source: info.id, order }));
    return reporter.report(scene, sources, workspace);
  });
}
