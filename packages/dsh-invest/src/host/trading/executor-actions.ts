import type { AutomationView } from '../../shared/trading/automation.ts';
/**
 * 新执行会话的 agent 面：把 Bridge 暴露成 `invest_action` 动作。
 *
 * 这些动作和界面走**同一条** `ExecutorSessionApi`：列表、创建、清单、inbox、提交
 * 都是同一份 view / bridge。命名用 `executor.*` 是为了与旧 `session.*`（legacy
 * runtime）区分；旧写入面退役后 `executor.*` 会接替 `session.*`。
 *
 * @module dsh-invest/host/trading/executor-actions
 */

import { accountPage, accountQuery, ExecutorApiError, executorMarketQuery, strategyRef } from 'dsh-invest-executor-api';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ActionCall } from 'dsh-invest-executor';
import type { ActionView, ExecutorSessionAccountInput, ExecutorSessionApi, ExecutorSessionView, InboxView, AccountQuery } from 'dsh-invest-executor-api';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import { codedError, isActionErrorCode, type ActionRunContext, type InvestAction } from '../../shared/actions.ts';
import { validateArgs } from '../actions/args.ts';
import { FeedError } from '../feed/index.ts';
import { accountAssets, ACCOUNT_SECTIONS, readAccountSections } from './executor-assets.ts';
import { optionalInteger, requiredText, recordOf, stringsOf } from '../actions/inputs.ts';
import { INSTRUMENT_SCHEMA, instrumentOf, type ActionInstrument } from '../data/instrument-ref.ts';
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
  if (include.has('actions')) out['actions'] = view.actions?.map(actionResult);
  if (Array.isArray(view.inbox)) {
    out['inbox'] = view.inbox.filter(item => item.status === 'pending')
      .sort((left, right) => left.time - right.time).slice(-limit).map(actionResult);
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
    actionName: item.name,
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
    actionName: action.name,
    owner: action.owner,
    riskClass: action.riskClass,
    available: action.available,
    kind: action.kind,
    pluginId: action.pluginId,
    mode: action.mode,
    target: action.target,
    ...(args.length === 0 ? {} : { argumentNames: args }),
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

const EXECUTOR_CREATE_ACCOUNTS_SCHEMA = {
  type: 'array',
  minItems: 1,
  description: '执行会话里的账户，每项都是执行体。字段写全；executorId 从 executor.list 取。',
  items: {
    type: 'object',
    additionalProperties: false, required: ['executorId', 'pluginId', 'kind', 'mode', 'venue', 'accountId', 'accountRef'],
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
        items: INSTRUMENT_SCHEMA,
        description: '这个账户允许的标的；省略时按 strategy 的 instrumentAllowlist 中同 venue 的项推导。',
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
            instrument: INSTRUMENT_SCHEMA,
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
      const instrument = instrumentOf(position['instrument']);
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
        instrument,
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

function automationResult({ id, ...item }: AutomationView) {
  return { automationId: id, ...item };
}

function actionResult<T extends { readonly name: string }>({ name, ...item }: T) {
  return { actionName: name, ...item };
}

function keyResult<T extends { readonly keyId: string }>({ keyId, ...item }: T) {
  return { apiKeyId: keyId, ...item };
}

const AUTOMATION_ID = { type: 'string', description: '策略实例 UUID，预演、启动、重试都用同一个 id。' };
const AUTOMATION_FIELDS = {
  executorSessionId: { type: 'string' },
  automationId: AUTOMATION_ID,
  accountId: { type: 'string', description: '从 executor.read_snapshot 的 accounts 取会话内账户。' },
  instrument: INSTRUMENT_SCHEMA,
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
  const required = ['executorSessionId', 'automationId', 'accountId', 'instrument', 'plan'];
  const scope = { executorSessionId: AUTOMATION_FIELDS.executorSessionId };
  const request = (args: unknown) => {
    const { executorSessionId, automationId, accountId, instrument, plan, contract, budget, reviewed } = objectOf(args, 'args');
    return {
      session: text(executorSessionId, 'executorSessionId'), reviewed,
      input: {
        id: text(automationId, 'automationId'), accountId: text(accountId, 'accountId'), instrument, plan,
        ...(contract === undefined ? {} : { contract }), ...(budget === undefined ? {} : { budget }),
      },
    };
  };
  add({
    name: 'executor.automation.list', side: 'host', title: '列出执行会话的自动策略和进度', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: scope },
    run: async (args, context) => {
      const session = text(objectOf(args, 'args').executorSessionId, 'executorSessionId');
      return (await (await controlFor(context, session)).list(session)).map(automationResult);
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
        reviewed: {
          type: 'object',
          required: ['accountId', 'instrument', 'plan', 'budget', 'notional', 'reserved', 'currency', 'reserveCurrency', 'unit'],
          properties: {
            accountId: AUTOMATION_FIELDS.accountId, instrument: AUTOMATION_FIELDS.instrument,
            contract: AUTOMATION_FIELDS.contract, budget: AUTOMATION_FIELDS.budget,
            plan: { ...AUTOMATION_FIELDS.plan, properties: { ...AUTOMATION_FIELDS.plan.properties,
              slices: { type: 'array', items: { type: 'number' } },
            } },
            notional: { type: 'number' }, reserved: { type: 'number' },
            currency: { type: 'string' }, reserveCurrency: { type: 'string' }, unit: { type: 'string' },
            step: { type: 'number' }, priceStep: { type: 'number' }, leverageMax: { type: 'number' },
          },
          description: '原样传回 executor.automation.preview 的结果。实盘由宿主再次预演并请求用户确认。' },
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
      if (account.mode !== 'live') return automationResult(await control.start(session, { ...input, ...(reviewed === undefined ? {} : { reviewed }) }, context.signal));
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
      return automationResult(await control.start(session, { ...input, reviewed: preview, confirmLive: true }, context.signal));
    },
  });
  add({
    name: 'executor.automation.stop', side: 'host', title: '停用自动策略，保留交易所已有挂单', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId', 'automationId'], properties: { ...scope, automationId: AUTOMATION_ID } },
    run: async (args, context) => {
      if (!context?.sessionId) throw new Error('not-operator');
      const argsRow = objectOf(args, 'args');
      const session = text(argsRow.executorSessionId, 'executorSessionId');
      const control = await controlFor(context, session);
      await operatorView(apiFor, context, session);
      return automationResult(await control.stop(session, text(argsRow.automationId, 'automationId')));
    },
  });
}

/** 统一只读动作的取消、失败码和隐私边界，避免将交易所的原始异常回传给模型。 */
export function tradingRead(action: Omit<InvestAction, 'side' | 'idempotency'>): InvestAction {
  const schema = { ...action.args, additionalProperties: false };
  return {
    ...action, side: 'host', idempotency: 'pure', args: schema,
    errors: ['bad-args', 'unknown-path', 'not-implemented', 'data-unavailable'],
    async run(args, context) {
      context?.signal?.throwIfAborted();
      try {
        const invalid = validateArgs(schema, args);
        if (invalid) throw codedError('bad-args', invalid);
        const result = await action.run(args, context);
        context?.signal?.throwIfAborted();
        return result;
      } catch (error) {
        context?.signal?.throwIfAborted();
        if (!(error instanceof FeedError) && isActionErrorCode(recordOf(error)?.code)) throw error;
        if (error instanceof ExecutorApiError) {
          if (error.code === 'not-found') throw codedError('unknown-path', '未找到执行会话，请核对 executorSessionId');
          if (error.code === 'ledger-unsupported') {
            throw codedError('not-implemented', '此账户不提供资金流水，请先检查 executor.list_accounts 的 reads.ledger');
          }
          if (error.code === 'bad-body') throw codedError('bad-args', error.message);
        }
        const failure = codedError('data-unavailable', '暂时无法读取交易数据，请检查执行器或账户连接');
        // 私有 API 根据 cause 选择 HTTP 状态；不将上游细节写入可序列化的错误。
        if (error instanceof FeedError) Object.defineProperty(failure, 'cause', { value: error });
        throw failure;
      }
    },
  };
}

/** 与会话读取端口共用执行器的市场身份。 */
export function accountInstrument(view: ExecutorSessionView, accountId: string, ticker: string): ActionInstrument {
  const executor = view.executors.find(item => item.accountId === accountId);
  if (!executor) throw codedError('bad-args', '执行会话没有该账户的执行器');
  return { venue: executor.venue, market: executor.marketType ?? executor.kind, ticker };
}

/** 下游行情与表单端口只接收 ticker，进入端口前必须核对账户的场馆和市场。 */
async function checkAccountInstrument(
  api: ExecutorSessionApi, executorSessionId: string, accountId: string, instrument: ActionInstrument, signal?: AbortSignal,
) {
  const view = await api.snapshot(executorSessionId);
  signal?.throwIfAborted();
  const expected = accountInstrument(view, accountId, instrument.ticker);
  if (view.executorSessionId !== executorSessionId || expected.venue !== instrument.venue || expected.market !== instrument.market) {
    throw codedError('bad-args', 'instrument 的场馆和市场必须匹配执行会话内的账户');
  }
}

const SESSION_ACCOUNT_FIELDS = {
  executorSessionId: { type: 'string', description: '执行会话 id，从 executor.list_sessions 取' },
  accountId: { type: 'string', description: '会话内的账户 id，从 executor.list_accounts 取' },
};
const ACCOUNT_PAGE_FIELDS = {
  ...SESSION_ACCOUNT_FIELDS, scope: { type: 'string' }, asOfSeq: { type: 'integer' },
  items: { type: 'array', items: { type: 'object' } }, nextCursor: { type: 'string' }, complete: { type: 'boolean' },
};
const RANGE_FIELDS = {
  from: { type: 'integer', minimum: 0, description: '起始时间，Unix 毫秒（含）' },
  to: { type: 'integer', minimum: 0, description: '结束时间，Unix 毫秒（含）' },
};

/** 注册执行会话和会话账户查询动作；返回 disposer。 */
export function registerExecutorBridgeActions(
  registry: ActionRegistry, apiFor: ExecutorApiFor, options: ExecutorActionOptions = {},
): () => void {
  const disposers: Array<() => void> = [];
  disposers.push(registry.describe(
    'executor',
    '执行会话用 executor.create/link 后读 executor.read_snapshot。完整视图用 detail=full，动作结构用 executor.list_actions，原始事件用 executor.list_events，落盘路径用 executor.read_paths。账户用 executor.list_accounts 查找，再按 executorSessionId 和 accountId 读 executor.read_account、executor.list_positions。现价和规格用 executor.read_market({executorSessionId,instrument})，账户环境行情加 accountId、kind。仅新建空模拟会话可用 executor.seed_positions。executor.submit 提交会话动作，会话订阅与退订用 executor.subscribe 和 executor.unsubscribe。',
  ));
  const add = (action: Parameters<ActionRegistry['register']>[0]): void => {
    disposers.push(registry.register(action));
  };
  disposers.push(registry.describe('executor.api_key',
    '管理当前执行会话的第三方 API Key。可创建多把，分别删除。只把密钥交给可信策略，持有者共享整个会话的操作权限。'));
  for (const [operation, title, field] of [
    ['create', '创建具名 API Key。完整密钥仅在本次结果的 apiKey 字段返回，请妥善保存。', 'name'],
    ['list', '列出 API Key 名称、ID、尾号和创建时间', undefined],
    ['delete', '按 apiKeyId 删除一把 API Key，使用该密钥的连接将失效', 'apiKeyId'],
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
        if (operation === 'list' && api.listApiKeys) return { items: (await api.listApiKeys(executorSessionId)).map(keyResult) };
        if (operation === 'delete' && api.deleteApiKey) {
          return { deleted: await api.deleteApiKey(executorSessionId, text(input.apiKeyId, 'apiKeyId')) };
        }
        if (operation === 'create' && api.createApiKey) {
          return keyResult(await api.createApiKey(executorSessionId, text(input.name, 'name')));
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

  add(tradingRead({
    name: 'executor.list_accounts', title: '列出常驻实盘和工作区执行会话中的账户',
    args: {
      type: 'object',
      properties: { executorSessionId: { type: 'string', description: '指定时只看这一条执行会话，常驻实盘用 live' } },
    },
    returns: {
      type: 'object', required: ['scope', 'items', 'complete', 'failures'],
      properties: {
        scope: { type: 'string', enum: ['workspace', 'session'] }, scopeHint: { type: 'string' },
        items: { type: 'array', items: { type: 'object', properties: {
          ...SESSION_ACCOUNT_FIELDS, executorId: { type: 'string' }, venue: { type: 'string' }, mode: { type: 'string' },
          market: { type: 'string' }, label: { type: 'string' }, currency: { type: 'string' }, status: { type: 'string' },
          reads: { type: 'object', description: 'orders、fills 为可读范围，ledger 为 true 时才支持资金流水' },
        } } },
        complete: { type: 'boolean', description: '有会话读取失败时为 false，请查看 failures' },
        failures: { type: 'array', items: { type: 'object' } },
      },
    },
    examples: [{}, { executorSessionId: 'live' }],
    run: async (args, context) => {
      const requested = recordOf(args)?.executorSessionId === undefined ? undefined : requiredText(args, 'executorSessionId', 200);
      const api = await apiFor(context);
      context?.signal?.throwIfAborted();
      const sessions = requested ? [{ executorSessionId: requested }] : await api.list?.();
      if (!sessions) throw codedError('not-implemented', '此部署不提供执行会话列表');
      const items = [];
      const failures = [];
      for (const { executorSessionId } of sessions) {
        context?.signal?.throwIfAborted();
        try {
          const view = await api.snapshot(executorSessionId);
          if (view.executorSessionId !== executorSessionId) throw codedError('unknown-path', '执行会话不匹配');
          for (const { accountId, executorId, label, venue, mode, currency, reads } of view.accounts) {
            const executor = view.executors.find(item => item.accountId === accountId);
            items.push({
              executorSessionId, status: view.status, accountId, executorId, label, venue, mode, currency, reads,
              market: executor?.marketType ?? executor?.kind,
            });
          }
        } catch (error) {
          context?.signal?.throwIfAborted();
          if (requested) throw error;
          failures.push({ executorSessionId, code: 'data-unavailable' });
        }
      }
      return {
        scope: requested ? 'session' : 'workspace',
        scopeHint: requested ? '仅指定执行会话' : '常驻实盘与当前工作区的执行会话，账户由 executorSessionId 和 accountId 共同标识。',
        items, failures, complete: failures.length === 0,
      };
    },
  }));

  for (const { name, title, key } of [
    { name: 'executor.read_account', title: '按分区读取账户余额、权益、敞口、盈亏和对账记录', key: 'account' },
    { name: 'executor.list_positions', title: '分页读取账户持仓、标的和权重', key: 'positions' },
  ] as const) {
    add(tradingRead({
      name, title,
      args: {
        type: 'object', required: ['executorSessionId', 'accountId'],
        properties: {
          ...SESSION_ACCOUNT_FIELDS,
          ...(key === 'positions' ? {
            limit: { type: 'integer', minimum: 1, maximum: 200, description: '默认 20 条' },
            cursor: { type: 'string', description: '上一页的 nextCursor，保持账户和会话不变' },
          } : {
            sections: { type: 'array', minItems: 1, maxItems: ACCOUNT_SECTIONS.length,
              items: { type: 'string', enum: ACCOUNT_SECTIONS }, description: '默认 summary，可同时选择敞口、盈亏和对账记录' },
          }),
        },
      },
      links: ['executor.list_accounts', key === 'account' ? 'executor.list_positions' : 'executor.read_account'],
      returns: { type: 'object',
        required: key === 'account' ? ['executorSessionId', 'accountId', 'scope', 'sections', 'availableSections']
          : ['executorSessionId', 'accountId', 'scope', 'items', 'complete', 'total'],
        properties: key === 'account' ? {
          ...SESSION_ACCOUNT_FIELDS, scope: { type: 'string' }, asOfSeq: { type: 'integer' }, positionsComplete: { type: 'boolean' }, scopeHint: { type: 'string' },
          sections: { type: 'object' }, availableSections: { type: 'array', items: { type: 'string' } },
        } : { ...ACCOUNT_PAGE_FIELDS, positionsComplete: { type: 'boolean' }, scopeHint: { type: 'string' }, total: { type: 'integer' } },
        description: key === 'account'
        ? 'sections 含所选分区，availableSections 列出可选分区。持仓不完整或缺估值时 exposure 返回原因。'
        : 'items[].instrument 为标的，weight 为有符号持仓价值占权益比例，缺估值或权益不可用时为 null。分页用 nextCursor。' },
      examples: [{ executorSessionId: 'live', accountId: 'a1', ...(key === 'account' && { sections: ['summary', 'exposure'] }) }],
      run: async (args, context) => {
        const executorSessionId = requiredText(args, 'executorSessionId', 200);
        const accountId = requiredText(args, 'accountId', 200);
        const api = await apiFor(context);
        context?.signal?.throwIfAborted();
        const view = await api.snapshot(executorSessionId);
        const account = view.accounts.find(item => item.accountId === accountId);
        if (view.executorSessionId !== executorSessionId || !account) {
          throw codedError('unknown-path', '本会话不存在该账户，请用 executor.list_accounts 核对会话和账户');
        }
        const scope = {
          scope: 'session', executorSessionId, accountId, asOfSeq: view.asOfSeq, positionsComplete: account.positionsComplete,
          scopeHint: '仅此执行会话的快照。positionsComplete 表示快照持仓是否齐全，分页请看 nextCursor。',
        };
        if (key === 'account') {
          const sections = stringsOf(args, 'sections', ACCOUNT_SECTIONS.length) ?? ['summary'];
          return { ...scope, ...readAccountSections(view, account, sections) };
        }
        const positions = accountAssets(view, account).positions.map(p => p.row);
        const limit = optionalInteger(args, 'limit', 1, 200) ?? 20;
        const cursor = recordOf(args)?.cursor as string | undefined;
        const page = accountPage(positions, { accountId, limit, cursor }, view.asOfSeq, 'session');
        return { ...scope, ...page, total: positions.length };
      },
    }));
  }

  for (const { name, key, title } of [
    { name: 'executor.list_orders', title: '按账户查询委托与挂单', key: 'orders' },
    { name: 'executor.list_fills', title: '按账户或委托分页查询成交', key: 'fills' },
    { name: 'executor.list_ledger_entries', title: '按账户与时间查询资金流水，先确认 executor.list_accounts 的 reads.ledger 为 true', key: 'ledger' },
  ] as const) {
    add(tradingRead({
      name, title,
      args: {
        type: 'object', required: ['executorSessionId', 'accountId'],
        properties: {
          ...SESSION_ACCOUNT_FIELDS, ...RANGE_FIELDS, instrument: INSTRUMENT_SCHEMA,
          scope: { type: 'string', enum: ['session', 'account'], description: '默认 session 只看本会话。account 需要执行器支持全账户读取，实际范围以结果 scope 为准。' },
          ...(key === 'ledger' ? {} : { clientOrderId: { type: 'string' }, orderId: { type: 'string' } }),
          ...(key === 'orders' ? { openOnly: { type: 'boolean' } } : {}),
          cursor: { type: 'string', description: '沿用上页 nextCursor，保持筛选条件不变' },
          limit: { type: 'integer', minimum: 1, maximum: 200 },
        },
      },
      returns: { type: 'object', required: ['scope', 'items', 'complete'], properties: ACCOUNT_PAGE_FIELDS, description: 'scope 是实际读取范围，asOfSeq 是快照序号。' },
      examples: [{ executorSessionId: 'es_1', accountId: 'a1', limit: 20 }],
      links: ['executor.list_accounts', 'executor.read_account'],
      run: async (args, context) => {
        const executorSessionId = requiredText(args, 'executorSessionId', 200);
        const accountId = requiredText(args, 'accountId', 200);
        const { executorSessionId: _, instrument, ...filters } = args as AccountQuery & { executorSessionId: string; instrument?: unknown };
        const query = accountQuery({ ...filters, accountId, ...(instrument === undefined ? {} : { instrument: instrumentOf(instrument) }) });
        const api = await apiFor(context);
        context?.signal?.throwIfAborted();
        if (!api[key]) throw codedError('not-implemented', '执行器未提供 ' + key);
        const page = await api[key](executorSessionId, query);
        return { executorSessionId, accountId, ...page };
      },
    }));
  }

  add({
    name: 'executor.read_snapshot', side: 'host', title: '读执行会话视图（默认精简）', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        executorSessionId: { type: 'string' },
        detail: { type: 'string', enum: ['compact', 'full'], description: 'full = 全量视图' },
        include: {
          type: 'array', items: { type: 'string', enum: SNAPSHOT_INCLUDES },
          description: 'positions 展开全部持仓，strategyReports 为策略主动上报的最近记录',
        },
        limit: { type: 'number', description: 'orders/fills/inbox 的尾页条数；缺省 20，上限 200' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const view = await (await apiFor(context)).snapshot(id);
      if (value['detail'] === 'full') return { ...view, actions: view.actions?.map(actionResult), inbox: view.inbox?.map(actionResult) };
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
        actionName: { type: 'string', description: '只读这一个动作的完整 schema' },
        detail: { type: 'string', enum: ['compact', 'full'], description: 'full = 旧版整份 schema 数组' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const actions = (await (await apiFor(context)).snapshot(id)).actions;
      if (value['detail'] === 'full') return actions.map(actionResult);
      const name = value['actionName'];
      if (typeof name === 'string' && name !== '') {
        const found = actions.find((action) => action.name === name);
        if (found === undefined) throw new Error(`action-unknown: ${name}`);
        return actionResult(found);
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
        items: value['detail'] === 'full' ? page.map(actionResult) : page.map(compactInboxOf),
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

  add(tradingRead({
    name: 'executor.read_market', title: '读会话标的报价与规格，或按账户环境查询执行器行情',
    examples: [
      { executorSessionId: 'es_1', instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'BTCUSDT' } },
      { executorSessionId: 'es_1', accountId: 'a1', kind: 'time' },
    ],
    links: ['executor.list_accounts', 'data.search_instrument', 'executor.read_order_form'],
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: {
        ...SESSION_ACCOUNT_FIELDS, ...RANGE_FIELDS, instrument: INSTRUMENT_SCHEMA,
        kind: {
          type: 'string', enum: ['time', 'instruments', 'marks', 'fundingIntervals', 'bars', 'funding'],
          description: '省略时只传 executorSessionId 和 instrument 查报价与规格。指定时须带 accountId，bars 和 funding 还要 instrument，bars 还要 timeframe。',
        },
        timeframe: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'bars 和 funding 每页条数，默认 500' },
      },
    },
    run: async (args, context) => {
      const executorSessionId = requiredText(args, 'executorSessionId', 200);
      const { executorSessionId: _, accountId, instrument: rawInstrument, ...fields } = recordOf(args)!;
      const instrument = rawInstrument === undefined ? undefined : instrumentOf(rawInstrument);
      if (fields.kind === undefined) {
        if (!instrument || accountId !== undefined || Object.keys(fields).length) {
          throw codedError('bad-args', '查报价与规格请只传 executorSessionId 和 instrument，查账户行情还需 accountId 和 kind');
        }
        const api = await apiFor(context);
        context?.signal?.throwIfAborted();
        if (!api.inspectMarket) throw codedError('not-implemented', '执行器不支持读取报价与规格');
        const inspection = recordOf(await api.inspectMarket(executorSessionId, { instrument }));
        if (!inspection) throw codedError('data-unavailable', '未能读取标的报价和规格');
        const { instrument: _instrument, ...result } = inspection;
        return { ...result, executorSessionId, instrument };
      }
      const id = requiredText(args, 'accountId', 200);
      const query = executorMarketQuery({ ...fields, ...(instrument ? { ticker: instrument.ticker } : {}) });
      const api = await apiFor(context);
      context?.signal?.throwIfAborted();
      if (!api.readMarket) throw codedError('not-implemented', '执行器不支持账户行情');
      if (instrument) await checkAccountInstrument(api, executorSessionId, id, instrument, context?.signal);
      const result = await api.readMarket(executorSessionId, { accountId: id, query });
      return { executorSessionId, accountId: id, ...(instrument ? { instrument } : {}), ...result };
    },
  }));

  add(tradingRead({
    name: 'executor.read_order_form', title: '读一个账户与标的的下单表单（只读）',
    links: ['executor.list_accounts', 'executor.read_market', 'executor.list_actions'],
    args: {
      type: 'object', required: ['executorSessionId', 'accountId', 'instrument'],
      properties: { ...SESSION_ACCOUNT_FIELDS, instrument: INSTRUMENT_SCHEMA },
    },
    run: async (args, context) => {
      const id = requiredText(args, 'executorSessionId', 200);
      const accountId = requiredText(args, 'accountId', 200);
      const instrument = instrumentOf(recordOf(args)?.instrument);
      const api = await apiFor(context);
      context?.signal?.throwIfAborted();
      if (!api.orderForm) throw codedError('not-implemented', '执行器不支持读取下单表单');
      await checkAccountInstrument(api, id, accountId, instrument, context?.signal);
      return api.orderForm(id, { accountId, ticker: instrument.ticker });
    },
  }));

  add({
    name: 'executor.create', side: 'host', title: '创建一个新的执行会话', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', additionalProperties: false, required: ['accounts'],
      properties: {
        accounts: EXECUTOR_CREATE_ACCOUNTS_SCHEMA,
        executorSessionId: { type: 'string' },
        timezone: { type: 'string' },
        scheduler: { type: 'object', required: ['kind'], properties: {
          kind: { type: 'string', enum: ['every', 'cron', 'rrule'] },
          everyMs: { type: 'integer', minimum: 1 }, expression: { type: 'string' },
          timeZone: { type: 'string' }, rrule: { type: 'string' },
        } },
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
        accounts: value['accounts'].map((raw, i) => {
          const { instruments, ...account } = objectOf(raw, 'accounts[' + i + ']') as
            unknown as Omit<ExecutorSessionAccountInput, 'instruments'> & { instruments?: unknown[] };
          if (instruments !== undefined && !Array.isArray(instruments)) throw codedError('bad-args', 'instruments 必须为数组');
          return { ...account, ...(instruments && { instruments: instruments.map(instrumentOf) }) };
        }),
        ...(value['executorSessionId'] === undefined ? {} : { sessionId: requiredText(value, 'executorSessionId', 200) }),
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
      type: 'object', required: ['executorSessionId', 'actionName', 'target'],
      properties: {
        executorSessionId: { type: 'string', description: '执行会话 id，例如 es_xxx；先用 executor.create 或 executor.list_sessions 拿。' },
        actionId: { type: 'string', description: '幂等键；省略时由宿主生成。' },
        actionName: { type: 'string', description: '要提交的 action 名；用 executor.list_actions 列出这条会话能用的名字。' },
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
        actionArgs: { type: 'object', additionalProperties: true, description: '被提交 action 自己的参数；形状看 executor.list_actions 里那条 action 的 inputSchema。' },
        actor: { type: 'string', enum: ['agent', 'human', 'loop', 'automation'] },
        agentSessionId: { type: 'string' },
        admission: { type: 'string', enum: ['next-step', 'immediate', 'next-turn', 'inject'] },
        rationale: { type: 'string' },
      },
    },
    examples: [{
      executorSessionId: 'es_xxx',
      actionName: 'order.place',
      target: {
        kind: 'executor', executorId: 'paper:binance:linear-usdt',
        accountId: 'paper:paper-binance-linear-usdt-20261207f', pluginId: 'binance', mode: 'paper', kindLabel: 'perp',
      },
      actionArgs: {
        instrument: { venue: 'binance', ticker: 'NVDAUSDT', market: 'linear-usdt' },
        side: 'buy', type: 'limit', qty: '0.5', price: '130',
      },
    }],
    returns: {
      type: 'object', required: ['ok', 'actionId', 'status'],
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
      if (value['actionName'] === 'message.send' && (actor !== 'agent' || !context?.sessionId ||
        (explicitAgent !== undefined && explicitAgent !== context.sessionId))) throw new Error('invalid message sender');
      const agentSessionId = typeof explicitAgent === 'string' && explicitAgent !== ''
        ? explicitAgent
        : context?.sessionId;
      if (actor === 'agent' && (agentSessionId === undefined || agentSessionId === '')) {
        throw new Error('agentSessionId is required for actor agent');
      }
      const call: ActionCall = {
        actionId: typeof value['actionId'] === 'string' && value['actionId'] !== '' ? value['actionId'] : randomUUID(),
        name: text(value['actionName'], 'actionName'),
        actor,
        admission,
        target: target as ActionCall['target'],
        args: value['actionArgs'] ?? {},
        ...(agentSessionId === undefined || agentSessionId === '' ? {} : { agentSessionId }),
        ...(typeof value['rationale'] === 'string' ? { rationale: value['rationale'] } : {}),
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
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' }, agentSessionId: { type: 'string' }, strategy: { type: 'object', required: ['kind', 'strategySessionId'], properties: {
        kind: { type: 'string', enum: ['strategy'] }, strategySessionId: { type: 'string' },
      } } } },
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
