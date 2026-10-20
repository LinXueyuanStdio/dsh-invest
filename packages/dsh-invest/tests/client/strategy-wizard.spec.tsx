import type { ReactElement } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { StrategyWizard, STRATEGY_TEMPLATES } from '../../src/client/components/strategy-wizard.tsx';
import { DICT_ZH } from '../../src/client/i18nZh.ts';
import type { TradingApi, TradingState } from '../../src/client/trading-api.ts';
import type { TradingAccount } from '../../src/shared/trading/index.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

/**
 * 创建向导是 portal 弹层:断言面必须跟着它落到 document.body 上,容器里只剩空壳。
 * 这条与回测/编辑器弹窗同源(交易页根开了 container-type,成了 fixed 后代的包含块)。
 */
function mountWizard(element: ReactElement): Mounted {
  return mount(element);
}

/** key 原样返回(便于断言步骤/空态);带参数的 key 走真字典,错误句里才有原文。 */
const t = (key: string, params?: Record<string, string | number>): string => {
  if (params === undefined) return key;
  const template = (DICT_ZH as Record<string, string>)[key] ?? '';
  const rendered = template.replace(/\{(\w+)\}/g, (match, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : match));
  return `${key}:${rendered}`;
};

function account(id = 'a1', label = 'Paper', dataProviderId?: string): TradingAccount {
  return {
    id, label, executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous',
    riskPolicyIds: [], createdAt: 1, updatedAt: 1,
    ...(dataProviderId === undefined ? {} : { dataProviderId }),
  } as unknown as TradingAccount;
}

interface Stub {
  readonly api: TradingApi;
  readonly readState: ReturnType<typeof vi.fn>;
  readonly createPortfolio: ReturnType<typeof vi.fn>;
  readonly writeStrategyDocument: ReturnType<typeof vi.fn>;
  readonly deletePortfolio: ReturnType<typeof vi.fn>;
}

/**
 * 造一个可观察的交易客户端。
 * `create` 的返回值可换成 undefined:host 的响应形状不该是向导的唯一依赖。
 */
function stub(options: {
  revision?: number;
  created?: unknown;
  readState?: () => Promise<TradingState>;
  create?: (input: unknown) => Promise<unknown>;
  write?: (id: string, markdown: string) => Promise<{ path: string; markdown: string }>;
  remove?: (id: string, revision: number) => Promise<unknown>;
  withoutWriter?: boolean;
  withoutDelete?: boolean;
} = {}): Stub {
  const readState = vi.fn(options.readState ?? (async () => ({
    accounts: { items: [], revision: 0 },
    portfolios: { items: [], revision: options.revision ?? 4 },
    runs: [],
  }) as unknown as TradingState));
  const createPortfolio = vi.fn(options.create ?? (async () => options.created ?? { value: {}, revision: (options.revision ?? 4) + 1 }));
  const writeStrategyDocument = vi.fn(options.write ?? (async (id: string, markdown: string) => ({ path: `strategies/${id}/strategy.md`, markdown })));
  const deletePortfolio = vi.fn(options.remove ?? (async () => ({ revision: (options.revision ?? 4) + 2 })));
  const api = {
    readState,
    createPortfolio,
    ...(options.withoutWriter === true ? {} : { writeStrategyDocument }),
    ...(options.withoutDelete === true ? {} : { deletePortfolio }),
  } as unknown as TradingApi;
  return { api, readState, createPortfolio, writeStrategyDocument, deletePortfolio };
}

function bodyQuery(selector: string): Element | null {
  return document.body.querySelector(selector);
}

function setValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

async function type(selector: string, value: string): Promise<void> {
  await flush(() => {
    const element = bodyQuery(selector) as HTMLInputElement | HTMLTextAreaElement;
    setValue(element, value);
  });
}

async function click(selector: string): Promise<void> {
  await flush(() => { (bodyQuery(selector) as HTMLButtonElement).click(); });
}

/** 第 1→5 步的公共轨迹:提示词 → 名称 → 数据源/账户 → 风险。 */
async function reachRiskStep(
  api: TradingApi,
  overrides: {
    name?: string; description?: string; tags?: string;
    accounts?: readonly TradingAccount[]; sources?: readonly string[];
    onClose?: () => void; onCreated?: (id: string) => void;
  } = {},
): Promise<Mounted> {
  const view = mountWizard(
    <StrategyWizard
      t={t}
      api={api}
      accounts={overrides.accounts ?? []}
      sources={overrides.sources ?? []}
      onClose={overrides.onClose ?? vi.fn()}
      onCreated={overrides.onCreated ?? vi.fn()}
    />,
  );
  await flush(() => {});
  await click('[data-testid="wizard-choice-prompt"]');
  await click('[data-testid="wizard-next"]');
  await type('[data-testid="wizard-prompt"]', 'Buy when the 4h close breaks the prior high.');
  await click('[data-testid="wizard-next"]');
  await type('[data-testid="wizard-name"]', overrides.name ?? 'My Strategy');
  if (overrides.description !== undefined) await type('[data-testid="wizard-description"]', overrides.description);
  if (overrides.tags !== undefined) await type('[data-testid="wizard-tags"]', overrides.tags);
  await click('[data-testid="wizard-next"]');
  await click('[data-testid="wizard-next"]');
  return view;
}

describe('StrategyWizard', () => {
  test('portals to body, starts on step 1, focuses the first control, and gates Next on a source choice', async () => {
    const close = vi.fn();
    const view = mountWizard(<StrategyWizard t={t} api={stub().api} accounts={[]} sources={[]} onClose={close} onCreated={vi.fn()} />);
    await flush(() => {});

    expect(view.container.querySelector('[role="dialog"]')).toBeNull();
    const dialog = bodyQuery('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(bodyQuery('[data-testid="wizard-step-title"]')?.textContent).toBe('trading.wizard.source.title');
    expect(document.activeElement).toBe(bodyQuery('[data-testid="wizard-choice-template"]'));
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(true);

    // 第 1 步只选「来源」;选了才让继续。
    await click('[data-testid="wizard-choice-prompt"]');
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(false);

    // Esc 关闭。
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(close).toHaveBeenCalledTimes(1);

    // 遮罩点击也关闭(点在卡片上不关)。
    await flush(() => { (bodyQuery('[data-testid="strategy-wizard"]') as HTMLElement).dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(close).toHaveBeenCalledTimes(2);
    view.unmount();
  });

  test('prompt flow previews the slug, writes strategy.md and reports the created id', async () => {
    const created = vi.fn();
    const client = stub();
    const view = mountWizard(<StrategyWizard t={t} api={client.api} accounts={[]} sources={[]} onClose={vi.fn()} onCreated={created} />);
    await flush(() => {});
    await click('[data-testid="wizard-choice-prompt"]');
    await click('[data-testid="wizard-next"]');

    // 第 2 步:提示词为空时不能继续。
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(true);
    await type('[data-testid="wizard-prompt"]', 'Buy breakouts.');
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(false);
    await click('[data-testid="wizard-next"]');

    // 第 3 步:名称生成 slug 并预览路径。
    expect(bodyQuery('[data-testid="wizard-path"]')?.textContent).toBe('trading.wizard.pathEmpty');
    await type('[data-testid="wizard-name"]', 'My Breakout!');
    expect(bodyQuery('[data-testid="wizard-path"]')?.textContent).toBe('strategies/my-breakout/strategy.md');
    await type('[data-testid="wizard-description"]', 'A simple breakout.');
    await type('[data-testid="wizard-tags"]', 'trend, btc');
    await click('[data-testid="wizard-next"]');

    // 第 4 步:没有数据源时明说,仍允许 Next(只有账户的策略也合法)。
    expect(bodyQuery('.dsh-invest-wizard-body')?.textContent).toContain('trading.wizard.noSources');
    expect(bodyQuery('.dsh-invest-wizard-body')?.textContent).toContain('trading.wizard.noAccounts');
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(false);
    await click('[data-testid="wizard-next"]');

    // 第 5 步:风险确认之前不能创建。
    expect((bodyQuery('[data-testid="wizard-create"]') as HTMLButtonElement).disabled).toBe(true);
    await click('[data-testid="wizard-risk-ack"]');
    expect((bodyQuery('[data-testid="wizard-create"]') as HTMLButtonElement).disabled).toBe(false);
    await click('[data-testid="wizard-create"]');
    await flush(() => {});

    // 创建前读一次 revision:props 里没有它,而 host 的 create 要求 baseRevision。
    expect(client.readState).toHaveBeenCalledTimes(1);
    expect(client.createPortfolio).toHaveBeenCalledWith({
      id: 'my-breakout', name: 'My Breakout!', slug: 'my-breakout',
      description: 'A simple breakout.', tags: ['trend', 'btc'],
      sourceIds: [], accountIds: [], baseRevision: 4,
    });
    expect(client.writeStrategyDocument).toHaveBeenCalledWith('my-breakout', '# My Breakout!\n\nBuy breakouts.\n');
    expect(created).toHaveBeenCalledWith('my-breakout');
    expect(client.deletePortfolio).not.toHaveBeenCalled();
    view.unmount();
  });

  test('template flow selects a template and toggles source/account checkboxes', async () => {
    const created = vi.fn();
    const client = stub({ created: {} });
    const view = mountWizard(
      <StrategyWizard t={t} api={client.api} accounts={[account('a1', 'Paper')]} sources={['binance']} onClose={vi.fn()} onCreated={created} />,
    );
    await flush(() => {});
    await click('[data-testid="wizard-choice-template"]');
    await click('[data-testid="wizard-next"]');

    // 第 2 步:模板未选之前不能继续。
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(true);
    await click(`[data-testid="wizard-template-${STRATEGY_TEMPLATES[0]!.id}"]`);
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(false);
    await click('[data-testid="wizard-next"]');

    await type('[data-testid="wizard-name"]', 'Fade The Move');
    await click('[data-testid="wizard-next"]');

    // 勾选 → 取消 → 再勾选,证明 toggle 的两个方向都生效。
    await click('[data-testid="wizard-source-binance"]');
    expect((bodyQuery('[data-testid="wizard-source-binance"]') as HTMLInputElement).checked).toBe(true);
    await click('[data-testid="wizard-source-binance"]');
    expect((bodyQuery('[data-testid="wizard-source-binance"]') as HTMLInputElement).checked).toBe(false);
    await click('[data-testid="wizard-source-binance"]');
    await click('[data-testid="wizard-account-a1"]');
    expect((bodyQuery('[data-testid="wizard-account-a1"]') as HTMLInputElement).checked).toBe(true);
    await click('[data-testid="wizard-next"]');

    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});

    expect(client.createPortfolio).toHaveBeenCalledWith({
      id: 'fade-the-move', name: 'Fade The Move', slug: 'fade-the-move',
      sourceIds: ['binance'], accountIds: ['a1'], baseRevision: 4,
    });
    // 模板正文被写进同名文档,不是空文件。
    const markdown = client.writeStrategyDocument.mock.calls[0]?.[1] as string;
    expect(markdown).toContain('# Fade The Move');
    expect(markdown).toContain(STRATEGY_TEMPLATES[0]!.markdown);
    expect(created).toHaveBeenCalledWith('fade-the-move');
    view.unmount();
  });

  test('rejects a too-short slug before calling the host', async () => {
    const view = mountWizard(<StrategyWizard t={t} api={stub().api} accounts={[]} sources={[]} onClose={vi.fn()} onCreated={vi.fn()} />);
    await flush(() => {});
    await click('[data-testid="wizard-choice-prompt"]');
    await click('[data-testid="wizard-next"]');
    await type('[data-testid="wizard-prompt"]', 'x');
    await click('[data-testid="wizard-next"]');
    await type('[data-testid="wizard-name"]', 'AB');
    expect(bodyQuery('[data-testid="wizard-path"]')?.textContent).toBe('strategies/ab/strategy.md');
    expect(bodyQuery('.dsh-invest-wizard-body')?.textContent).toContain('trading.wizard.slugInvalid');
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(true);
    // 改名后同一个按钮恢复可用。
    await type('[data-testid="wizard-name"]', 'ABC');
    expect((bodyQuery('[data-testid="wizard-next"]') as HTMLButtonElement).disabled).toBe(false);
    view.unmount();
  });

  test('a failed portfolio create is shown and nothing is rolled back', async () => {
    const onCreated = vi.fn();
    const client = stub({ create: async () => { throw new Error('portfolio down'); } });
    const view = await reachRiskStep(client.api, { onCreated });
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});
    expect(bodyQuery('[role="alert"]')?.textContent).toContain('portfolio down');
    expect(onCreated).not.toHaveBeenCalled();
    expect(client.writeStrategyDocument).not.toHaveBeenCalled();
    expect(client.deletePortfolio).not.toHaveBeenCalled();
    // 失败不关闭:用户可以改完再试。
    expect(bodyQuery('[data-testid="strategy-wizard"]')).not.toBeNull();
    view.unmount();
  });

  test('a failed document write rolls the portfolio back and keeps the dialog open', async () => {
    const onCreated = vi.fn();
    const client = stub({ created: undefined, write: async () => { throw new Error('write down'); } });
    const view = mountWizard(<StrategyWizard t={t} api={client.api} accounts={[]} sources={[]} onClose={vi.fn()} onCreated={onCreated} />);
    await flush(() => {});
    await click('[data-testid="wizard-choice-prompt"]');
    await click('[data-testid="wizard-next"]');
    await type('[data-testid="wizard-prompt"]', 'hello');
    await click('[data-testid="wizard-next"]');
    await type('[data-testid="wizard-name"]', 'Rollback Me');
    await click('[data-testid="wizard-next"]');
    await click('[data-testid="wizard-next"]');
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});

    // 没有 revision 的响应按「创建前 revision + 1」删除。
    expect(client.deletePortfolio).toHaveBeenCalledWith('rollback-me', 5);
    expect(bodyQuery('[role="alert"]')?.textContent).toContain('write down');
    expect(bodyQuery('[role="alert"]')?.textContent).toContain('trading.wizard.rolledBack');
    expect(onCreated).not.toHaveBeenCalled();
    expect(bodyQuery('[data-testid="strategy-wizard"]')).not.toBeNull();
    view.unmount();
  });

  test('a failed state read before create is shown without touching the portfolio', async () => {
    const client = stub({ readState: async () => { throw new Error('state down'); } });
    const view = await reachRiskStep(client.api);
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});
    expect(client.createPortfolio).not.toHaveBeenCalled();
    expect(bodyQuery('[role="alert"]')?.textContent).toContain('state down');
    view.unmount();
  });

  test('an occupied name is reported before create instead of becoming a host 500', async () => {
    const onCreated = vi.fn();
    const client = stub({
      readState: async () => ({
        accounts: { items: [], revision: 0 },
        portfolios: { items: [{ id: 'taken', slug: 'taken', name: 'Taken', accountIds: [], createdAt: 1, updatedAt: 1 }], revision: 3 },
        runs: [],
      }) as never,
    });
    const view = await reachRiskStep(client.api, { name: 'Taken', onCreated });
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});
    expect(client.createPortfolio).not.toHaveBeenCalled();
    expect(bodyQuery('[role="alert"]')?.textContent).toContain('trading.error.slugTaken');
    expect(onCreated).not.toHaveBeenCalled();
    view.unmount();
  });

  test('a failed rollback is reported instead of claiming the portfolio was removed', async () => {
    const client = stub({
      write: async () => { throw new Error('write down'); },
      remove: async () => { throw new Error('delete down'); },
    });
    const view = await reachRiskStep(client.api);
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});
    const alert = bodyQuery('[role="alert"]')?.textContent ?? '';
    expect(alert).toContain('write down');
    expect(alert).toContain('delete down');
    expect(alert).toContain('trading.wizard.rollbackFailed');
    view.unmount();
  });

  test('an old host without delete or document-write support is called out honestly', async () => {
    const readless = stub({ withoutWriter: true });
    const view = await reachRiskStep(readless.api);
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});
    // 先确认能写再建 Portfolio:否则会留下一个没有策略文档的空壳。
    expect(readless.createPortfolio).not.toHaveBeenCalled();
    expect(bodyQuery('[role="alert"]')?.textContent).toContain('trading.wizard.noWriter');
    view.unmount();

    const noDelete = stub({ withoutDelete: true, write: async () => { throw new Error('write down'); } });
    const other = await reachRiskStep(noDelete.api);
    await click('[data-testid="wizard-risk-ack"]');
    await click('[data-testid="wizard-create"]');
    await flush(() => {});
    expect(noDelete.createPortfolio).toHaveBeenCalledTimes(1);
    const alert = bodyQuery('[role="alert"]')?.textContent ?? '';
    expect(alert).toContain('write down');
    expect(alert).toContain('trading.wizard.rollbackUnavailable');
    other.unmount();
  });

  test('create is gated until the risk box is checked, and cancel closes', async () => {
    const close = vi.fn();
    const client = stub();
    const view = await reachRiskStep(client.api, { onClose: close });
    expect((bodyQuery('[data-testid="wizard-create"]') as HTMLButtonElement).disabled).toBe(true);
    // 未勾选时点 Create 不产生任何写请求。
    await click('[data-testid="wizard-create"]');
    expect(client.createPortfolio).not.toHaveBeenCalled();
    await flush(() => { (bodyQuery('[data-testid="wizard-close"]') as HTMLButtonElement).click(); });
    expect(close).toHaveBeenCalled();
    view.unmount();
  });
});
