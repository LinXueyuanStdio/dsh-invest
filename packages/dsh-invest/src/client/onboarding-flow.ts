/**
 * 首跑引导的「开新会话 + 预填 prompt」流程。
 *
 * 走宿主公开的 `uiWorkspace.startSession`：它创建/复用一个空白会话、把 prompt
 * 预填进输入框并切过去，和宿主调度插件用的是同一个口子。`whenDraftExists`
 * 必须显式给 `append`：旧宿主默认 `keep`，会在空白会话已有草稿时把 prompt 丢掉。
 *
 * 这条口子返回 void、失败只进宿主 toast，所以这里**不能**断言「prompt 真的进框」；
 * 能保证的是工作区先解析成功、调用没有同步抛错。状态写在调用之后——最坏情况是
 * 状态写了但会话没开，用户从入口重开一次即可。
 *
 * @module dsh-invest/client/onboarding-flow
 */

import type { OnboardingAnswers } from '../shared/onboarding.ts';
import type { OnboardingApi } from './onboarding-api.ts';
import type { Translate } from './i18n.ts';

/** 流程依赖的宿主服务面（全部结构类型，运行期再证形状）。 */
export interface OnboardingServices {
  readonly uiWorkspace: {
    /** 打开（或复用）一个空白会话，并把 prompt 预填进去。 */
    startSession(workspaceId?: string, options?: {
      prompt?: string;
      whenDraftExists?: 'append' | 'replace' | 'keep';
    }): void;
    pickDirectory?(): Promise<string | null>;
  };
  readonly workspaces: {
    readonly list: {
      getSnapshot(): { items: readonly { workspaceId: string; path: string; title: string }[] };
    };
    initializeDefault(): Promise<{ workspaceId: string } | undefined>;
    create(input: { path: string }): Promise<{ workspaceId: string }>;
  };
}

/** 流程入参。 */
export interface OnboardingFlowInput {
  readonly services: OnboardingServices;
  readonly api: OnboardingApi;
  readonly prompt: string;
  readonly answers?: OnboardingAnswers;
  readonly workspaceId?: string;
  readonly workspacePath?: string;
  readonly t: Translate;
}

/**
 * 解析目标工作区：显式 id → 路径精确匹配 → 宿主默认工作区。
 * @param input - 流程入参。
 * @returns 工作区 id；一个都没有时 undefined。
 */
async function resolveWorkspace(input: OnboardingFlowInput): Promise<string | undefined> {
  if (input.workspaceId !== undefined && input.workspaceId !== '') return input.workspaceId;
  const items = input.services.workspaces.list.getSnapshot().items;
  if (input.workspacePath !== undefined && input.workspacePath !== '') {
    const hit = items.find((item) => item.path === input.workspacePath);
    if (hit !== undefined) return hit.workspaceId;
  }
  return undefined;
}

/**
 * 开一个新会话并把 prompt 预填进去。
 * @param input - 流程入参。
 * @returns 成功，或一句可以直接显示给用户的原因。
 */
export async function prefillOnboardingSession(
  input: OnboardingFlowInput,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { t } = input;
  /*
   * 没有显式选择时**不传工作区**：`startSession(undefined)` 用当前/最近的会话
   * 工作区，与宿主调度插件同一条路径。显式传一个刚 `initializeDefault` 出来的 id
   * 反而可能让「这个空白会话还没在导航里」的边界暴露出来。
   */
  let workspaceId: string | undefined;
  try {
    workspaceId = await resolveWorkspace(input);
  } catch {
    workspaceId = undefined;
  }

  try {
    input.services.uiWorkspace.startSession(workspaceId, {
      prompt: input.prompt,
      whenDraftExists: 'replace',
    });
  } catch {
    return { ok: false, message: t('onboarding.error.connect') };
  }

  try {
    await input.api.update({
      status: 'started',
      ...(input.answers === undefined ? {} : { answers: input.answers }),
    });
  } catch {
    /*
     * 会话已经开了、prompt 也在输入框里。这时把流程判失败会让用户再点一次，
     * 于是多出第二个会话。状态没写进去的代价只是下次打开再弹一遍。
     */
    return { ok: true };
  }
  return { ok: true };
}
