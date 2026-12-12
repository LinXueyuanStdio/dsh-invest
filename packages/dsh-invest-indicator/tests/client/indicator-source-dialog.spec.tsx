/**
 * 指标库管理：官方源只读状态、第三方来源、失败重试与 Git 字段。
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { flush, mount } from './helpers/kit.ts';
import { translatorFor } from '../../src/client/i18n.ts';
import { SourceDialog } from '../../src/client/picker/source-dialog.tsx';
import type { LibrarySource } from '../../src/client/picker/library.ts';

const t = translatorFor('zh');

const source = (over: Partial<LibrarySource>): LibrarySource => ({
  id: 'official', slug: 'dsh-invest-official-indicators', kind: 'official',
  url: 'https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest-official-indicators/main/index.json',
  title: { zh: '官方指标库', en: 'Official indicators' }, version: '1.0.0', revision: 1,
  trusted: true, fetchedAt: '', count: 143, ...over,
});

afterEach(() => { document.body.innerHTML = ''; });

describe('指标库管理', () => {
  it('官方源只显示状态，不把后端校验原文丢给用户', async () => {
    const view = mount(createElement(SourceDialog, {
      sources: [source({ lastError: '指标库地址不能指向本机或私网' })],
      loading: false, locale: 'zh', t, close: () => {},
      add: async () => {}, remove: async () => {}, refresh: async () => {},
      revisions: async () => [], rollback: async () => {},
    }));
    await flush(() => {});
    expect(document.body.textContent).toContain('同步失败');
    expect(document.body.textContent).toContain('重试');
    expect(document.body.textContent).not.toContain('不能指向本机或私网');
    expect(document.body.textContent).toContain('还没有第三方来源');
    view.unmount();
  });

  it('第三方源可移除，重试只刷新该来源', async () => {
    const refreshed: (string | undefined)[] = [];
    const view = mount(createElement(SourceDialog, {
      sources: [
        source({}),
        source({ id: 'third', slug: 'acme', kind: 'thirdparty', title: { zh: 'Acme 指标库', en: 'Acme' }, lastError: 'boom' }),
      ],
      loading: false, locale: 'zh', t, close: () => {},
      add: async () => {}, remove: async () => {},
      refresh: async (id) => { refreshed.push(id); },
      revisions: async () => [], rollback: async () => {},
    }));
    await flush(() => {});
    const retry = [...document.querySelectorAll<HTMLButtonElement>('.dsh-invest-source-retry')][0];
    await flush(() => { retry?.click(); });
    expect(refreshed).toEqual(['third']);
    expect(document.querySelector('.dsh-invest-source-remove')).not.toBeNull();
    view.unmount();
  });

  it('历史版本可以回退到旧 revision', async () => {
    const rolled: [string, number][] = [];
    const view = mount(createElement(SourceDialog, {
      sources: [source({ revision: 2 })], loading: false, locale: 'zh', t, close: () => {},
      add: async () => {}, remove: async () => {}, refresh: async () => {},
      revisions: async () => [
        { revision: 2, version: '1.0.1', fetchedAt: '' },
        { revision: 1, version: '1.0.0', fetchedAt: '' },
      ],
      rollback: async (id, revision) => { rolled.push([id, revision]); },
    }));
    await flush(() => {});
    const history = document.querySelector<HTMLButtonElement>('.dsh-invest-source-history-button');
    await flush(() => { history?.click(); });
    await flush(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(document.body.textContent).toContain('历史版本');
    const restore = [...document.querySelectorAll<HTMLButtonElement>('.dsh-invest-source-history-row button')]
      .find((button) => button.textContent === '回退');
    await flush(() => { restore?.click(); });
    expect(rolled).toEqual([['official', 1]]);
    view.unmount();
  });

  it('HTTPS 只显示一个地址输入，Git 才展开路径与引用', async () => {
    const view = mount(createElement(SourceDialog, {
      sources: [source({})], loading: false, locale: 'zh', t, close: () => {},
      add: async () => {}, remove: async () => {}, refresh: async () => {},
      revisions: async () => [], rollback: async () => {},
    }));
    await flush(() => {});
    const form = document.querySelector<HTMLFormElement>('.dsh-invest-source-form')!;
    expect(form.querySelectorAll('input')).toHaveLength(1);
    const git = [...form.querySelectorAll<HTMLButtonElement>('.dsh-invest-source-transport button')]
      .find((button) => button.textContent?.includes('Git'));
    await flush(() => { git?.click(); });
    expect(form.querySelectorAll('input')).toHaveLength(3);
    view.unmount();
  });
});
