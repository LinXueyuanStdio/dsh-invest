import { describe, expect, it } from 'vitest';
import { prefillOnboardingSession, type OnboardingServices } from '../../src/client/onboarding-flow.ts';
import type { OnboardingApi } from '../../src/client/onboarding-api.ts';
import { DICT_ZH, interpolate, type Translate } from '../../src/client/i18n.ts';

const t: Translate = (key, params) => interpolate((DICT_ZH as Record<string, string>)[key] ?? key, params);

/** 记录调用顺序的服务替身。 */
function services(calls: string[], options: {
  connect?: () => Promise<string>;
  prepare?: () => 'applied' | 'preserved' | 'blocked';
  workspace?: { workspaceId: string; path: string; title: string } | undefined;
} = {}): OnboardingServices {
  return {
    uiWorkspace: {
      async connectWorkspace(id) {
        calls.push(`connect:${id}`);
        return options.connect === undefined ? 's1' : await options.connect();
      },
      openSession(id) { calls.push(`open:${id}`); },
    },
    workspaces: {
      list: { getSnapshot: () => ({ items: options.workspace === undefined ? [] : [options.workspace] }) },
      async initializeDefault() {
        calls.push('initializeDefault');
        return { workspaceId: 'ws-default' };
      },
      async create() { calls.push('create'); return { workspaceId: 'ws-new' }; },
    },
    sessions: {
      retain(id, opts) {
        calls.push(`retain:${id}:${opts.source}`);
        return {
          ready: Promise.resolve(),
          binding: { id },
          release() { calls.push('release'); },
        };
      },
    },
    conversation: {
      input: {
        requestDraftInitialization(_binding, opts) {
          calls.push(`prepare:${opts.whenDraftExists}`);
          return options.prepare === undefined ? 'applied' : options.prepare();
        },
      },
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
  it('顺序：initializeDefault → connect → retain → prepare(append) → open → release → update', async () => {
    const calls: string[] = [];
    const result = await prefillOnboardingSession({ services: services(calls), api: api(calls), prompt: 'P', t });
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([
      'initializeDefault',
      'connect:ws-default',
      'retain:s1:dshInvestOnboarding',
      'prepare:append',
      'open:s1',
      'release',
      'update',
    ]);
  });

  it('显式 workspaceId 直接用；workspacePath 命中已有工作区', async () => {
    const calls: string[] = [];
    await prefillOnboardingSession({
      services: services(calls, { workspace: { workspaceId: 'ws-path', path: '/w', title: 'w' } }),
      api: api(calls),
      prompt: 'P',
      workspacePath: '/w',
      t,
    });
    expect(calls).toContain('connect:ws-path');
    expect(calls).not.toContain('initializeDefault');
  });

  it('prepare 返回 blocked：不 open、不 update，引用释放', async () => {
    const calls: string[] = [];
    const result = await prefillOnboardingSession({
      services: services(calls, { prepare: () => 'blocked' }),
      api: api(calls),
      prompt: 'P',
      t,
    });
    expect(result.ok).toBe(false);
    expect(calls).toContain('release');
    expect(calls.some((call) => call.startsWith('open:'))).toBe(false);
    expect(calls).not.toContain('update');
  });

  it('connectWorkspace 拒绝：返回 ok:false，不写状态', async () => {
    const calls: string[] = [];
    const result = await prefillOnboardingSession({
      services: services(calls, { connect: async () => { throw new Error('no session'); } }),
      api: api(calls),
      prompt: 'P',
      t,
    });
    expect(result.ok).toBe(false);
    expect(calls).not.toContain('update');
  });

  it('没有工作区且 initializeDefault 返回 undefined：给可重试说明', async () => {
    const calls: string[] = [];
    const svc = services(calls);
    svc.workspaces.initializeDefault = async () => undefined;
    const result = await prefillOnboardingSession({ services: svc, api: api(calls), prompt: 'P', t });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.message).not.toBe('');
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
    expect(calls.some((call) => call.startsWith('open:'))).toBe(true);
  });
});
