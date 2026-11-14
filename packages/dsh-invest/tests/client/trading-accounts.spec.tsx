import { describe, expect, test, vi } from 'vitest';
import { accountSlug, suggestAccountId, TradingAccounts } from '../../src/client/components/trading-accounts.tsx';
import { DICT_EN } from '../../src/client/i18n.ts';
import type { ExecutorInfo, TradingApi, TradingState } from '../../src/client/trading-api.ts';
import { DEFAULT_RISK_LIMITS, type TradingAccount } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => {
  let text = (DICT_EN as Record<string, string>)[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, String(value));
  return text;
};

/** 字典里没有该执行器时的展示名(首字母大写),与组件同一套回退。 */
function providerNameFor(executorId: string): string {
  return executorId.charAt(0).toUpperCase() + executorId.slice(1);
}

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: 'a1', label: 'Binance testnet', executorId: 'binance', mode: 'testnet',
    defaultRiskRuleId: 'full-access', 
    createdAt: 1, updatedAt: 1, ...overrides,
  } as TradingAccount;
}

const EXECUTORS = [
  { id: 'binance', modes: ['testnet', 'live'], credentialFields: [
    { key: 'apiKey', label: 'API Key', required: true },
    { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
  ] },
  { id: 'kraken', modes: ['testnet'], credentialFields: [
    { key: 'apiKey', label: 'API Key', required: true },
  ] },
  { id: 'wallet', modes: ['live'] },
] as const satisfies readonly ExecutorInfo[];

function fakeApi(options: { accounts?: TradingAccount[]; fail?: boolean; executors?: readonly ExecutorInfo[] } = {}) {
  const calls: Array<{ kind: string; value?: unknown }> = [];
  const api = {
    async readState() {
      if (options.fail === true) throw new Error('offline');
      return {
        accounts: { items: options.accounts ?? [], revision: 3 },
        strategies: { items: [], revision: 0 },
        runs: [],
      } as unknown as TradingState;
    },
    async egressIp() { return { ip: '203.0.113.7' }; },
    async listExecutors() { return options.executors ?? EXECUTORS; },
    async createAccount(value: unknown) { calls.push({ kind: 'create', value }); return {}; },
    async updateAccount(id: string, value: unknown) { calls.push({ kind: 'update', value: { id, value } }); return {}; },
    async removeAccount(id: string) { calls.push({ kind: 'remove', value: id }); return {}; },
    async testAccount(id: string) { calls.push({ kind: 'test', value: id }); return { ok: true, state: 'connected' }; },
    async readAudit() { return []; },
    async accountPositions() { return []; },
    async accountSummary() { return { cash: 0, positionsValue: 0, equity: 0, pnl: 0, dayPnl: 0 }; },
    async listRiskRules() { return [{ id: 'core:limits', version: '1' }]; },
    async listTriggers() { return []; },
    async listTriggerStates() { return []; },
    async openOrders() { return []; },
    async cancelOrder() { return true; },
    async reconcileRun() { return { ok: true }; },
    async addTrigger() { return {}; },
    async removeTrigger() { return true; },
    async attachStrategy() { return {}; },
    async detachStrategy() { return {}; },
    async createStrategy() { return {}; },
    async createRun() { return {}; },
    async startRun() { return {}; },
    async pauseRun() { return {}; },
    async stopRun() { return {}; },
    async resumeRun() { return {}; },
    async readRunReport() { return {}; },
    async readRunJournal() { return { records: [], lastSeq: 0, badTail: false }; },
    async placeOrder() { return {}; },
    async decideApproval() { return {}; },
    async cancelApproval() { return true; },
    async listApprovals() { return []; },
  } as unknown as TradingApi;
  return { api, calls };
}

function setInputValue(input: HTMLInputElement, value: string): Promise<void> {
  return flush(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function setSelectValue(select: HTMLSelectElement, value: string): Promise<void> {
  return flush(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function fill(view: ReturnType<typeof mount>, testId: string, value: string): Promise<void> {
  return setInputValue(view.query(`[data-testid="${testId}"]`) as HTMLInputElement, value);
}

function choose(view: ReturnType<typeof mount>, testId: string, value: string): Promise<void> {
  return setSelectValue(view.query(`[data-testid="${testId}"]`) as HTMLSelectElement, value);
}

function click(view: ReturnType<typeof mount>, text: string): Promise<void> {
  return flush(() => {
    const button = [...view.queryAll('button')].find((item) => item.textContent === text);
    if (button === undefined) throw new Error(`找不到按钮:${text}`);
    (button as HTMLButtonElement).click();
  });
}

function submitModal(view: ReturnType<typeof mount>): Promise<void> {
  return flush(() => { (view.query('[data-testid="account-create"]') as HTMLButtonElement).click(); });
}

async function openEditor(view: ReturnType<typeof mount>): Promise<void> {
  return flush(() => { ([...view.queryAll('button')].find((button) => button.textContent?.includes('Edit account')) as HTMLButtonElement).click(); });
}

async function openProvider(view: ReturnType<typeof mount>, id: string): Promise<void> {
  return flush(() => { (view.query(`[data-testid="provider-${id}-connect"]`) as HTMLButtonElement).click(); });
}

function submit(view: ReturnType<typeof mount>): Promise<void> {
  return flush(() => {
    const form = view.query('form.dsh-invest-trade-account-create');
    if (form === null) throw new Error('找不到创建表单');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

describe('TradingAccounts', () => {
  test('does not offer a paper account in the account page', async () => {
    const { api } = fakeApi({ executors: [
      { id: 'paper', modes: ['paper'], mode: 'paper' },
      { id: 'binance', modes: ['testnet'], credentialFields: [] },
    ] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    // paper 是 Run 的后端，不是用户可管理的账户提供商。
    expect(view.query('[data-testid="provider-paper-connect"]')).toBeNull();
    expect(view.query('[data-testid="provider-binance-connect"]')).not.toBeNull();
    view.unmount();
  });

  test('testnet/live keep the safe defaults and never send a starting balance', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    // 余额由交易所给出；编一个会盖掉真实值。
    expect(view.query('[data-testid="account-balance"]')).toBeNull();
    await fill(view, 'account-label', 'Binance Key');
    for (const [label, value] of [['API Key', 'k'], ['API Secret', 's']] as const) {
      await setInputValue(view.query(`input[aria-label="${label}"]`) as HTMLInputElement, value);
    }
    await submitModal(view);
    const created = calls.find((call) => call.kind === 'create')?.value as { balance?: unknown };
    expect(created).toBeDefined();
    expect(created.balance).toBeUndefined();
    view.unmount();
  });

  test('shows the current egress IP and copies it', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const { api } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await flush(() => {});
    expect(view.text()).toContain('203.0.113.7');
    await flush(() => { (view.query('button[aria-label="Copy IP"]') as HTMLButtonElement).click(); });
    expect(writeText).toHaveBeenCalledWith('203.0.113.7');
    expect(view.text()).toContain(t('trading.connect.copied'));
    view.unmount();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  test('falls back to execCommand when clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('denied'); } }, configurable: true });
    const exec = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true });
    const { api } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await flush(() => {});
    await flush(() => { (view.query('button[aria-label="Copy IP"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(exec).toHaveBeenCalledWith('copy');
    expect(view.text()).toContain(t('trading.connect.copied'));
    view.unmount();
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(document, 'execCommand');
  });

  test('shows a retry when the egress IP probe fails', async () => {
    const { api } = fakeApi();
    api.egressIp = async () => { throw new Error('offline'); };
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await flush(() => {});
    expect(view.text()).toContain(t('trading.connect.ipUnavailable'));
    expect(view.query('button[aria-label="Retry"]')).not.toBeNull();
    view.unmount();
  });

  test('shows the perpetual provider with its own copy, and no invented API-key link', async () => {
    const { api } = fakeApi({ executors: [{ id: 'acme-perp', modes: ['testnet', 'live'], market: 'perp', credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
      { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
    ] }] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    const name = providerNameFor('acme-perp');
    expect(view.text()).toContain(name);
    // 永续卡片不能说成「现货」:文案必须是永续那一条。
    expect(view.text()).toContain(t('trading.provider.market.perp.desc', { provider: name }));
    expect(view.text()).not.toContain(t('trading.provider.market.spot.desc', { provider: name }));

    await openProvider(view, 'acme-perp');
    await flush(() => {});
    // 源没声明 links → 不渲染任何「创建密钥」链接(客户端不编 URL)。
    expect(view.query('.dsh-invest-connect-link')).toBeNull();
    view.unmount();
  });

  test('API-key links come from the source registry, split by mode', async () => {
    const { api } = fakeApi({ executors: [{ id: 'binance', modes: ['testnet', 'live'], credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
    ] }] });
    const sources = [{
      id: 'binance',
      label: { zh: 'Binance', en: 'Binance' },
      links: [
        { rel: 'api-key' as const, url: 'https://keys.example.test/live', mode: 'live' as const },
        { rel: 'api-key' as const, url: 'https://keys.example.test/testnet', mode: 'testnet' as const },
        { rel: 'homepage' as const, url: 'https://example.test/' },
      ],
    }];
    const view = mount(<TradingAccounts t={t} api={api} sources={sources} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await flush(() => {});
    expect((view.query('.dsh-invest-connect-link') as HTMLAnchorElement).href)
      .toBe('https://keys.example.test/testnet');
    // Binance 的出口 IP 提示仍按执行器显示(与链接来源无关)。
    expect(view.text()).toContain('203.0.113.7');

    const mode = view.query('[data-testid="account-mode"]') as HTMLSelectElement;
    await setSelectValue(mode, 'live');
    expect((view.query('.dsh-invest-connect-link') as HTMLAnchorElement).href)
      .toBe('https://keys.example.test/live');
    view.unmount();
  });

  test('a non-api-key link is not treated as the key-creation URL', async () => {
    const { api } = fakeApi({ executors: [{ id: 'binance', modes: ['testnet'], credentialFields: [
      { key: 'apiKey', label: 'API Key', required: true },
    ] }] });
    const sources = [{
      id: 'binance',
      label: { zh: 'Binance', en: 'Binance' },
      links: [{ rel: 'homepage' as const, url: 'https://example.test/' }],
    }];
    const view = mount(<TradingAccounts t={t} api={api} sources={sources} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await flush(() => {});
    expect(view.query('.dsh-invest-connect-link')).toBeNull();
    view.unmount();
  });

  test('collects leverage and margin mode for a perpetual executor', async () => {
    const { api, calls } = fakeApi({ executors: [{
      id: 'acme-perp', modes: ['testnet', 'live'], market: 'perp',
      credentialFields: [
        { key: 'apiKey', label: 'API Key', required: true },
        { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
      ],
    }] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    expect(view.query('[data-testid="account-leverage"]')).toBeNull();
    await openProvider(view, 'acme-perp');
    await flush(() => {});
    const leverage = view.query('[data-testid="account-leverage"]') as HTMLInputElement;
    expect(leverage).not.toBeNull();
    const key = view.query('input[aria-label="API Key"]') as HTMLInputElement;
    const secret = view.query('input[aria-label="API Secret"]') as HTMLInputElement;
    await flush(() => {
      for (const [input, value] of [[key, 'k'], [secret, 's']] as const) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await fill(view, 'account-label', 'Perp');
    await fill(view, 'account-leverage', '5');
    await choose(view, 'account-margin-mode', 'isolated');
    await submitModal(view);
    expect(calls.find((call) => call.kind === 'create')?.value).toMatchObject({ leverage: 5, marginMode: 'isolated' });

    // 超出 1–125 的杠杆不允许提交，输入框旁不是静默失败。
    await openProvider(view, 'acme-perp');
    await flush(() => {});
    await fill(view, 'account-leverage', '200');
    expect((view.query('[data-testid="account-create"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('requires provider-declared credential fields', async () => {
    const { api } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await fill(view, 'account-label', 'Required Keys');
    const submit = view.query('[data-testid="account-create"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    await flush(() => {
      for (const [label, value] of [['API Key', 'k'], ['API Secret', 's']] as const) {
        const input = view.query(`input[aria-label="${label}"]`) as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    expect((view.query('[data-testid="account-create"]') as HTMLButtonElement).disabled).toBe(false);
    view.unmount();
  });

  test('shows provider credential fields for testnet and sends them', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    expect((view.query('[data-testid="account-mode"]') as HTMLSelectElement).value).toBe('testnet');
    const key = view.query('input[aria-label="API Key"]') as HTMLInputElement;
    const secret = view.query('input[aria-label="API Secret"]') as HTMLInputElement;
    expect(key.type).toBe('text');
    expect(secret.type).toBe('password');
    await flush(() => {
      for (const [input, value] of [[key, 'k'], [secret, 's']] as const) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await fill(view, 'account-label', 'Binance');
    await submitModal(view);
    expect(calls.find((call) => call.kind === 'create')?.value).toMatchObject({
      id: 'binance', executorId: 'binance', mode: 'testnet', credentials: { apiKey: 'k', apiSecret: 's' },
    });
    view.unmount();
  });

  test('tests, edits and removes an account', async () => {
    const { api, calls } = fakeApi({ accounts: [account()] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('Binance testnet');
    await flush(() => { ([...view.queryAll('button')].find((button) => button.textContent === 'Test connection') as HTMLButtonElement).click(); });
    expect(calls).toContainEqual({ kind: 'test', value: 'a1' });
    await flush(() => { ([...view.queryAll('button')].find((button) => button.textContent === 'Remove account') as HTMLButtonElement).click(); });
    expect(calls.some((call) => call.kind === 'remove')).toBe(false);
    await flush(() => { ([...view.queryAll('button')].find((button) => button.textContent === 'Confirm remove') as HTMLButtonElement).click(); });
    expect(calls).toContainEqual({ kind: 'remove', value: 'a1' });
    view.unmount();
  });

  test('saves an edited Binance credential without exposing the old secret', async () => {
    const { api, calls } = fakeApi({ accounts: [account({ mode: 'testnet', executorId: 'binance', credentialRef: { testnet: 'OLD' } })] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    await flush(() => {});
    expect(view.text()).toContain('203.0.113.7');
    const secret = view.query('input[aria-label="API Secret"]') as HTMLInputElement;
    expect(secret.value).toBe('');
    expect(secret.placeholder).toContain('leave blank to keep');
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(secret, 'new');
      secret.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...view.queryAll('button')].find((button) => button.textContent === 'Save account') as HTMLButtonElement;
    await flush(() => { save.click(); });
    expect(calls.find((call) => call.kind === 'update')?.value).toMatchObject({
      id: 'a1', value: { credentials: { apiSecret: 'new' } },
    });
    view.unmount();
  });

  test('closes the edit dialog with Escape', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    expect(view.query('.dsh-invest-account-dialog')).not.toBeNull();
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(view.query('.dsh-invest-account-dialog')).toBeNull();
    view.unmount();
  });

  test('closes the edit dialog from the backdrop', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    await flush(() => { (view.query('.dsh-invest-account-dialog-backdrop') as HTMLElement).click(); });
    expect(view.query('.dsh-invest-account-dialog')).toBeNull();
    view.unmount();
  });

  test('disables saving an edited account with an empty label', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    await setInputValue(view.query('input[aria-label="Account label"]') as HTMLInputElement, '');
    expect((view.query('.dsh-invest-account-dialog button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  });

  test('keeps the edit dialog open when saving fails', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    api.updateAccount = async () => { throw new Error('save rejected'); };
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    await flush(() => { (view.query('.dsh-invest-account-dialog button[type="submit"]') as HTMLButtonElement).click(); });
    await flush(() => {});
    expect(view.text()).toContain('save rejected');
    expect(view.query('.dsh-invest-account-dialog')).not.toBeNull();
    view.unmount();
  });

  test('surfaces a non-connected probe and a load failure', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    api.testAccount = async () => ({ ok: true, state: 'unauthorized' });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await flush(() => { ([...view.queryAll('button')].find((button) => button.textContent === 'Test connection') as HTMLButtonElement).click(); });
    expect(view.text()).toContain('Connection is not ready');
    view.unmount();
    const failed = fakeApi({ fail: true });
    const second = mount(<TradingAccounts t={t} api={failed.api} />);
    await flush(() => {});
    expect(second.text()).toContain('offline');
    second.unmount();
  });

  test('surfaces an executor listing failure and takes no api at all', async () => {
    const { api } = fakeApi();
    api.listExecutors = async () => { throw new Error('executors down'); };
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('executors down');
    view.unmount();

    const offline = mount(<TradingAccounts t={t} />);
    await flush(() => {});
    expect(offline.text()).toContain(t('prefs.trading.unavailable'));
    expect(offline.query('form.dsh-invest-trade-account-create')).toBeNull();
    offline.unmount();
  });

  test('disables create without a label and derives a legal id', async () => {
    const { api, calls } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'wallet');
    expect((view.query('[data-testid="account-create"]') as HTMLButtonElement).disabled).toBe(true);
    await submit(view);
    expect(view.text()).toContain(t('trading.account.idRequired'));
    await fill(view, 'account-label', 'My Wallet!');
    expect((view.query('[data-testid="account-create"]') as HTMLButtonElement).disabled).toBe(false);
    expect((view.query('[data-testid="account-id"]') as HTMLElement).textContent).toBe('my-wallet');
    expect(calls.some((call) => call.kind === 'create')).toBe(false);
    view.unmount();
  });

  test('slugs labels and avoids id collisions', () => {
    expect(accountSlug('Hello, World!', 'wallet')).toBe('hello-world');
    expect(accountSlug('币安 主账户', 'binance')).toBe('binance');
    expect(suggestAccountId('Wallet', 'wallet', ['wallet', 'wallet-2'])).toBe('wallet-3');
  });

  test('surfaces a create failure', async () => {
    const { api } = fakeApi();
    api.createAccount = async () => { throw new Error('create rejected'); };
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'wallet');
    await fill(view, 'account-label', 'Broken');
    await submitModal(view);
    await flush(() => {});
    expect(view.text()).toContain('create rejected');
    view.unmount();
  });

  test('creates with edited risk mode, resetting the form', async () => {
    const { api, calls } = fakeApi({ executors: [{ id: 'binance', modes: ['testnet', 'live'], credentialFields: [{ key: 'apiKey', label: 'API Key' }] }] });
    let changed = 0;
    const view = mount(<TradingAccounts t={t} api={api} onChanged={() => { changed += 1; }} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    await fill(view, 'account-label', 'No Secrets');
    await submitModal(view);
    await flush(() => {});
    const input = calls.find((call) => call.kind === 'create')?.value as Record<string, unknown>;
    expect(input).toMatchObject({
      id: 'no-secrets', label: 'No Secrets', executorId: 'binance', mode: 'testnet',
      defaultRiskRuleId: 'full-access',
    });
    // 密钥全空 → credentials 整个不发送,而不是发一串空串。
    expect(input).not.toHaveProperty('credentials');
    expect(changed).toBe(1);
    expect(view.text()).toContain(t('trading.account.created'));
    expect(view.query('form.dsh-invest-trade-account-create')).toBeNull();
    view.unmount();
  });

  test('edits label, mode and executor, omitting blank secrets', async () => {
    const { api, calls } = fakeApi({ accounts: [account()] });
    let changed = 0;
    const view = mount(<TradingAccounts t={t} api={api} onChanged={() => { changed += 1; }} />);
    await flush(() => {});
    await openEditor(view);
    const row = view.query('li.dsh-invest-account-row')!;
    const input = (selector: string): HTMLInputElement => {
      const found = view.query(selector);
      if (found === null) throw new Error(`missing ${selector}`);
      return found as HTMLInputElement;
    };
    const select = (selector: string): HTMLSelectElement => {
      const found = view.query(selector);
      if (found === null) throw new Error(`missing ${selector}`);
      return found as HTMLSelectElement;
    };

    // Binance 声明了 secret 字段：编辑区按执行器声明渲染，密钥始终为空。
    expect(row.querySelectorAll('input[type="password"]').length).toBe(1);

    await setInputValue(input('input[aria-label="Account label"]'), 'Renamed');
    await setSelectValue(select('select[aria-label="Execution mode"]'), 'testnet');
    expect(select('select[aria-label="Executor"]').value).toBe('binance');
    // 两个 testnet 执行器之间切换:凭据输入随之重置。
    await setSelectValue(select('select[aria-label="Executor"]'), 'kraken');
    await setSelectValue(select('select[aria-label="Executor"]'), 'binance');
    const secret = input('input[aria-label="API Secret"]');
    expect(secret.value).toBe('');
    expect(secret.placeholder).toContain('leave blank to keep');
    await setSelectValue(select('select[aria-label="Default risk mode"]'), 'human-approval');
    await click(view, t('trading.account.save'));
    await flush(() => {});
    const updates = calls.filter((call) => call.kind === 'update');
    expect(updates).toHaveLength(1);
    const first = updates[0]!.value as { id: string; value: Record<string, unknown> };
    expect(first).toMatchObject({
      id: 'a1',
      value: {
        label: 'Renamed', mode: 'testnet', executorId: 'binance',
        defaultRiskRuleId: 'human-approval',
        baseRevision: 3,
      },
    });
    // 密钥留空 → credentials 整个省略,而不是回发空串覆盖已存的密钥。
    expect(first.value).not.toHaveProperty('credentials');

    // 第二次保存:上限清空 → 回落到账户原值;这次填了密钥 → credentials 才出现。
    await openEditor(view);
    await setInputValue(view.query('input[aria-label="API Secret"]') as HTMLInputElement, 'brand-new');
    await click(view, t('trading.account.save'));
    await flush(() => {});
    const after = calls.filter((call) => call.kind === 'update');
    expect(after).toHaveLength(2);
    const second = after[1]!.value as { value: Record<string, unknown> };
    expect(second.value).toMatchObject({ credentials: { apiSecret: 'brand-new' } });
    expect(changed).toBe(2);
    view.unmount();
  });

  test('edits leverage and margin mode on a perpetual account', async () => {
    const { api, calls } = fakeApi({
      accounts: [account({ id: 'fut1', executorId: 'acme-perp', mode: 'testnet', leverage: 5, marginMode: 'isolated' })],
      executors: [{ id: 'acme-perp', modes: ['testnet', 'live'], market: 'perp', credentialFields: [] }],
    });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    const leverage = view.query('input[aria-label="Leverage"]') as HTMLInputElement;
    const margin = view.query('select[aria-label="Margin mode"]') as HTMLSelectElement;
    expect(leverage.value).toBe('5');
    expect(margin.value).toBe('isolated');
    await setInputValue(leverage, '10');
    await setSelectValue(margin, 'cross');
    await click(view, t('trading.account.save'));
    await flush(() => {});
    const update = calls.find((call) => call.kind === 'update')?.value as { value: Record<string, unknown> };
    expect(update.value).toMatchObject({ leverage: 10, marginMode: 'cross' });

    // 超出范围时保存按钮禁用，而不是把 300 倍发出去让交易所拒单。
    await openEditor(view);
    await setInputValue(view.query('input[aria-label="Leverage"]') as HTMLInputElement, '300');
    const save = [...view.queryAll('button')].find((button) => button.textContent === t('trading.account.save')) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    view.unmount();
  });

  test('omits an untouched leverage and margin mode when saving a perpetual account', async () => {
    const { api, calls } = fakeApi({
      accounts: [account({ id: 'fut2', executorId: 'acme-perp', mode: 'testnet' })],
      executors: [{ id: 'acme-perp', modes: ['testnet', 'live'], market: 'perp', credentialFields: [] }],
    });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    const leverage = view.query('input[aria-label="Leverage"]') as HTMLInputElement;
    const margin = view.query('select[aria-label="Margin mode"]') as HTMLSelectElement;
    expect(leverage.value).toBe('');
    expect(margin.value).toBe('inherit');
    await click(view, t('trading.account.save'));
    await flush(() => {});
    const update = calls.find((call) => call.kind === 'update')?.value as { value: Record<string, unknown> };
    // 空白杠杆/「沿用交易所」不该把 0 或 undefined 写成账户配置。
    expect(update.value).not.toHaveProperty('leverage');
    expect(update.value).not.toHaveProperty('marginMode');
    view.unmount();
  });

  test('notifies the host after a removal and surfaces a removal failure', async () => {
    let changed = 0;
    const { api, calls } = fakeApi({ accounts: [account()] });
    const view = mount(<TradingAccounts t={t} api={api} onChanged={() => { changed += 1; }} />);
    await flush(() => {});
    await click(view, t('trading.account.remove'));
    await click(view, t('trading.account.confirmRemove'));
    await flush(() => {});
    expect(calls).toContainEqual({ kind: 'remove', value: 'a1' });
    expect(changed).toBe(1);
    expect(view.text()).toContain(t('trading.account.removed'));
    view.unmount();

    const failing = fakeApi({ accounts: [account()] });
    failing.api.removeAccount = async () => { throw new Error('remove rejected'); };
    const second = mount(<TradingAccounts t={t} api={failing.api} />);
    await flush(() => {});
    await click(second, t('trading.account.remove'));
    await click(second, t('trading.account.confirmRemove'));
    await flush(() => {});
    expect(second.text()).toContain('remove rejected');
    second.unmount();
  });

  test('reports probe failures from message, code and the fallback', async () => {
    const cases: Array<[Awaited<ReturnType<TradingApi['testAccount']>>, string]> = [
      [{ ok: false, message: 'bad key' }, 'bad key'],
      [{ ok: false, code: 'E_KEY' }, 'E_KEY'],
      // 没有 message / code 时给一句人话，不再回显内部字符串。
      [{ ok: false }, 'Connection test failed.'],
      // 探测成功但没有 state：按「连上了」处理，不再报「not ready: unknown」。
      [{ ok: true }, 'Connected.'],
    ];
    for (const [result, expected] of cases) {
      const { api } = fakeApi({ accounts: [account()] });
      api.testAccount = async () => result;
      const view = mount(<TradingAccounts t={t} api={api} />);
      await flush(() => {});
      await click(view, t('trading.account.test'));
      await flush(() => {});
      expect(view.text()).toContain(expected);
      view.unmount();
    }
  });

  test('测试连接：按钮转圈，结论落在这一行；只读是警告而不是失败', async () => {
    const { api } = fakeApi({ accounts: [account({ id: 'b1', label: 'Binance', executorId: 'binance', mode: 'live' })] });
    let resolve: (value: { ok: boolean; state?: string }) => void = () => {};
    api.testAccount = () => new Promise((done) => { resolve = done; });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    const button = view.query('[data-testid="account-test-b1"]') as HTMLButtonElement;
    await flush(() => { button.click(); });
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain(t('trading.account.testing'));
    expect(view.query('[data-testid="account-test-note-b1"]')).toBeNull();
    resolve({ ok: true, state: 'read-only' });
    await flush(() => {});
    const note = view.query('[data-testid="account-test-note-b1"]') as HTMLElement;
    expect(note.textContent).toBe(t('trading.account.testWarn.readOnly'));
    expect(note.className).toContain('is-warn');
    // 页面上不再出现「连接未就绪」：这不是失败。
    expect(view.text()).not.toContain('not ready');
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain(t('trading.account.test'));
    view.unmount();
  });

  test('测试连接失败也落在这一行，而不是整页横幅', async () => {
    const { api } = fakeApi({ accounts: [account({ id: 'b1', label: 'Binance', executorId: 'binance', mode: 'live' })] });
    api.testAccount = async () => ({ ok: false, message: 'bad key' });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await click(view, t('trading.account.test'));
    await flush(() => {});
    const note = view.query('[data-testid="account-test-note-b1"]') as HTMLElement;
    expect(note.textContent).toBe('bad key');
    expect(note.className).toContain('is-error');
    view.unmount();
  });

  test('folds a non-Error probe throw into a message', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    api.testAccount = async () => { throw 'probe exploded'; };
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await click(view, t('trading.account.test'));
    await flush(() => {});
    expect(view.text()).toContain('probe exploded');
    view.unmount();
  });

  test('reveals the API secret and closes the dialog with Escape', async () => {
    const { api } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    const secret = view.query('input[aria-label="API Secret"]') as HTMLInputElement;
    expect(secret.type).toBe('password');
    await flush(() => { (view.query('button[aria-label="Show secret"]') as HTMLButtonElement).click(); });
    expect((view.query('input[aria-label="API Secret"]') as HTMLInputElement).type).toBe('text');
    await flush(() => { (view.query('button[aria-label="Hide secret"]') as HTMLButtonElement).click(); });
    expect((view.query('input[aria-label="API Secret"]') as HTMLInputElement).type).toBe('password');
    await flush(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(view.query('.dsh-invest-connect-modal')).toBeNull();
    view.unmount();
  });

  test('shows the live warning after switching mode', async () => {
    const { api } = fakeApi({ executors: [{ id: 'binance', modes: ['testnet', 'live'], credentialFields: [{ key: 'apiKey', label: 'API Key' }] }] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    const mode = view.query('[data-testid="account-mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(mode, 'live');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(view.text()).toContain(t('trading.connect.liveWarning'));
    view.unmount();
  });

  test('changes the connect dialog mode to live', async () => {
    const { api } = fakeApi();
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'binance');
    const mode = view.query('[data-testid="account-mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(mode, 'live');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect((view.query('[data-testid="account-mode"]') as HTMLSelectElement).value).toBe('live');
    view.unmount();
  });

  test('shows a connected provider status', async () => {
    const { api } = fakeApi({ accounts: [account({ state: 'connected' })] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain(t('trading.provider.connected'));
    view.unmount();
  });

  test('supports a live-only provider and closes the backdrop', async () => {
    const { api } = fakeApi({ executors: [{ id: 'hyper', modes: ['live'], credentialFields: [{ key: 'wallet', label: 'Wallet' }] }] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'hyper');
    expect((view.query('[data-testid="account-mode"]') as HTMLSelectElement).value).toBe('live');
    await flush(() => { (view.query('.dsh-invest-connect-backdrop') as HTMLElement).click(); });
    expect(view.query('.dsh-invest-connect-modal')).toBeNull();
    view.unmount();
  });

  test('switches an existing account to live and defaults to human approval', async () => {
    const { api } = fakeApi({ accounts: [account()] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openEditor(view);
    const mode = view.query('li.dsh-invest-account-row select[aria-label="Execution mode"]') as HTMLSelectElement;
    await flush(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(mode, 'live');
      mode.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect((view.query('li.dsh-invest-account-row select[aria-label="Default risk mode"]') as HTMLSelectElement).value).toBe('human-approval');
    view.unmount();
  });

  test('creates an account for a provider card without credential fields', async () => {
    const { api, calls } = fakeApi({ executors: [{ id: 'wallet', modes: ['testnet', 'live'] }] });
    const view = mount(<TradingAccounts t={t} api={api} />);
    await flush(() => {});
    await openProvider(view, 'wallet');
    await fill(view, 'account-label', 'Fallback');
    await submitModal(view);
    expect(calls.find((call) => call.kind === 'create')?.value).toMatchObject({
      executorId: 'wallet', mode: 'testnet',
    });
    view.unmount();
  });
});
