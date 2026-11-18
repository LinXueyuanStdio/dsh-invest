import { describe, expect, it } from 'vitest';
import { prefillOnboardingSession, type OnboardingServices } from '../../src/client/onboarding-flow.ts';
import type { OnboardingApi } from '../../src/client/onboarding-api.ts';
import { DICT_ZH, interpolate, type Translate } from '../../src/client/i18n.ts';

const t: Translate = (key, params) => interpolate((DICT_ZH as Record<string, string>)[key] ?? key, params);

/** 记录调用顺序的服务替身。 */
function services(calls: string[], options: {
  throwOnStart?: boolean;
  workspace?: { workspaceId: string; path: string; title: string } | undefined;
} = {}): OnboardingServices {
  return {
    uiWorkspace: {
      startSession(workspaceId, startOptions) {
        calls.push(`start:${workspaceId}:${startOptions?.whenDraftExists ?? 'none'}`);
        if (options.throwOnStart === true) throw new Error('no surface');
      },
    },
    workspaces: {
      list: { getSnapshot: () => ({ items: options.workspace === undefined ? [] : [options.workspace] }) },
      async initializeDefault() {
        calls.push('initializeDefault');
        return { workspaceId: 'ws-default' };
      },
      async create() { calls.push('create'); return { workspaceId: 'ws-new' }; },
    },
  };
}

function api(calls: string[], update: () => Promise<void> = async () => { calls.push('update'); }): OnboardingApi {
  return {
    async read() { return { status: 'new', skill: 'registered' }; },
    update: update as OnboardingApi['update'],
  };
}

describe('预填会话', () => {
  it('没有显式工作区时不传 id（与宿主调度插件同一条路径），随后写状态', async () => {
    const calls: string[] = [];
    const result = await prefillOnboardingSession({ services: services(calls), api: api(calls), prompt: 'P', t });
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual(['start:undefined:replace', 'update']);
  });

  it('workspacePath 命中已有工作区时直接用它的 id', async () => {
    const calls: string[] = [];
    await prefillOnboardingSession({
      services: services(calls, { workspace: { workspaceId: 'ws-path', path: '/w', title: 'w' } }),
      api: api(calls),
      prompt: 'P',
      workspacePath: '/w',
      t,
    });
    expect(calls).toContain('start:ws-path:replace');
    expect(calls).not.toContain('initializeDefault');
  });

  it('显式 workspaceId 优先', async () => {
    const calls: string[] = [];
    await prefillOnboardingSession({ services: services(calls), api: api(calls), prompt: 'P', workspaceId: 'ws-x', t });
    expect(calls).toContain('start:ws-x:replace');
  });

  it('startSession 抛错：返回 ok:false，不写状态', async () => {
    const calls: string[] = [];
    const result = await prefillOnboardingSession({
      services: services(calls, { throwOnStart: true }),
      api: api(calls),
      prompt: 'P',
      t,
    });
    expect(result.ok).toBe(false);
    expect(calls).not.toContain('update');
  });

  it('api.update 失败时仍算成功（会话已经打开，不能再让人点一次）', async () => {
    const calls: string[] = [];
    const result = await prefillOnboardingSession({
      services: services(calls),
      api: api(calls, async () => { throw new Error('disk'); }),
      prompt: 'P',
      t,
    });
    expect(result.ok).toBe(true);
    expect(calls.some((call) => call.startsWith('start:'))).toBe(true);
  });
});
