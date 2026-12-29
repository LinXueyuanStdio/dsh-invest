/**
 * 新执行会话的 agent 面：把 Bridge 暴露成 `invest_action` 动作。
 *
 * 这些动作和界面走**同一条** `ExecutorSessionApi`：列表、创建、清单、inbox、提交
 * 都是同一份 view / bridge。命名用 `executor.*` 是为了与旧 `session.*`（legacy
 * runtime）区分；旧写入面退役后 `executor.*` 会接替 `session.*`。
 *
 * @module dsh-invest/host/trading/executor-actions
 */

import { executorMarketQuery, strategyRef } from 'dsh-invest-executor-api';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ActionCall } from 'dsh-invest-executor';
import type { ActionView, ExecutorSessionApi, ExecutorSessionView, InboxView, AccountQuery } from 'dsh-invest-executor-api';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import type { ActionRunContext } from '../../shared/actions.ts';
import type { SeedPositionInput, SeedPositionsInput } from '../../shared/trading/index.ts';
import type { AutomationPreview } from '../../shared/trading/automation-preview.ts';
import type { AutomationControl } from './automation-host.ts';
import { executorSessionViewOf } from './reveal.ts';

/**
 * 会话的只读扩展面。不属于 wire 的 `ExecutorSessionApi`，但由同一个门面提供，
 * agent 动作用它拿市场快照、诊断事件与会话文件路径。
 */
export interface ExecutorSessionReads {
  paths?: (executorSessionId: string) => Promise<unknown>;
  seedPositions?: (executorSessionId: string, input: SeedPositionsRequest) => Promise<ExecutorSessionView>;
}

export type ExecutorApiFor = (context?: ActionRunContext) => Promise<ExecutorSessionApi & ExecutorSessionReads>;

export interface ExecutorActionOptions {
  readonly automationsFor?: (context: ActionRunContext | undefined, id: string) => Promise<AutomationControl>;
  readonly confirmLiveAutomation?: (context: ActionRunContext, input: {
    readonly executorSessionId: string;
    readonly preview: AutomationPreview;
  }) => Promise<boolean>;
}

/** `executor.seed_positions` 的一个账户快照。 */
export interface SeedPositionsAccount extends SeedPositionsInput {
  readonly accountId: string;
}

/** `executor.seed_positions` 的参数体。 */
export interface SeedPositionsRequest {
  readonly accounts: readonly SeedPositionsAccount[];
}

/** `executor.read_snapshot` 默认不回的大段：要看必须显式 include。 */
const HEAVY_VIEW_KEYS = new Set(['strategyReports', 'actions', 'activity', 'turns']);

/** `executor.read_snapshot` 可以显式放大的一整段。 */
const SNAPSHOT_INCLUDES = ['strategyReports', 'actions', 'activity', 'turns', 'positions'] as const;

function numberInRange(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

function includeOf(value: unknown): Set<string> {
  if (value === undefined) return new Set();
  if (!Array.isArray(value)) throw new Error('include must be an array');
  const allowed = new Set<string>(SNAPSHOT_INCLUDES);
  const out = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || !allowed.has(entry)) {
      throw new Error(`include supports ${[...allowed].join(' / ')}`);
    }
    out.add(entry);
  }
  return out;
}

/** 渐进披露：默认把动作目录与事件窗口藏起来，订单/成交/回执只给尾页。 */
function compactViewOf(
  view: ExecutorSessionView,
  include: ReadonlySet<string>,
  limit: number,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(view) as Array<keyof ExecutorSessionView>) {
    if (HEAVY_VIEW_KEYS.has(key) && !include.has(key)) continue;
    out[key] = view[key];
  }
  if (Array.isArray(view.inbox)) {
    out['inbox'] = view.inbox.filter(item => item.status === 'pending')
      .sort((left, right) => left.time - right.time).slice(-limit);
  }
  if (!include.has('positions') && view.positions?.length > limit) {
    const omitted = new Set(view.positions.slice(0, -limit).map(position => position.accountId));
    out['accounts'] = view.accounts.map(account => omitted.has(account.accountId)
      ? { ...account, positionsComplete: false } : account);
  }
  for (const key of ['orders', 'fills', 'subscriptions', 'injects', 'reconcile', 'approvals', 'positions'] as const) {
    if (key === 'positions' && include.has('positions')) continue;
    const rows = out[key];
    if (!Array.isArray(rows)) continue;
    out[key] = rows.slice(-limit);
  }
  const countOf = (rows: unknown): number => Array.isArray(rows) ? rows.length : 0;
  out['counts'] = {
    accounts: countOf(view.accounts),
    executors: countOf(view.executors),
    positions: countOf(view.positions),
    orders: countOf(view.orders),
    fills: countOf(view.fills),
    inbox: countOf(view.inbox),
    actions: countOf(view.actions),
    activity: countOf(view.activity),
  };
  return out;
}

/** action 回执的摘要行：够认出是哪条、为什么排队；admission 细节走 detail:"full"。 */
function compactInboxOf(item: InboxView): Record<string, unknown> {
  return {
    actionId: item.actionId,
    actor: item.actor,
    ...(item.agentSessionId ? { agentSessionId: item.agentSessionId } : {}),
    ...(item.strategySessionId ? { strategySessionId: item.strategySessionId } : {}),
    name: item.name,
    status: item.status,
    ...(item.mode === undefined ? {} : { mode: item.mode }),
    ...(item.kind === undefined ? {} : { kind: item.kind }),
    ...(item.time === undefined ? {} : { time: item.time }),
    ...(item.executorId === undefined ? {} : { executorId: item.executorId }),
    ...(item.accountId === undefined ? {} : { accountId: item.accountId }),
    ...(item.result === undefined ? {} : { result: item.result }),
    ...(item.reason === undefined ? {} : { reason: item.reason }),
  };
}

/** 动作目录的摘要行：够回答「有哪些动作、要哪些参数」，不带整份 schema。 */
function compactActionOf(action: ActionView): Record<string, unknown> {
  const schema = action.inputSchema as { properties?: Record<string, unknown>; required?: readonly string[] } | undefined;
  const args = schema?.properties === undefined ? [] : Object.keys(schema.properties);
  return {
    name: action.name,
    owner: action.owner,
    riskClass: action.riskClass,
    available: action.available,
    kind: action.kind,
    pluginId: action.pluginId,
    mode: action.mode,
    target: action.target,
    ...(args.length === 0 ? {} : { args }),
    ...(schema?.required === undefined || schema.required.length === 0 ? {} : { required: schema.required }),
  };
}

function text(value: unknown, key: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`${key} is required`);
  return value;
}

function objectOf(value: unknown, key: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${key} must be an object`);
  return value as Record<string, unknown>;
}

const SESSION_INSTRUMENT_SCHEMA = {
  type: 'object',
  required: ['venue', 'ticker'],
  properties: {
    venue: { type: 'string', description: '行情 venue，例如 tencent / binance。' },
    ticker: { type: 'string', description: '交易面 ticker（源侧代码），例如 603667、sh588950、BTC/USDT。' },
    market: { type: 'string', description: '规范市场键，例如 stock / etf / spot / linear-usdt；多市场 venue 必填。' },
  },
} as const;

const EXECUTOR_CREATE_ACCOUNTS_SCHEMA = {
  type: 'array',
  minItems: 1,
  description: '执行会话里的账户，每项都是执行体。字段写全；executorId 从 executor.list 取。',
  items: {
    type: 'object',
    required: ['executorId', 'pluginId', 'kind', 'mode', 'venue', 'accountId', 'accountRef'],
    properties: {
      executorId: { type: 'string', description: '执行器 id，从 executor.list 取，例如 paper:tencent:stock。' },
      pluginId: { type: 'string', description: '执行器 provider 的插件 id，例如 tencent / binance。' },
      kind: { type: 'string', description: '账户品种，例如 stock / etf / spot / perp。' },
      mode: { type: 'string', enum: ['paper', 'testnet'], description: 'executor.create 只收 paper / testnet；live 账户在资产页连接。' },
      venue: { type: 'string', description: '行情 venue 与交易所/数据源身份，例如 tencent / binance。' },
      accountId: { type: 'string', description: '会话内的唯一账户 id（1–200 字符，不会自动生成），例如 paper:es_xxx:paper-tencent-stock。' },
      accountRef: { type: 'string', description: '宿主侧账户引用（1–200 字符，不会自动生成）；paper 可写 `paper:es_xxx:paper:tencent:stock`。' },
      instruments: {
        type: 'array',
        items: SESSION_INSTRUMENT_SCHEMA,
        description: '这个账户允许的标的；省略时按 strategy 的 symbolAllowlist 中同 venue 的项推导。',
      },
      initialCash: { type: 'number', minimum: 0, description: 'paper 账户的起始资金（权益对比基准）。live / testnet 忽略。' },
      leverage: { type: 'number', description: '衍生品账户的建议杠杆；现货账户省略。' },
      marginMode: { type: 'string', enum: ['cross', 'isolated'], description: '衍生品账户的保证金模式。' },
      positionMode: { type: 'string', enum: ['one-way', 'hedge'], description: '衍生品账户的持仓模式。' },
    },
  },
} as const;

const SEED_ACCOUNTS_SCHEMA = {
  type: 'array',
  minItems: 1,
  description: '要复刻的账户快照；必须覆盖这条会话里的每个账户，每个 accountId 只出现一次。',
  items: {
    type: 'object',
    required: ['accountId', 'cash', 'positions'],
    properties: {
      accountId: { type: 'string', description: '会话里的账户 id（executor.read_snapshot.accounts[].accountId）。' },
      cash: { type: 'number', description: '该账户当前的可用现金（不是初始资金）。' },
      positions: {
        type: 'array',
        items: {
          type: 'object',
          required: ['instrument', 'qty', 'avgPrice'],
          properties: {
            instrument: SESSION_INSTRUMENT_SCHEMA,
            qty: { type: 'number', description: '持仓数量（股 / 份），不是手数。' },
            avgPrice: { type: 'number', description: '券商成本价；不要填现价。' },
            sellableQty: { type: 'number', description: '当前可卖数量；缺省 = qty − todayQty。' },
            todayQty: { type: 'number', description: '今日买入、受 T+1 锁定的数量；缺省 0。' },
            frozenQty: { type: 'number', description: '挂单冻结的数量；缺省 0。' },
            markPrice: { type: 'number', description: '快照时的现价；缺省按当前行情标记。' },
          },
        },
      },
    },
  },
} as const;

function finiteNumber(value: unknown, key: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be a finite number`);
  return value;
}

function seedPositionsOf(value: unknown): SeedPositionsRequest {
  const input = objectOf(value, 'args');
  const rawAccounts = input['accounts'];
  if (!Array.isArray(rawAccounts) || rawAccounts.length === 0) {
    throw new Error('accounts must be a non-empty array');
  }
  const seenAccounts = new Set<string>();
  const accounts = rawAccounts.map((entry, index) => {
    const row = objectOf(entry, `accounts[${index}]`);
    const accountId = text(row['accountId'], `accounts[${index}].accountId`);
    if (seenAccounts.has(accountId)) throw new Error(`duplicate accountId ${accountId}`);
    seenAccounts.add(accountId);
    const cash = finiteNumber(row['cash'], `accounts[${index}].cash`);
    if (cash < 0) throw new Error(`accounts[${index}].cash must be non-negative`);
    const rawPositions = row['positions'];
    if (!Array.isArray(rawPositions)) throw new Error(`accounts[${index}].positions must be an array`);
    const positions = rawPositions.map((rawPosition, positionIndex): SeedPositionInput => {
      const prefix = `accounts[${index}].positions[${positionIndex}]`;
      const position = objectOf(rawPosition, prefix);
      const rawInstrument = objectOf(position['instrument'], `${prefix}.instrument`);
      const venue = text(rawInstrument['venue'], `${prefix}.instrument.venue`);
      const ticker = text(rawInstrument['ticker'], `${prefix}.instrument.ticker`);
      const market = rawInstrument['market'];
      if (market !== undefined && typeof market !== 'string') {
        throw new Error(`${prefix}.instrument.market must be a string`);
      }
      const qty = finiteNumber(position['qty'], `${prefix}.qty`);
      const avgPrice = finiteNumber(position['avgPrice'], `${prefix}.avgPrice`);
      if (qty <= 0) throw new Error(`${prefix}.qty must be positive`);
      if (avgPrice <= 0) throw new Error(`${prefix}.avgPrice must be positive`);
      const optional = (key: 'sellableQty' | 'todayQty' | 'frozenQty' | 'markPrice'): number | undefined => {
        const value = position[key];
        if (value === undefined) return undefined;
        const number = finiteNumber(value, `${prefix}.${key}`);
        if (number < 0 || (key === 'markPrice' && number === 0)) throw new Error(`${prefix}.${key} is out of range`);
        return number;
      };
      const sellableQty = optional('sellableQty');
      const todayQty = optional('todayQty');
      const frozenQty = optional('frozenQty');
      const markPrice = optional('markPrice');
      return {
        instrument: { venue, ticker, ...(market === undefined || market === '' ? {} : { market }) },
        qty,
        avgPrice,
        ...(sellableQty === undefined ? {} : { sellableQty }),
        ...(todayQty === undefined ? {} : { todayQty }),
        ...(frozenQty === undefined ? {} : { frozenQty }),
        ...(markPrice === undefined ? {} : { markPrice }),
      };
    });
    return { accountId, cash, positions };
  });
  return { accounts };
}

const AUTOMATION_ID = { type: 'string', description: '策略实例 UUID，预演、启动、重试都用同一个 id。' };
const AUTOMATION_FIELDS = {
  executorSessionId: { type: 'string' },
  id: AUTOMATION_ID,
  accountId: { type: 'string', description: '从 executor.read_snapshot 的 accounts 取会话内账户。' },
  instrument: { ...SESSION_INSTRUMENT_SCHEMA, required: ['venue', 'market', 'ticker'] },
  plan: {
    type: 'object', required: ['kind', 'qty'],
    description: 'grid 提供 lower、upper、levels、cycles。condition 提供 direction、threshold、side、price。定时策略提供 price、intervalMs、count，TWAP 和 VWAP 还需 side。不要自行计算 slices。',
    properties: {
      kind: { type: 'string', enum: ['grid', 'condition', 'dca', 'twap', 'vwap'] },
      qty: { type: 'number', description: 'VWAP 是计划总量，其余是每一笔的数量。' },
      side: { type: 'string', enum: ['buy', 'sell'] },
      price: { type: 'number', description: '委托限价' },
      direction: { type: 'string', enum: ['above', 'below'] },
      threshold: { type: 'number', description: '一分钟收盘价穿越阈值' },
      lower: { type: 'number' }, upper: { type: 'number' }, levels: { type: 'integer' }, cycles: { type: 'integer' },
      count: { type: 'integer' }, intervalMs: { type: 'integer', description: '毫秒，VWAP 要求整分钟。' },
    },
  },
  budget: { type: 'number', description: '计价币名义本金上限，合约必填。' },
  contract: {
    type: 'object', description: '仅合约必填，减仓时 side 与持仓方向相反。',
    required: ['direction', 'leverage', 'reduceOnly'],
    properties: {
      direction: { type: 'string', enum: ['long', 'short'] },
      leverage: { type: 'integer' }, reduceOnly: { type: 'boolean' },
    },
  },
};

/** 变更只能由当前绑定的对话发起，参数里的 actor / agentSessionId / confirmLive 不构成授权。 */
async function operatorView(apiFor: ExecutorApiFor, context: ActionRunContext, id: string) {
  context.signal?.throwIfAborted();
  const view = await (await apiFor(context)).snapshot(id);
  if (!context.sessionId || view.executorSessionId !== id || view.link.status !== 'linked'
    || !view.link.sessionIds?.includes(context.sessionId)) throw new Error('not-operator');
  if (view.status !== 'running') throw new Error('session-not-running');
  context.signal?.throwIfAborted();
  return view;
}

function addAutomationActions(
  add: (action: Parameters<ActionRegistry['register']>[0]) => void,
  apiFor: ExecutorApiFor, options: ExecutorActionOptions,
) {
  const controlFor = options.automationsFor;
  if (!controlFor) return;
  const required = ['executorSessionId', 'id', 'accountId', 'instrument', 'plan'];
  const scope = { executorSessionId: AUTOMATION_FIELDS.executorSessionId };
  const request = (args: unknown) => {
    const { executorSessionId, id, accountId, instrument, plan, contract, budget, reviewed } = objectOf(args, 'args');
    return {
      session: text(executorSessionId, 'executorSessionId'), reviewed,
      input: {
        id: text(id, 'id'), accountId: text(accountId, 'accountId'), instrument, plan,
        ...(contract === undefined ? {} : { contract }), ...(budget === undefined ? {} : { budget }),
      },
    };
  };
  add({
    name: 'executor.automation.list', side: 'host', title: '列出执行会话的自动策略和进度', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: scope },
    run: async (args, context) => {
      const session = text(objectOf(args, 'args').executorSessionId, 'executorSessionId');
      return (await controlFor(context, session)).list(session);
    },
  });
  add({
    name: 'executor.automation.preview', side: 'host', title: '预演策略的限价、数量、名义本金和资金占用', idempotency: 'pure',
    args: { type: 'object', required, properties: AUTOMATION_FIELDS },
    links: ['executor.automation.start'],
    run: async (args, context) => {
      const { session, input } = request(args);
      return (await controlFor(context, session)).preview(session, input);
    },
  });
  add({
    name: 'executor.automation.start', side: 'host', title: '启动已核对的自动策略，实盘另需用户确认和逐单审批',
    idempotency: 'mutable', class: 'display', timeoutMs: 180_000,
    args: {
      type: 'object', required, properties: {
        ...AUTOMATION_FIELDS,
        reviewed: { type: 'object', description: '原样传回 executor.automation.preview 的结果。实盘由宿主再次预演并请求用户确认。' },
      },
    },
    links: ['executor.link', 'executor.automation.preview', 'executor.automation.list', 'executor.automation.stop'],
    run: async (args, context) => {
      if (!context?.sessionId) throw new Error('not-operator');
      const { session, input, reviewed } = request(args);
      const view = await operatorView(apiFor, context, session);
      const account = view.accounts.find((item) => item.accountId === input.accountId);
      if (!account) throw new Error('account-mismatch');
      const control = await controlFor(context, session);
      context.signal?.throwIfAborted();
      if (account.mode !== 'live') return control.start(session, { ...input, ...(reviewed === undefined ? {} : { reviewed }) }, context.signal);
      if (view.policy?.mode !== 'human-approval') throw new Error('human-approval-required');
      if (!options.confirmLiveAutomation) throw new Error('live-confirm-required');
      // 用户看到的必须是本次会话重新预演得到的事实。确认后再次检查操作者和风险模式，
      // 再由 runtime.start 对比新的预演，防止审批期间资金、切片或账户发生改变。
      const preview = await control.preview(session, input);
      if (reviewed !== undefined && !isDeepStrictEqual(reviewed, preview)) throw new Error('preview-changed');
      context.signal?.throwIfAborted();
      if (await options.confirmLiveAutomation(context, { executorSessionId: session, preview }) !== true) {
        throw new Error('live-confirm-required');
      }
      const current = await operatorView(apiFor, context, session);
      if (current.policy?.mode !== 'human-approval') throw new Error('human-approval-required');
      if (!current.accounts.some((item) => item.accountId === input.accountId && item.mode === 'live'
        && item.executorId === account.executorId)) throw new Error('account-mismatch');
      return control.start(session, { ...input, reviewed: preview, confirmLive: true }, context.signal);
    },
  });
  add({
    name: 'executor.automation.stop', side: 'host', title: '停用自动策略，保留交易所已有挂单', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId', 'id'], properties: { ...scope, id: AUTOMATION_ID } },
    run: async (args, context) => {
      if (!context?.sessionId) throw new Error('not-operator');
      const argsRow = objectOf(args, 'args');
      const session = text(argsRow.executorSessionId, 'executorSessionId');
      const control = await controlFor(context, session);
      await operatorView(apiFor, context, session);
      return control.stop(session, text(argsRow.id, 'id'));
    },
  });
}

/** 注册 `executor.*` 动作；返回 disposer。 */
export function registerExecutorBridgeActions(
  registry: ActionRegistry, apiFor: ExecutorApiFor, options: ExecutorActionOptions = {},
): () => void {
  const disposers: Array<() => void> = [];
  disposers.push(registry.describe(
    'executor',
    '执行会话:executor.*;create/link 后先用 read_snapshot 读状态(默认精简,detail=full 才全量);动作 schema 用 list_actions(name=…),原始事件用 list_events,落盘路径用 read_paths,现价/合约规格用 read_market(instrument)，账户行情用 read_market(accountId,query);复刻已有持仓用 executor.seed_positions(仅新建的空 paper 会话);submit 提交的是执行会话里的 action,不是直接下单;subscribe/unsubscribe 一步开/关会话订阅(kind=alerts 收预警)。',
  ));
  const add = (action: Parameters<ActionRegistry['register']>[0]): void => {
    disposers.push(registry.register(action));
  };
  disposers.push(registry.describe('executor.api_key',
    '管理当前执行会话的第三方 API Key。可创建多把，分别删除。只把密钥交给可信策略，持有者共享整个会话的操作权限。'));
  for (const [operation, title, field] of [
    ['create', '创建具名 API Key。完整密钥仅在本次结果的 apiKey 字段返回，请妥善保存。', 'name'],
    ['list', '列出 API Key 名称、ID、尾号和创建时间', undefined],
    ['delete', '按 keyId 删除一把 API Key，使用该密钥的连接将失效', 'keyId'],
  ] as const) {
    add({
      name: 'executor.api_key.' + operation, title, side: 'host',
      idempotency: operation === 'list' ? 'pure' : 'mutable',
      args: {
        type: 'object', required: field ? ['executorSessionId', field] : ['executorSessionId'],
        properties: { executorSessionId: { type: 'string' }, ...(field ? { [field]: { type: 'string' } } : {}) },
      },
      run: async (args, context) => {
        const input = objectOf(args, 'args');
        const executorSessionId = text(input.executorSessionId, 'executorSessionId');
        const api = await apiFor(context);
        if (context?.sessionId) {
          const view = await api.snapshot(executorSessionId);
          if (view.executorSessionId !== executorSessionId || view.link.status !== 'linked'
            || !view.link.sessionIds?.includes(context.sessionId)) throw new Error('not-operator');
        }
        context?.signal?.throwIfAborted();
        if (operation === 'list' && api.listApiKeys) return { items: await api.listApiKeys(executorSessionId) };
        if (operation === 'delete' && api.deleteApiKey) {
          return { deleted: await api.deleteApiKey(executorSessionId, text(input.keyId, 'keyId')) };
        }
        if (operation === 'create' && api.createApiKey) {
          return api.createApiKey(executorSessionId, text(input.name, 'name'));
        }
        throw new Error('executor API keys unavailable');
      },
    });
  }

  if (options.automationsFor) {
    disposers.push(registry.describe('executor.automation',
      '网格、价格条件单、定投、TWAP 和 VWAP 用 executor.automation.preview 预演。绑定执行会话后用 start 启动、list 查进度、stop 停用。实盘启动要用户确认，每笔订单仍须审批。'));
    addAutomationActions(add, apiFor, options);
  }

  add({
    name: 'executor.list_sessions', side: 'host', title: '列出新的执行会话', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await apiFor(context)).list?.() ?? [],
  });

  for (const descriptor of [
    { name: 'executor.list_orders', side: 'host', idempotency: 'pure', title: '按账户查询委托与挂单', key: 'orders' },
    { name: 'executor.list_fills', side: 'host', idempotency: 'pure', title: '按委托分页查询成交', key: 'fills' },
    { name: 'executor.list_ledger_entries', side: 'host', idempotency: 'pure', title: '按账户与时间查询资金流水', key: 'ledger' },
  ] as const) {
    const { key, ...action } = descriptor;
    add({
      ...action,
      args: {
        type: 'object', required: ['executorSessionId', 'accountId'],
        properties: {
          executorSessionId: { type: 'string' }, accountId: { type: 'string' },
          instrument: { type: 'object' }, scope: { type: 'string', enum: ['session', 'account'] },
          clientOrderId: { type: 'string' }, orderId: { type: 'string' }, openOnly: { type: 'boolean' },
          from: { type: 'number' }, to: { type: 'number' }, cursor: { type: 'string' }, limit: { type: 'integer' },
        },
      },
      run: async (args, context) => {
        const value = objectOf(args, 'args');
        const executorSessionId = text(value['executorSessionId'], 'executorSessionId');
        const api = await apiFor(context);
        if (!api[key]) throw new Error('unsupported: ' + key);
        return api[key](executorSessionId, value as unknown as AccountQuery);
      },
    });
  }

  add({
    name: 'executor.read_snapshot', side: 'host', title: '读执行会话视图（默认精简）', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        executorSessionId: { type: 'string' },
        detail: { type: 'string', enum: ['compact', 'full'], description: 'full = 与旧版一致的全量视图' },
        include: {
          type: 'array', items: { type: 'string', enum: ['strategyReports', 'actions', 'activity', 'turns'] },
          description: '默认省略大段数据，strategyReports 为策略主动上报的最近记录',
        },
        limit: { type: 'number', description: 'orders/fills/inbox 的尾页条数；缺省 20，上限 200' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const view = await (await apiFor(context)).snapshot(id);
      if (value['detail'] === 'full') return view;
      const include = includeOf(value['include']);
      const limit = numberInRange(value['limit'], 20, 1, 200);
      return compactViewOf(view, include, limit);
    },
  });

  add({
    name: 'executor.list_actions', side: 'host', title: '列出执行会话里的 action（默认摘要）', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        executorSessionId: { type: 'string' },
        name: { type: 'string', description: '只读这一个动作的完整 schema' },
        detail: { type: 'string', enum: ['compact', 'full'], description: 'full = 旧版整份 schema 数组' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const actions = (await (await apiFor(context)).snapshot(id)).actions;
      if (value['detail'] === 'full') return actions;
      const name = value['name'];
      if (typeof name === 'string' && name !== '') {
        const found = actions.find((action) => action.name === name);
        if (found === undefined) throw new Error(`action-unknown: ${name}`);
        return found;
      }
      return actions.map(compactActionOf);
    },
  });

  add({
    name: 'executor.list_inbox', side: 'host', title: '列出执行会话的 action 回执(默认 pending,tail 20)', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        executorSessionId: { type: 'string' },
        actionId: { type: 'string', description: '按提交时的 actionId 查单条回执，省略 status 时匹配任意状态' },
        status: { type: 'string', description: 'pending(默认)/ claimed / settled' },
        limit: { type: 'number', description: '尾页条数;缺省 20,上限 200' },
        detail: { type: 'string', enum: ['compact', 'full'], description: 'full = 整条 InboxView(含 admission/target)' },
      },
    },
    returns: {
      type: 'object',
      required: ['items', 'total'],
      properties: {
        items: { type: 'array', items: { type: 'object' } },
        total: { type: 'integer', description: '该 status 下的总条数(不是本页)' },
        status: { type: 'string' },
      },
    },
    examples: [{ executorSessionId: 'es_xxx' }, { executorSessionId: 'es_xxx', status: 'settled' }],
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const executorSessionId = text(value['executorSessionId'], 'executorSessionId');
      const actionId = value['actionId'] === undefined ? undefined : text(value['actionId'], 'actionId');
      const status = value['status'] === undefined ? (actionId ? undefined : 'pending') : text(value['status'], 'status');
      const limit = numberInRange(value['limit'], 20, 1, 200);
      const rows = (await (await apiFor(context)).snapshot(executorSessionId)).inbox
        .filter(item => (!status || item.status === status) && (!actionId || item.actionId === actionId))
        .sort((left, right) => left.time - right.time);
      const page = rows.slice(-limit);
      return {
        items: value['detail'] === 'full' ? page : page.map(compactInboxOf),
        total: rows.length,
        status,
      };
    },
  });

  add({
    name: 'executor.list_events', side: 'host', title: '读执行会话的原始事件（已脱敏）', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        executorSessionId: { type: 'string' },
        fromSeq: { type: 'number', description: '起点（含）；返回范围内的尾页，完整回放时每段不超过 limit 条' },
        waitMs: { type: 'integer', minimum: 0, maximum: 1000, description: '从日志下一条开始读时，最多等多少毫秒，有新事件即返回' },
        toSeq: { type: 'number', description: '终点（含）；省略时取日志末条' },
        limit: { type: 'number', description: '最多几条；缺省 20，上限 200' },
        types: { type: 'array', items: { type: 'string' }, description: '精确 type 或 `order/*` 前缀' },
        includeData: { type: 'boolean', description: 'false = 只回 seq/type/time' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.events === undefined) throw new Error('this deployment cannot read executor events');
      const types = Array.isArray(value['types'])
        ? value['types'].filter((entry): entry is string => typeof entry === 'string')
        : undefined;
      return api.events(id, {
        ...(typeof value['waitMs'] === 'number' ? { waitMs: value['waitMs'] } : {}),
        ...(typeof value['fromSeq'] === 'number' ? { fromSeq: value['fromSeq'] } : {}),
        ...(typeof value['toSeq'] === 'number' ? { toSeq: value['toSeq'] } : {}),
        // 默认只看尾页 20 条、不带 data：事件体是诊断用的，正文按需 includeData:true。
        limit: typeof value['limit'] === 'number' ? value['limit'] : 20,
        ...(types === undefined || types.length === 0 ? {} : { types }),
        ...(typeof value['includeData'] === 'boolean' ? { includeData: value['includeData'] } : { includeData: false }),
      });
    },
  });

  add({
    name: 'executor.read_paths', side: 'host', title: '读执行会话的落盘路径（sqlite/锁）', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.paths === undefined) throw new Error('this deployment cannot resolve executor session paths');
      return api.paths(id);
    },
  });

  add({
    name: 'executor.read_market', side: 'host', title: '读取标的报价和规格，或按账户查询执行器公开行情', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        executorSessionId: { type: 'string' },
        accountId: { type: 'string', description: '与 query 一起提供，使用会话内该账户的执行器和环境' },
        query: {
          type: 'object', required: ['kind'], description: '与 instrument 二选一。bars 和 funding 需要 ticker，bars 还需要 timeframe。',
          properties: {
            kind: { type: 'string', enum: ['time', 'instruments', 'marks', 'fundingIntervals', 'bars', 'funding'] },
            ticker: { type: 'string' }, timeframe: { type: 'string' },
            from: { type: 'integer', description: '起始时间，Unix 毫秒（含）' },
            to: { type: 'integer', description: '结束时间，Unix 毫秒（含）' },
            limit: { type: 'integer', description: '每页 1–1000 条，默认 500' },
          },
        },
        instrument: {
          type: 'object', required: ['venue', 'ticker'],
          properties: {
            venue: { type: 'string', description: '行情 venue，例如 binance' },
            ticker: { type: 'string', description: '交易面 ticker，例如 BTC/USDT' },
            market: { type: 'string', description: '规范市场键，例如 linear-usdt；多市场会话必填' },
          },
        },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const executorSessionId = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (value['query'] !== undefined || value['accountId'] !== undefined) {
        if (value['instrument'] !== undefined) throw new Error('choose instrument or accountId + query');
        if (!api.readMarket) throw new Error('unsupported market query');
        return api.readMarket(executorSessionId, {
          accountId: text(value['accountId'], 'accountId'), query: executorMarketQuery(value['query']),
        });
      }
      const instrument = objectOf(value['instrument'], 'instrument');
      if (api.inspectMarket === undefined) throw new Error('this deployment cannot read executor market data');
      return api.inspectMarket(executorSessionId, {
        instrument: {
          venue: text(instrument['venue'], 'instrument.venue'),
          ticker: text(instrument['ticker'], 'instrument.ticker'),
          ...(typeof instrument['market'] === 'string' && instrument['market'] !== ''
            ? { market: instrument['market'] }
            : {}),
        },
      });
    },
  });

  add({
    name: 'executor.read_order_form', side: 'host', title: '读一个账户与标的的下单表单（只读）', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId', 'accountId', 'ticker'],
      properties: {
        executorSessionId: { type: 'string' },
        accountId: { type: 'string' },
        ticker: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const accountId = text(value['accountId'], 'accountId');
      const ticker = text(value['ticker'], 'ticker');
      const api = await apiFor(context);
      if (api.orderForm === undefined) throw new Error('this deployment cannot read executor order forms');
      return api.orderForm(id, { accountId, ticker });
    },
  });

  add({
    name: 'executor.create', side: 'host', title: '创建一个新的执行会话', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['accounts'],
      properties: {
        accounts: EXECUTOR_CREATE_ACCOUNTS_SCHEMA,
        sessionId: { type: 'string' },
        timezone: { type: 'string' },
        scheduler: { type: 'object' },
        riskMode: { type: 'string' },
        agentSessionId: { type: 'string' },
        strategyId: { type: 'string' },
        purpose: { type: 'string' },
      },
    },
    // 建完就把整页摆到用户眼前:刚创建的会话正是他要看的东西。
    reveal: executorSessionViewOf,
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (api.create === undefined) throw new Error('this deployment cannot create executor sessions');
      if (!Array.isArray(value['accounts'])) throw new Error('accounts is required');
      const agentSessionId = typeof value['agentSessionId'] === 'string' && value['agentSessionId'] !== ''
        ? value['agentSessionId']
        : context?.sessionId;
      return api.create({
        accounts: value['accounts'] as never,
        ...(typeof value['sessionId'] === 'string' && value['sessionId'] !== '' ? { sessionId: value['sessionId'] } : {}),
        ...(typeof value['timezone'] === 'string' ? { timezone: value['timezone'] } : {}),
        ...(value['scheduler'] === undefined ? {} : { scheduler: value['scheduler'] as never }),
        ...(typeof value['riskMode'] === 'string' ? { riskMode: value['riskMode'] } : {}),
        ...(agentSessionId === undefined || agentSessionId === '' ? {} : { agentSessionId }),
        ...(typeof value['strategyId'] === 'string' && value['strategyId'] !== '' ? { strategyId: value['strategyId'] } : {}),
        ...(value['purpose'] === 'live' || value['purpose'] === 'strategy' ? { purpose: value['purpose'] } : {}),
      });
    },
  });

  add({
    name: 'executor.seed_positions', side: 'host', title: '把纸面执行会话设成一份持仓快照（复刻持仓）', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'accounts'],
      properties: {
        executorSessionId: { type: 'string', description: '刚创建、还没有成交的纸面执行会话 id。' },
        accounts: SEED_ACCOUNTS_SCHEMA,
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.seedPositions === undefined) throw new Error('this deployment cannot seed executor positions');
      return api.seedPositions(id, seedPositionsOf(value));
    },
  });

  add({
    name: 'executor.submit', side: 'host', title: '提交一个执行会话 action', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'name', 'target'],
      properties: {
        executorSessionId: { type: 'string', description: '执行会话 id，例如 es_xxx；先用 executor.create 或 executor.list_sessions 拿。' },
        actionId: { type: 'string', description: '幂等键；省略时由宿主生成。' },
        name: { type: 'string', description: '要提交的 action 名；用 executor.list_actions 列出这条会话能用的名字。' },
        target: {
          type: 'object',
          description: '执行体；用 executor.list_actions 里同名 action 的 target 原样抄。',
          required: ['kind'],
          properties: {
            kind: { type: 'string', enum: ['executor', 'compose'], description: 'executor=账户动作，compose=会话动作（订阅/触发器）' },
            executorId: { type: 'string', description: 'kind=executor 时必填，例如 paper:binance:linear-usdt。' },
            accountId: { type: 'string', description: 'kind=executor 时必填，例如 paper:paper-binance-linear-usdt-20261207f。' },
            pluginId: { type: 'string' },
            mode: { type: 'string' },
            kindLabel: { type: 'string' },
          },
        },
        args: { type: 'object', description: '被提交 action 自己的参数；形状看 executor.list_actions 里那条 action 的 inputSchema。' },
        actor: { type: 'string', enum: ['agent', 'human', 'loop', 'automation'] },
        agentSessionId: { type: 'string' },
        admission: { type: 'string', enum: ['next-step', 'immediate', 'next-turn', 'inject'] },
        rationale: { type: 'string' },
      },
    },
    examples: [{
      executorSessionId: 'es_xxx',
      name: 'order.place',
      target: {
        kind: 'executor', executorId: 'paper:binance:linear-usdt',
        accountId: 'paper:paper-binance-linear-usdt-20261207f', pluginId: 'binance', mode: 'paper', kindLabel: 'perp',
      },
      args: {
        instrument: { venue: 'binance', ticker: 'NVDAUSDT', market: 'linear-usdt' },
        side: 'buy', type: 'limit', qty: '0.5', price: '130',
      },
    }],
    returns: {
      type: 'object',
      description: '受理回执；真正成交与否看 executor.read_snapshot 的 positions / orders',
      properties: {
        ok: { type: 'boolean' },
        actionId: { type: 'string' },
        status: { type: 'string', enum: ['queued', 'accepted', 'rejected'] },
      },
    },
    errors: ['bad-args', 'action-unknown', 'blocked-session', 'unknown-path', 'timeout'],
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const target = objectOf(value['target'], 'target');
      const actor = value['actor'] === 'human' || value['actor'] === 'loop' || value['actor'] === 'automation' ? value['actor'] : 'agent';
      const admission = value['admission'] === 'immediate' || value['admission'] === 'next-turn' || value['admission'] === 'inject'
        ? value['admission']
        : 'next-step';
      /*
       * agent 动作必须能归属到一个 agent session（compose 与日志闸门都按它判绑定）。
       * 调用方就是当前会话，所以默认取 context.sessionId；显式给的值优先。
       */
      const explicitAgent = value['agentSessionId'];
      if (value['name'] === 'message.send' && (actor !== 'agent' || !context?.sessionId ||
        (explicitAgent !== undefined && explicitAgent !== context.sessionId))) throw new Error('invalid message sender');
      const agentSessionId = typeof explicitAgent === 'string' && explicitAgent !== ''
        ? explicitAgent
        : context?.sessionId;
      if (actor === 'agent' && (agentSessionId === undefined || agentSessionId === '')) {
        throw new Error('agentSessionId is required for actor agent');
      }
      const call: ActionCall = {
        actionId: typeof value['actionId'] === 'string' && value['actionId'] !== '' ? value['actionId'] : randomUUID(),
        name: text(value['name'], 'name'),
        actor,
        admission,
        target: target as ActionCall['target'],
        args: value['args'] ?? {},
        ...(agentSessionId === undefined || agentSessionId === '' ? {} : { agentSessionId }),
        ...(typeof value['rationale'] === 'string' ? { rationale: value['rationale'] } : {}),
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.subscribe', side: 'host', title: '订阅执行会话数据', idempotency: 'mutable',
    args: {
      type: 'object', required: ['executorSessionId', 'kind'],
      properties: {
        executorSessionId: { type: 'string' },
        kind: { type: 'string', minLength: 1, description: '订阅 kind，例如 alerts / bars / quotes' },
        key: { type: 'object', description: 'kind 的结构化 key；alerts 用 { alertId? }' },
        agentSessionId: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const kind = text(value['kind'], 'kind');
      if (value['strategy'] !== undefined) throw new Error('strategy-key-required');
      const explicit = value['agentSessionId'];
      const agentSessionId = typeof explicit === 'string' && explicit !== '' ? explicit : context?.sessionId;
      if (agentSessionId === undefined || agentSessionId === '') {
        throw new Error('agentSessionId is required: this caller has no session id');
      }
      const call: ActionCall = {
        actionId: randomUUID(),
        name: 'subscribe',
        actor: 'agent',
        admission: 'next-step',
        target: { kind: 'compose' },
        args: { kind, key: value['key'] ?? {} },
        agentSessionId,
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.unsubscribe', side: 'host', title: '退订执行会话数据', idempotency: 'mutable',
    args: {
      type: 'object', required: ['executorSessionId', 'subscriptionId'],
      properties: {
        executorSessionId: { type: 'string' },
        subscriptionId: { type: 'string', minLength: 1 },
        agentSessionId: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const subscriptionId = text(value['subscriptionId'], 'subscriptionId');
      const explicit = value['agentSessionId'];
      const agentSessionId = typeof explicit === 'string' && explicit !== '' ? explicit : context?.sessionId;
      if (agentSessionId === undefined || agentSessionId === '') {
        throw new Error('agentSessionId is required: this caller has no session id');
      }
      const call: ActionCall = {
        actionId: randomUUID(),
        name: 'unsubscribe',
        actor: 'agent',
        admission: 'next-step',
        target: { kind: 'compose' },
        args: { subscriptionId },
        agentSessionId,
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.link', side: 'host', title: '把执行会话链接到 agent session', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' }, agentSessionId: { type: 'string' } } },
    // 连上之后把这一页摆到用户眼前（与 create 同一条 reveal）：标题末尾的连接状态就在那儿。
    reveal: executorSessionViewOf,
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (value['strategy'] !== undefined) throw new Error('strategy-key-required');
      if (api.link === undefined) throw new Error('this deployment cannot link executor sessions');
      const executorSessionId = text(value['executorSessionId'], 'executorSessionId');
      /*
       * 省略 agentSessionId = 连到**当前会话**：agent 刚创建的会话本来就该归它，
       * 而让它自己回答「我的 session id 是多少」既多余又容易填错。显式给了就照给的办
       * （人可能在替另一个会话连接）。
       */
      const explicit = value['agentSessionId'];
      const agentSessionId = typeof explicit === 'string' && explicit !== '' ? explicit : context?.sessionId;
      if (agentSessionId === undefined || agentSessionId === '') {
        throw new Error('agentSessionId is required: this caller has no session id');
      }
      if (await api.link(executorSessionId, { kind: 'agent', agentSessionId })) return { ok: true, executorSessionId };
      /*
       * 「已经连着」和「连不上」共用 API 的 false（link 不重复写 opened）。对 agent 来说
       * 前者不是失败 —— create 之后顺手再 link 一次是常见路径，回 false 会让它以为没连上
       * 而反复重试。读一次视图把这两者分开；读不到就照实说 false。
       */
      const current = await api.snapshot(executorSessionId).catch(() => undefined);
      const link = current?.link;
      const already = link?.status === 'linked' && (link.sessionIds ?? []).includes(agentSessionId);
      return already
        ? { ok: true, executorSessionId, alreadyLinked: true, ...(current?.title === undefined || current.title === '' ? {} : { title: current.title }) }
        : { ok: false, executorSessionId };
    },
  });

  add({
    name: 'executor.unlink', side: 'host', title: '解除 Agent 或策略实例关联', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' }, agentSessionId: { type: 'string' }, strategy: { type: 'object' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (api.unlink === undefined) throw new Error('this deployment cannot unlink executor sessions');
      const executorSessionId = text(value['executorSessionId'], 'executorSessionId');
      if (value['strategy'] !== undefined) {
        if (value['agentSessionId'] !== undefined) throw new Error('ambiguous participant');
        return { ok: await api.unlink(executorSessionId, strategyRef(value['strategy'])) };
      }
      if (!Object.hasOwn(value, 'agentSessionId')) return { ok: await api.unlink(executorSessionId) };
      const agentSessionId = text(value['agentSessionId'], 'agentSessionId');
      return { ok: await api.unlink(executorSessionId, { kind: 'agent', agentSessionId }) };
    },
  });

  add({
    name: 'executor.reconcile', side: 'host', title: '与 venue 对账一个执行会话', idempotency: 'pure', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.reconcile === undefined) throw new Error('this deployment cannot reconcile executor sessions');
      return api.reconcile(id);
    },
  });

  add({
    name: 'executor.stop', side: 'host', title: '停止一个执行会话', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.stop === undefined) throw new Error('this deployment cannot stop executor sessions');
      return { ok: await api.stop(id) };
    },
  });

  return () => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };
}
