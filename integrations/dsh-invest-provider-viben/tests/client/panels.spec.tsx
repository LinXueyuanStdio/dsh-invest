/**
 * 动态流与热榜面板:数据态、搜索过滤、重试、加载更多。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { makeFeedPanel } from '../../src/client/feed-panel.tsx';
import { makeHotPanel } from '../../src/client/hot-panel.tsx';
import { createLocaleSource, DICT_EN } from '../../src/client/i18n.ts';
import type { VibenApi, ApiResult } from '../../src/client/api.ts';
import type { VibenFeedPayload, VibenHotPayload, VibenSessionPayload } from '../../src/shared/wire.ts';
import type { InvestHomeAccountProtocol, InvestHomeTabProps } from 'dsh-invest-home/client/service';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 一条动态。 */
function item(id: string, body: string, author = '兮尘'): VibenFeedPayload['items'][number] {
  return {
    id,
    body,
    author: { name: author, handle: 'xichen' },
    createdAt: new Date().toISOString(),
    likeCount: 3,
    commentCount: 2,
    repostCount: 1,
    topics: ['btc'],
    attachments: [{ title: '图表' }],
    href: `http://viben.test/moment/${id}`,
  };
}

/** 一页动态。 */
function feedPage(items: VibenFeedPayload['items'], options: { nextCursor?: string; hasMore?: boolean } = {}): ApiResult<VibenFeedPayload> {
  return {
    ok: true,
    value: {
      feed: 'latest',
      items,
      hasMore: options.hasMore ?? false,
      ...(options.nextCursor === undefined ? {} : { nextCursor: options.nextCursor }),
    },
  };
}

/** 一个 api 替身。 */
function fakeApi(overrides: Partial<VibenApi> = {}): VibenApi {
  const notFound = async (): Promise<never> => { throw new Error('unexpected call'); };
  return {
    session: notFound as unknown as VibenApi['session'],
    login: notFound as unknown as VibenApi['login'],
    register: notFound as unknown as VibenApi['register'],
    logout: notFound as unknown as VibenApi['logout'],
    feed: notFound as unknown as VibenApi['feed'],
    hot: notFound as unknown as VibenApi['hot'],
    ...overrides,
  };
}

/** 一个可切换登录态的协议替身。 */
function fakeAuth(): { protocol: InvestHomeAccountProtocol; signIn(): void } {
  let snapshot: { status: 'anonymous' | 'authenticated' } = { status: 'anonymous' };
  const listeners = new Set<() => void>();
  return {
    protocol: {
      id: 'test-auth',
      label: () => 'test',
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
    },
    signIn() {
      snapshot = { status: 'authenticated' };
      for (const listener of [...listeners]) listener();
    },
  };
}

/** 挂载一个 tab 面板。 */
function render(component: ReturnType<typeof makeFeedPanel>, props: Partial<InvestHomeTabProps> = {}): Mounted {
  mounted = mount(createElement(component, {
    active: true,
    search: '',
    locale: 'en',
    ...props,
  }));
  return mounted;
}

describe('动态流面板', () => {
  it('先画加载态,再画条目', async () => {
    let release: ((value: ApiResult<VibenFeedPayload>) => void) | undefined;
    const api = fakeApi({
      feed: () => new Promise<ApiResult<VibenFeedPayload>>((resolve) => { release = resolve; }),
    });
    const view = render(makeFeedPanel({ api, kind: 'latest', localeSource: createLocaleSource() }));
    expect(view.text()).toContain(DICT_EN['feed.loading']);
    // 加载态保持行的几何(骨架),不是一行裸文本。
    expect(view.queryAll('.dsh-invest-viben-skeleton')).toHaveLength(3);
    await flush(() => { release?.(feedPage([item('m1', 'hello viben')])); });
    await settle();
    expect(view.text()).toContain('hello viben');
    expect(view.text()).toContain('@xichen');
    expect(view.text()).toContain('图表');
    expect(view.text()).toContain('#btc');
    expect(view.text()).toContain('3 likes · 2 comments');
  });

  it('空列表给空态与下一步', async () => {
    const api = fakeApi({ feed: async () => feedPage([]) });
    const view = render(makeFeedPanel({ api, kind: 'latest', localeSource: createLocaleSource() }));
    await settle();
    expect(view.text()).toContain(DICT_EN['feed.empty']);
    expect(view.text()).toContain(DICT_EN['feed.emptyHint']);
  });

  it('搜索词在已加载条目上过滤', async () => {
    const api = fakeApi({ feed: async () => feedPage([item('m1', 'alpha'), item('m2', 'beta')]) });
    const Panel = makeFeedPanel({ api, kind: 'latest', localeSource: createLocaleSource() });
    const view = render(Panel);
    await settle();
    view.rerender(createElement(Panel, { active: true, search: 'beta', locale: 'en' }));
    await flush();
    expect(view.text()).toContain('beta');
    expect(view.text()).not.toContain('alpha');
    view.rerender(createElement(Panel, { active: true, search: 'zzz', locale: 'en' }));
    await flush();
    expect(view.text()).toContain(DICT_EN['feed.searchEmpty']);
  });

  it('关注流未登录时给登录按钮,不给通用错误', async () => {
    const api = fakeApi({ feed: async () => ({ ok: false, code: 'login-required', status: 401 }) });
    const onSignIn = vi.fn();
    const view = render(makeFeedPanel({ api, kind: 'following', localeSource: createLocaleSource() }), { onSignIn });
    await settle();
    expect(view.text()).toContain(DICT_EN['feed.loginRequired']);
    expect(view.text()).not.toContain(DICT_EN['feed.error']);
    const signIn = [...view.queryAll('.dsh-invest-viben-button')]
      .find((node) => node.textContent?.includes(DICT_EN['auth.signIn']));
    expect(signIn).toBeDefined();
    await flush(() => { (signIn as HTMLElement).click(); });
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it('读取失败给可重试的错误,重试后恢复', async () => {
    let calls = 0;
    const api = fakeApi({
      feed: async () => {
        calls += 1;
        return calls === 1
          ? { ok: false, code: 'network', status: 0 }
          : feedPage([item('m1', 'recovered')]);
      },
    });
    const view = render(makeFeedPanel({ api, kind: 'latest', localeSource: createLocaleSource() }));
    await settle();
    expect(view.text()).toContain(DICT_EN['feed.error']);
    expect(view.text()).toContain(DICT_EN['error.network']);
    const retry = view.query('.dsh-invest-viben-button') as HTMLElement | null;
    expect(retry).not.toBeNull();
    await flush(() => { retry!.click(); });
    await settle();
    expect(view.text()).toContain('recovered');
    expect(calls).toBe(2);
  });

  it('加载更多带 cursor,结果按 id 去重追加', async () => {
    const cursors: Array<string | undefined> = [];
    const api = fakeApi({
      feed: async (_kind, options) => {
        cursors.push(options?.cursor);
        return options?.cursor === undefined
          ? feedPage([item('m1', 'first')], { nextCursor: 'c2', hasMore: true })
          : feedPage([item('m1', 'first'), item('m2', 'second')]);
      },
    });
    const view = render(makeFeedPanel({ api, kind: 'latest', localeSource: createLocaleSource() }));
    await settle();
    expect(view.text()).toContain('first');
    const more = [...view.queryAll('.dsh-invest-viben-button')].find((node) => node.textContent?.includes(DICT_EN['feed.more']));
    expect(more).toBeDefined();
    await flush(() => { (more as HTMLElement).click(); });
    await settle();
    expect(cursors).toEqual([undefined, 'c2']);
    expect(view.text()).toContain('second');
    expect(view.queryAll('.dsh-invest-viben-card')).toHaveLength(2);
  });

  it('在别的 tab 上登录后,回到关注会补一次取数', async () => {
    let calls = 0;
    const api = fakeApi({
      feed: async () => {
        calls += 1;
        return calls === 1
          ? { ok: false, code: 'login-required', status: 401 }
          : feedPage([item('m1', '[关注] hello')]);
      },
    });
    const auth = fakeAuth();
    const Panel = makeFeedPanel({ api, kind: 'following', localeSource: createLocaleSource(), auth: auth.protocol });
    const view = render(Panel);
    await settle();
    expect(view.text()).toContain(DICT_EN['feed.loginRequired']);
    expect(calls).toBe(1);

    // 切到别的 tab 时登录(面板不在前台,不能立刻请求)。
    view.rerender(createElement(Panel, { active: false, search: '', locale: 'en' }));
    await flush(() => { auth.signIn(); });
    await settle();
    expect(calls).toBe(1);

    // 回到关注:补一次,拿到关注流。
    view.rerender(createElement(Panel, { active: true, search: '', locale: 'en' }));
    await settle();
    expect(calls).toBe(2);
    expect(view.text()).toContain('[关注] hello');
  });

  it('非当前 tab 不取数;切回来才取', async () => {
    let calls = 0;
    const api = fakeApi({ feed: async () => { calls += 1; return feedPage([item('m1', 'x')]); } });
    const Panel = makeFeedPanel({ api, kind: 'latest', localeSource: createLocaleSource() });
    const view = render(Panel, { active: false });
    await settle();
    expect(calls).toBe(0);
    view.rerender(createElement(Panel, { active: true, search: '', locale: 'en' }));
    await settle();
    expect(calls).toBe(1);
  });
});

describe('热榜面板', () => {
  const payload: VibenHotPayload = {
    source: 'ranking',
    items: [
      { rank: 1, title: '冠军页', subtitle: '一句话', href: 'http://viben.test/u/p' },
      { rank: 2, title: '亚军页', href: 'http://viben.test/u/q' },
    ],
  };

  it('排名快照直接展示', async () => {
    const api = fakeApi({ hot: async () => ({ ok: true, value: payload }) });
    const view = render(makeHotPanel({ api, localeSource: createLocaleSource() }));
    await settle();
    expect(view.text()).toContain('冠军页');
    expect(view.text()).toContain('2');
    expect(view.text()).not.toContain(DICT_EN['hot.source.hotSearch']);
  });

  it('热门搜索退路会标明来源', async () => {
    const api = fakeApi({
      hot: async () => ({ ok: true, value: { source: 'hot-search', items: payload.items } }),
    });
    const view = render(makeHotPanel({ api, localeSource: createLocaleSource() }));
    await settle();
    expect(view.text()).toContain(DICT_EN['hot.source.hotSearch']);
  });

  it('空态与失败态都有文案', async () => {
    let view = render(makeHotPanel({
      api: fakeApi({ hot: async () => ({ ok: true, value: { source: 'hot-search', items: [] } }) }),
      localeSource: createLocaleSource(),
    }));
    await settle();
    expect(view.text()).toContain(DICT_EN['hot.empty']);

    view.unmount();
    mounted = undefined;
    view = render(makeHotPanel({
      api: fakeApi({ hot: async () => ({ ok: false, code: 'network', status: 0 }) }),
      localeSource: createLocaleSource(),
    }));
    await settle();
    expect(view.text()).toContain(DICT_EN['hot.error']);
    expect(view.text()).toContain(DICT_EN['error.network']);
  });
});

describe('登录与注册', () => {
  /** 给输入框赋值(React 的 onChange 走原生 setter + input 事件)。 */
  async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await flush(() => {
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  /** 提交表单。 */
  async function submit(form: Element | null): Promise<void> {
    expect(form).not.toBeNull();
    await flush(() => {
      form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
  }

  /** 挂载认证面板。 */
  function mountAuth(account: ReturnType<typeof import('../../src/client/account.tsx')['createVibenAccount']>): { panel: Mounted; onSignedIn: ReturnType<typeof vi.fn> } {
    const AuthPanel = account.protocol.AuthPanel;
    expect(AuthPanel).toBeDefined();
    const onSignedIn = vi.fn();
    const panel = mount(createElement(AuthPanel!, { onSignedIn }));
    mounted = panel;
    return { panel, onSignedIn };
  }

  /** 切到注册。 */
  async function switchToSignUp(panel: Mounted): Promise<void> {
    const modes = panel.queryAll('.dsh-invest-viben-auth-mode');
    expect(modes).toHaveLength(2);
    await flush(() => { (modes[1] as HTMLElement).click(); });
  }

  it('登录成功后快照变已登录并回调关闭面板', async () => {
    const { createVibenAccount } = await import('../../src/client/account.tsx');
    const login = vi.fn(async (): Promise<ApiResult<VibenSessionPayload>> => ({
      ok: true,
      value: { status: 'authenticated', user: { id: 'u1', name: '兮尘', handle: 'xichen' } },
    }));
    const api = fakeApi({
      session: async () => ({ ok: true, value: { status: 'anonymous' } }),
      login,
    });
    const account = createVibenAccount({ api, localeSource: createLocaleSource() });
    await settle();
    expect(account.protocol.getSnapshot().status).toBe('anonymous');

    const { panel, onSignedIn } = mountAuth(account);
    const inputs = panel.queryAll('.dsh-invest-viben-input') as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    await typeInto(inputs[0]!, 'a@b.c');
    await typeInto(inputs[1]!, 'pw');
    await submit(panel.query('form'));

    expect(login).toHaveBeenCalledWith('a@b.c', 'pw');
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(account.protocol.getSnapshot()).toMatchObject({
      status: 'authenticated',
      user: { id: 'u1', name: '兮尘' },
    });
    account.dispose();
  });

  it('注册成功:字段原样交给 api,注册即登录', async () => {
    const { createVibenAccount } = await import('../../src/client/account.tsx');
    const register = vi.fn(async (): Promise<ApiResult<VibenSessionPayload>> => ({
      ok: true,
      value: { status: 'authenticated', user: { id: 'u2', name: '新用户', handle: 'newbie' } },
    }));
    const api = fakeApi({
      session: async () => ({ ok: true, value: { status: 'anonymous' } }),
      register,
    });
    const account = createVibenAccount({ api, localeSource: createLocaleSource() });
    await settle();
    const { panel, onSignedIn } = mountAuth(account);

    await switchToSignUp(panel);
    await typeInto(panel.query('input[name="username"]') as HTMLInputElement, ' newbie ');
    await typeInto(panel.query('input[name="displayName"]') as HTMLInputElement, '新用户');
    await typeInto(panel.query('input[name="email"]') as HTMLInputElement, ' new@viben.test ');
    await typeInto(panel.query('input[name="password"]') as HTMLInputElement, 'Passw0rd!');
    expect(panel.text()).toContain(DICT_EN['auth.usernameHint']);
    await submit(panel.query('form'));

    expect(register).toHaveBeenCalledWith({
      email: 'new@viben.test',
      username: 'newbie',
      displayName: '新用户',
      password: 'Passw0rd!',
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    expect(account.protocol.getSnapshot()).toMatchObject({
      status: 'authenticated',
      user: { id: 'u2', name: '新用户' },
    });
    account.dispose();
  });

  it('注册表单在提交前做字段校验,不合法就不打 api', async () => {
    const { createVibenAccount } = await import('../../src/client/account.tsx');
    const register = vi.fn();
    const api = fakeApi({
      session: async () => ({ ok: true, value: { status: 'anonymous' } }),
      register,
    });
    const account = createVibenAccount({ api, localeSource: createLocaleSource() });
    await settle();
    const { panel } = mountAuth(account);
    await switchToSignUp(panel);
    await typeInto(panel.query('input[name="email"]') as HTMLInputElement, 'not-an-email');
    await typeInto(panel.query('input[name="username"]') as HTMLInputElement, 'x');
    await typeInto(panel.query('input[name="password"]') as HTMLInputElement, 'short');
    await submit(panel.query('form'));

    expect(register).not.toHaveBeenCalled();
    expect(panel.text()).toContain(DICT_EN['auth.error.emailInvalid']);
    expect(panel.text()).toContain(DICT_EN['auth.error.usernameInvalid']);
    expect(panel.text()).toContain(DICT_EN['auth.error.passwordShort']);
    account.dispose();
  });

  it('服务端说用户名被占时给一行可读错误', async () => {
    const { createVibenAccount } = await import('../../src/client/account.tsx');
    const api = fakeApi({
      session: async () => ({ ok: true, value: { status: 'anonymous' } }),
      register: async () => ({ ok: false, code: 'account-taken', status: 400 }),
    });
    const account = createVibenAccount({ api, localeSource: createLocaleSource() });
    await settle();
    const { panel } = mountAuth(account);
    await switchToSignUp(panel);
    await typeInto(panel.query('input[name="username"]') as HTMLInputElement, 'taken');
    await typeInto(panel.query('input[name="email"]') as HTMLInputElement, 'a@b.c');
    await typeInto(panel.query('input[name="password"]') as HTMLInputElement, 'Passw0rd!');
    await submit(panel.query('form'));

    expect(panel.text()).toContain(DICT_EN['error.accountTaken']);
    account.dispose();
  });

  it('密码强度与显示/隐藏密码', async () => {
    const { createVibenAccount } = await import('../../src/client/account.tsx');
    const api = fakeApi({ session: async () => ({ ok: true, value: { status: 'anonymous' } }) });
    const account = createVibenAccount({ api, localeSource: createLocaleSource() });
    await settle();
    const { panel } = mountAuth(account);
    await switchToSignUp(panel);

    const password = panel.query('input[name="password"]') as HTMLInputElement;
    await typeInto(password, 'abc');
    expect(panel.text()).toContain(DICT_EN['auth.strength.weak']);
    await typeInto(password, 'Abcdef12!');
    expect(panel.text()).toContain(DICT_EN['auth.strength.strong']);

    expect(password.type).toBe('password');
    const reveal = panel.query('.dsh-invest-viben-reveal') as HTMLElement;
    await flush(() => { reveal.click(); });
    expect((panel.query('input[name="password"]') as HTMLInputElement).type).toBe('text');
    account.dispose();
  });

  it('切到注册保留邮箱、清掉密码', async () => {
    const { createVibenAccount } = await import('../../src/client/account.tsx');
    const api = fakeApi({ session: async () => ({ ok: true, value: { status: 'anonymous' } }) });
    const account = createVibenAccount({ api, localeSource: createLocaleSource() });
    await settle();
    const { panel } = mountAuth(account);
    await typeInto(panel.query('input[name="email"]') as HTMLInputElement, 'keep@viben.test');
    await typeInto(panel.query('input[name="password"]') as HTMLInputElement, 'secret123');
    await switchToSignUp(panel);
    expect((panel.query('input[name="email"]') as HTMLInputElement).value).toBe('keep@viben.test');
    expect((panel.query('input[name="password"]') as HTMLInputElement).value).toBe('');
    account.dispose();
  });
});
