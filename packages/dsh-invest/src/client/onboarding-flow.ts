/**
 * 首跑引导的「开新会话 + 预填 prompt」流程。
 *
 * 不用 `uiWorkspace.startSession`：它返回 void，失败只进宿主 toast，调用方既
 * 判断不了「prompt 到底进没进输入框」，也写不了「已引导」状态。这里走的是同一
 * 套公开服务的可观察组合：
 *
 *   connectWorkspace → sessions.retain → conversation.input.requestDraftInitialization
 *   → openSession → 写 started
 *
 * `whenDraftExists: 'append'` 而不是 `replace`：复用空白会话时可能有一份用户
 * 还没发出去的草稿，`replace` 会把它覆盖掉；`keep`（默认）又会把 prompt 丢掉。
 *
 * 写状态失败不回滚已经打开的会话——那时用户已经在对话里了，关掉弹窗比让他再点
 * 一次（再开一个会话）更合理。代价是下次打开可能再弹一次。
 *
 * @module dsh-invest/client/onboarding-flow
 */

import type { OnboardingAnswers } from '../shared/onboarding.ts';
import type { OnboardingApi } from './onboarding-api.ts';
import type { Translate } from './i18n.ts';

/** 流程依赖的宿主服务面（全部结构类型，运行期再证形状）。 */
export interface OnboardingServices {
  readonly uiWorkspace: {
    connectWorkspace(workspaceId: string): Promise<string>;
    openSession(target: string): void;
    pickDirectory?(): Promise<string | null>;
  };
  readonly workspaces: {
    readonly list: {
      getSnapshot(): { items: readonly { workspaceId: string; path: string; title: string }[] };
    };
    initializeDefault(): Promise<{ workspaceId: string } | undefined>;
    create(input: { path: string }): Promise<{ workspaceId: string }>;
  };
  readonly sessions: {
    retain(id: string, options: { source: string }): {
      ready: Promise<unknown>;
      binding: unknown;
      release(): void;
    };
  };
  readonly conversation: {
    readonly input: {
      requestDraftInitialization(
        binding: unknown,
        options: { prompt: string; whenDraftExists: 'append' },
      ): 'applied' | 'preserved' | 'blocked';
    };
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

/** 引用来源标签：宿主只拿它做计数，这里用一个可读的稳定名。 */
const REFERENCE_SOURCE = 'dshInvestOnboarding';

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
  return (await input.services.workspaces.initializeDefault())?.workspaceId;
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
  let workspaceId: string | undefined;
  try {
    workspaceId = await resolveWorkspace(input);
  } catch {
    return { ok: false, message: t('onboarding.error.workspace') };
  }
  if (workspaceId === undefined) return { ok: false, message: t('onboarding.error.workspace') };

  let sessionId: string;
  try {
    sessionId = await input.services.uiWorkspace.connectWorkspace(workspaceId);
  } catch {
    return { ok: false, message: t('onboarding.error.connect') };
  }

  const reference = input.services.sessions.retain(sessionId, { source: REFERENCE_SOURCE });
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    try {
      reference.release();
    } catch {
      // 释放失败不该盖住真正的原因。
    }
  };

  try {
    await reference.ready;
  } catch {
    release();
    return { ok: false, message: t('onboarding.error.connect') };
  }

  let prepared: 'applied' | 'preserved' | 'blocked';
  try {
    prepared = input.services.conversation.input.requestDraftInitialization(reference.binding, {
      prompt: input.prompt,
      whenDraftExists: 'append',
    });
  } catch {
    release();
    return { ok: false, message: t('onboarding.error.prefill') };
  }
  if (prepared !== 'applied') {
    release();
    return { ok: false, message: t('onboarding.error.prefill') };
  }

  input.services.uiWorkspace.openSession(sessionId);
  release();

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
