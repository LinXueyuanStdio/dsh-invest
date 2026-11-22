/**
 * 交易动作：`account.*` / `strategy.*` / `session.*` / `trade.*` / `risk.*`。
 *
 * 全部动作进同一个 `invest_action` 工具，**没有人类专属动作**：界面能做的，agent
 * 都能做。唯一保留的边界是「谁的所有物」——会话只对自己创建的 Executor Session 有写权限
 * （`operatorFailure`），那是防跨会话串扰，不是防 agent。
 *
 * @module dsh-invest/host/trading/actions
 */

import { randomUUID } from 'node:crypto';
import type { ActionRunContext } from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import {
  parseAccount,
  parseAllocation,
  parseStrategy,
  slugOf,
  type Allocation,
  type OrderIntent,
  type RiskApprovalRequest,
  type ApprovalOutcome,
  type ExecutorSessionExecution,
  type CreateExecutorSessionExecution,
  type SignalKind,
  type SignalSeverity,
  type Strategy,
  accountIdOfExecutorSession, accountIdsOfExecutorSession, type ExecutorSession, executionForAccount} from '../../shared/trading/index.ts';
import { probeEgressIp } from './egress.ts';
import { StrategyInUseError, type TradingRuntime } from './runtime.ts';
import { RECONCILE_POLICIES } from './reconcile-policy.ts';
import { executorSessionViewOf } from './reveal.ts';
import type { CredentialValues } from './credentials.ts';

/**
 * 工具参数里的凭据对象收窄成 `CredentialValues`。
 *
 * 只收字符串值：数字/对象混进来会被执行器当成"有这个字段但值不对"，
 * 与其让它在 fetch 里变成一个 `[object Object]`，不如在这里丢掉。
 * @param raw - 工具参数里的 `credentials`。
 * @returns 凭据字典；没有或形状不对时 undefined。
 */
function secretValuesOf(raw: unknown): CredentialValues | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value !== '') values[key] = value;
  }
  return Object.keys(values).length === 0 ? undefined : values;
}

/** 策略/账户 slug 的合法形状（与 `parseStrategy` 同一条规则）。 */
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{2,48}$/;

/**
 * 从名字生成 slug；生成不出来返回 undefined（不抛）。
 *
 * `slugOf` 对「全是中文/emoji」的名字会抛 `slug is empty` —— 在动作层那会变成一条
 * 看不出哪里错的 `script-error`。这里把「转写不出来」与「slug 不合法」分开表达。
 * @param name - 名字。
 * @returns 合法 slug 或 undefined。
 */
function safeSlug(name: string): string | undefined {
  try {
    const slug = slugOf(name);
    return SLUG_PATTERN.test(slug) ? slug : undefined;
  } catch {
    return undefined;
  }
}

/** 运行时解析器。 */
export type RuntimeFor = (context?: ActionRunContext) => TradingRuntime | Promise<TradingRuntime>;

/** 审批入口参数。 */
/** 宿主审批桥：入参是这次要人确认的意图，出参是订单门认的结论。 */
export type ApprovalRequest = RiskApprovalRequest;

/**
 * 造一条「启动 Executor Session」的审批请求。
 *
 * 审批卡片要回答「哪条 Executor Session、哪种模式、哪个账户、什么风控」，所以这里把账户名
 * 一并读出来；读不到账户只少一行，不阻止审批（Executor Session 本身仍然存在）。
 * @param rt - 当前工作区运行时。
 * @param executorSession - 要启动的 Executor Session。
 * @returns 带人读字段的审批请求。
 */
async function startApprovalRequest(rt: TradingRuntime, executorSession: ExecutorSession): Promise<RiskApprovalRequest> {
  const execution = executorSession.execution;
  const accountId = execution.kind === 'backtest' ? undefined : accountIdOfExecutorSession(executorSession);
  const account = accountId === undefined
    ? undefined
    : (await rt.accounts.read()).items.find((item) => item.id === accountId);
  return {
    kind: 'session-start',
    executorSessionId: executorSession.id,
    executorSessionName: executorSession.name,
    riskRuleId: executorSession.riskRuleId,
    execution: execution.kind,
    ...(account === undefined ? {} : { accountLabel: account.label }),
  };
}

export type ApprovalBroker = (
  request: RiskApprovalRequest,
  context?: ActionRunContext,
) => Promise<ApprovalOutcome>;

/** 注册选项。 */
export interface TradingActionOptions {
  readonly approve?: ApprovalBroker;
  /** 出口 IP 探测用的出站实现（测试注入；缺省全局 fetch）。 */
  readonly fetchImpl?: typeof fetch;
  /**
   * 一个会话是否还活着（宿主 `ctx.sessions` 能回答）。
   *
   * 只用来决定「策略被占」这条失败该说成哪一种：会话已经结束 → 可以问人要不要接管；
   * 还开着 → 不要抢。省略（或返回 undefined）时如实说「无法判断」，**不猜**。
   */
  readonly sessionAlive?: (sessionId: string) => boolean | undefined;
  /** 新 JSONL 会话的创建入口；paper/live 走它，回测仍走旧 runtime。 */
  readonly createNewExecutorSession?: (input: {
    readonly strategyId: string;
    readonly name: string;
    readonly execution: CreateExecutorSessionExecution;
    readonly sessionId?: string;
    readonly cwd?: string;
    readonly riskRuleId?: string;
  }) => Promise<unknown>;
  /** 这个 id 是否已经是新 JSONL 会话（session.start 对它是幂等成功）。 */
  readonly isNewExecutorSession?: (executorSessionId: string, context?: ActionRunContext) => Promise<boolean>;
  pauseNewExecutorSession?: (executorSessionId: string, context?: ActionRunContext) => Promise<boolean>;
  resumeNewExecutorSession?: (executorSessionId: string, context?: ActionRunContext) => Promise<boolean>;
  stopNewExecutorSession?: (executorSessionId: string, context?: ActionRunContext) => Promise<boolean>;
  statusNewExecutorSession?: (executorSessionId: string, context?: ActionRunContext) => Promise<unknown>;
  listNewExecutorSessions?: (context?: ActionRunContext) => Promise<readonly unknown[]>;
}

/** 注册结果：撤销全部动作。 */
export function registerTradingActions(registry: ActionRegistry, runtimeFor: RuntimeFor, options: TradingActionOptions = {}): () => void {
  const disposers: Array<() => void> = [];
  const add = (
    action: Parameters<ActionRegistry['register']>[0],
  ): void => {
    disposers.push(registry.register(action));
  };
  const runtime = (context?: ActionRunContext): Promise<TradingRuntime> => Promise.resolve(runtimeFor(context));
  /**
   * 这条 Executor Session 归谁：不属于调用方会话时给出 `not-operator`，并说清下一步。
   *
   * 两种「不属于」必须分开：操作者的会话**已经消失**（宿主重启、窗口关掉、会话被删）
   * 时放行，让下一个会话领养 —— 否则这条 Executor Session 永远停在「只有那个已消失的会话能操作」，
   * 连停都停不了；会话**还开着**时才拒绝，并在消息里给出该问什么。
   * 拿不到会话服务时按「还开着」处理（fail closed）：宁可让 agent 去问人，也不
   * 悄悄把一个活会话正在用的 Executor Session 交出去。
   * @param rt - 运行时。
   * @param executorSessionId - Executor Session id。
   * @param context - 本次调用。
   * @returns 业务拒绝；可以操作时 undefined。
   */
  const operatorFailure = (rt: TradingRuntime, executorSessionId: string, context?: ActionRunContext): { ok: false; code: string; message: string } | undefined => {
    const executorSession = rt.status(executorSessionId);
    if (executorSession.status === 'interrupted') return undefined;
    if (executorSession.sessionId === '' || context?.sessionId === executorSession.sessionId) return undefined;
    if (options.sessionAlive?.(executorSession.sessionId) === false) return undefined;
    return {
      ok: false,
      code: 'not-operator',
      message: `executorSession ${executorSessionId} 属于会话 ${executorSession.sessionId}，那个会话现在还开着。`
        + '不要抢：在那个会话里继续；如果你想在这里接管，先用 ask_user_question 问用户，'
        + '并说明「接管要先在那个会话里 session.stop 掉这个执行会话，再在这里新开一条」。',
    };
  };

  /**
   * 把「策略被别人占着」翻译成 agent 能照着做的一条说明。
   *
   * 三种情况必须分开说，含糊成一句 `strategy-in-use` 的后果是 agent 去新建一条
   * 策略绕开 —— 用户原来的 Executor Session 与成交历史就断在那里了：
   *  · 占着它的会话已经结束（宿主重启/进程退出）→ 问人要不要接管；
   *  · 那个会话还开着 → 不要抢，回那个会话继续，或新建；
   *  · 拿不到会话服务 → 只说不知道，让 agent 去问人。
   * @param error - 运行时抛出的值。
   * @param strategyId - 要挂的策略。
   * @param context - 本次调用的上下文（用来写清「当前会话」）。
   * @returns 带码与新消息的错误；不是「被占用」时 undefined。
   */
  const guideStrategyInUse = (
    error: unknown,
    strategyId: string,
    context?: ActionRunContext,
  ): Error | undefined => {
    if (!(error instanceof StrategyInUseError)) return undefined;
    const holder = error.attachedSessionId;
    const alive = options.sessionAlive?.(holder);
    const state = alive === true
      ? `持有它的会话 ${holder} 还开着`
      : alive === false
        ? `持有它的会话 ${holder} 已经结束（宿主重启或进程退出）`
        : `持有它的会话是 ${holder}，但拿不到会话服务，无法确认它是否还在`;
    const ask = alive === true
      ? '用 ask_user_question 告诉用户这条策略正被另一个会话使用，问是在那个会话里继续，还是新建一条策略；不要自己抢。'
      : '用 ask_user_question 问用户：「要不要把这条策略（和它的执行会话）绑到当前会话？」';
    const takeover = alive === true
      ? '只有用户明确要求接管时，才 strategy.detach → strategy.attach。'
      : '同意后依次：strategy.detach → strategy.attach；再用 session.list 找出这条策略的执行会话，'
        + '对 created/paused/interrupted 的那条调 session.resume（谁 resume 谁成为操作者）。';
    const guided = new Error(
      `strategy-in-use:策略 ${strategyId} 已挂在另一个会话上（${state}）。`
      + `${context?.sessionId === undefined ? '' : `当前会话是 ${context.sessionId}。`}`
      + `${ask}${takeover}不要新建一条同名策略来绕开：那个执行会话的成交与日志都挂在原策略下。`,
    );
    guided.name = 'StrategyInUseError';
    return Object.assign(guided, { code: 'strategy-in-use' });
  };

  /**
   * 挂载策略，并在「被占用」时给出上面那段指引。
   *
   * 三个调用点（`strategy.create` 的自动挂载、`session.create` 的自动挂载、
   * `strategy.attach`）都走这里：一个地方漏了，agent 就会在其中一条路径上重新
   * 看到不带指引的 `strategy-in-use`。
   * @param rt - 运行时。
   * @param strategyId - 策略 id。
   * @param sessionId - 目标会话。
   * @param context - 本次调用的上下文。
   * @returns 挂载结果。
   */
  const attachStrategy = async (
    rt: TradingRuntime,
    strategyId: string,
    sessionId: string,
    context?: ActionRunContext,
  ): Promise<{ value: Strategy; revision: number }> => {
    try {
      return await rt.attachStrategy(strategyId, sessionId);
    } catch (error) {
      throw guideStrategyInUse(error, strategyId, context) ?? error;
    }
  };

  add({
    name: 'account.list', side: 'host', title: '列出交易账户', args: { type: 'object' },
    idempotency: 'pure',
    run: async (_args, context) => {
      const snapshot = await (await runtime(context)).accounts.read();
      // paper 是每条 Executor Session 的内部账，不出现在账户列表/动作里。
      return { ...snapshot, items: snapshot.items.filter((account) => account.mode !== 'paper') };
    },
  });
  add({
    name: 'account.status', side: 'host', title: '读一个交易账户', idempotency: 'pure',
    args: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    run: async (args, context) => {
      const rt = await runtime(context);
      const snapshot = await rt.accounts.read();
      const account = snapshot.items.find((item) => item.id === (args as { accountId: string }).accountId);
      // per-Executor Session 纸面账户不属于可查询的账户面；Executor Session 自己的视图走 accountSummary(accountId, executorSessionId)。
      if (account === undefined || account.mode === 'paper') return null;
      return { ...account, summary: await rt.accountSummary(account.id), positions: await rt.accountPositions(account.id) };
    },
  });
  add({
    name: 'account.create', side: 'host', title: '创建交易账户',
    idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['label', 'mode'],
      properties: {
        /** 省略时按 label 生成（agent 不需要自己编 id）。 */
        id: { type: 'string' }, label: { type: 'string' }, executorId: { type: 'string' },
        mode: { type: 'string', enum: ['paper', 'testnet', 'live'] },
        /** 省略时读当前集合的 revision：创建仍是 CAS，只是不必先读一遍。 */
        baseRevision: { type: 'number' },
        balance: { type: 'number' }, defaultRiskRuleId: { type: 'string' },
        /* 衍生品账户的执行设置；创建时给全，之后用 account.update 改。 */
        leverage: { type: 'number' }, marginMode: { type: 'string', enum: ['cross', 'isolated'] },
        positionMode: { type: 'string', enum: ['one-way', 'hedge'] },
        /** 执行器声明的凭据字段。**值会留在会话记录里**，见 §15 的告知义务。 */
        credentials: { type: 'object' },
      },
    },
    run: async (args, context) => {
      const value = args as Record<string, unknown>;
      const rt = await runtime(context);
      const snapshot = await rt.accounts.read();
      const label = typeof value.label === 'string' ? value.label.trim() : '';
      if (label === '') throw new Error('account.label is required');
      const mode = value.mode;
      // 全局 paper 账户已移除：paper 只在 Executor Session 创建时生成。
      if (mode === 'paper') throw new Error('paper-account-removed');
      const executorId = typeof value.executorId === 'string' && value.executorId !== ''
        ? value.executorId
        : undefined;
      // paper 已按 venue 拆分；不再有通用的 paper 可回落（用 executor.list 查）。
      if (executorId === undefined) throw new Error('account.executorId is required (paper uses paper:<venue>)');
      // paper 执行器只服务 Executor Session 自己的纸面账户，不能挂在用户账户上。
      if (executorId.startsWith('paper:')) throw new Error('paper-account-removed');
      /*
       * 中文/emoji 名字转写不出 slug（`slugOf` 会抛），但账户 id 只是文件名与
       * 外键，不值得为它挡住一次创建：回落到 `<mode>-<短随机>`，之后仍可改 label。
       */
      const slug = safeSlug(label) ?? `${String(mode)}-${randomUUID().replaceAll('-', '').slice(0, 8)}`;
      const parsed = parseAccount({
        ...value,
        id: typeof value.id === 'string' && value.id !== '' ? value.id : `acct_${slug}`,
        executorId,
      });
      if (!parsed.ok) throw new Error(parsed.message);
      const baseRevision = typeof value.baseRevision === 'number' ? value.baseRevision : snapshot.revision;
      return rt.createAccount(parsed.value, baseRevision, secretValuesOf(value.credentials));
    },
  });
  add({
    name: 'strategy.list', side: 'host', title: '列出策略', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).strategies.read(),
  });
  add({
    name: 'strategy.status', side: 'host', title: '读一个策略', idempotency: 'pure',
    args: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
    run: async (args, context) => {
      const rt = await runtime(context);
      const snapshot = await rt.strategies.read();
      const strategy = snapshot.items.find((item) => item.id === (args as { strategyId: string }).strategyId);
      if (strategy === undefined) return null;
      /*
       * 账户不是策略的属性：从它的 Executor Session 里反查（回测没有账户）。
       * 这是视图，不是第二份权威状态。
       */
      const accountIds = new Set(rt.listExecutorSessions()
        .filter((executorSession) => executorSession.strategyId === strategy.id)
        .flatMap((executorSession) => accountIdsOfExecutorSession(executorSession)));
      const accounts = await rt.accounts.read();
      return { ...strategy, accounts: accounts.items.filter((account) => accountIds.has(account.id) && account.mode !== 'paper') };
    },
  });
  add({
    name: 'strategy.create', side: 'host', title: '创建策略',
    idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['name'],
      properties: {
        name: { type: 'string' },
        /** 省略时按 name 生成。 */
        id: { type: 'string' }, slug: { type: 'string' },
        description: { type: 'string' }, tags: { type: 'array' }, sourceIds: { type: 'array' },
        /** 单选的风控规则 id（内置或插件注册）。 */
        riskRuleId: { type: 'string' }, riskRuleConfig: { type: 'object' },
        /** 单选的对账策略 id（`record` / `auto-review` / `halt`）。 */
        reconcilePolicyId: { type: 'string' }, reconcilePolicyConfig: { type: 'object' },
        /** 逐标的杠杆：`{ "BTC/USDT": { "leverage": 20, "maxLeverage": 50 } }`。 */
        symbolLeverage: { type: 'object' },
        /** 省略时读当前集合的 revision（创建仍是 CAS）。 */
        baseRevision: { type: 'number' },
        /** 策略正文（`strategies/<slug>/strategy.md`）。一次调用就写完，免得再补一次。 */
        document: { type: 'string' },
        /** 建完直接挂到调用方会话；缺省 true —— 建了策略却不挂载，下单会被拒。 */
        attach: { type: 'boolean' },
      },
    },
    run: async (args, context) => {
      const value = args as Record<string, unknown>;
      const rt = await runtime(context);
      const snapshot = await rt.strategies.read();
      const name = typeof value.name === 'string' ? value.name.trim() : '';
      if (name === '') throw new Error('strategy.name is required');
      /*
       * slug 是目录名，规则比「名字」严：中文名转写出来可能是空的、短名可能不足
       * 3 位。这两种都只有调用方知道该用什么 slug，所以把话说清楚，而不是替它猜。
       */
      const slug = typeof value.slug === 'string' && value.slug !== '' ? value.slug : safeSlug(name);
      if (slug === undefined) {
        throw new Error(`strategy.slug is invalid: 名称「${name}」生成不出合法 slug（3-48 位小写字母/数字/短横线），请显式传 slug`);
      }
      const parsed = parseStrategy({
        ...value,
        id: typeof value.id === 'string' && value.id !== '' ? value.id : `strat_${slug}`,
        slug,
      });
      if (!parsed.ok) throw new Error(parsed.message);
      if (typeof value.reconcilePolicyId === 'string' && value.reconcilePolicyId !== ''
        && !RECONCILE_POLICIES.some((policy) => policy.id === value.reconcilePolicyId)) {
        throw new Error(`reconcile-policy-missing: ${value.reconcilePolicyId}`);
      }
      const baseRevision = typeof value.baseRevision === 'number' ? value.baseRevision : snapshot.revision;
      const created = await rt.createStrategy(parsed.value, baseRevision);
      if (typeof value.document === 'string' && value.document.trim() !== '') {
        await rt.writeStrategyDocument(created.value.id, value.document);
      }
      /*
       * 默认挂到调用方会话。这不是「顺手帮你做一步」：`placeOrder` 与 `emitSignal`
       * 都用 `attachedSessionId === executorSession.sessionId` 判断操作权，不挂载的话 agent
       * 建出来的 Executor Session 既下不了单也收不到叫醒。
       */
      if (value.attach !== false && context?.sessionId !== undefined && context.sessionId !== '') {
        await attachStrategy(rt, created.value.id, context.sessionId, context);
      }
      return created;
    },
  });
  add({
    name: 'session.create', side: 'host', title: '创建一个执行会话',
    idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['strategyId', 'name'],
      properties: {
        strategyId: { type: 'string' }, name: { type: 'string' },
        /**
         * 给了账户就是 testnet/live（模式取账户的）；没给时：
         * - 给了 `executorId: paper:*` → 这条 Executor Session 自带的纸面账户；
         * - 否则按回测（`initialCash` 必需）。
         */
        accountId: { type: 'string' }, initialCash: { type: 'number' },
        executorId: { type: 'string' }, leverage: { type: 'number' },
        accounts: {
          type: 'array',
          items: {
            type: 'object', required: ['executorId', 'initialCash'],
            properties: { executorId: { type: 'string' }, initialCash: { type: 'number' }, leverage: { type: 'number' } },
          },
        },
        slug: { type: 'string' }, riskRuleId: { type: 'string' },
      },
    },
    /*
     * 只有走新 JSONL 服务创建的会话才有整页;这个选项缺席时（旧宿主/纯回测部署）
     * `session.create` 返回的是旧 runtime 记录，自动打开只会撞一个读不到的页面。
     */
    ...(options.createNewExecutorSession === undefined ? {} : { reveal: executorSessionViewOf }),
    run: async (args, context) => {
      const value = args as { strategyId: string; name: string; accountId?: string; initialCash?: number; executorId?: string; leverage?: number; accounts?: Array<{ executorId: string; initialCash: number; leverage?: number }>; slug?: string; riskRuleId?: string };
      const rt = await runtime(context);
      let execution: CreateExecutorSessionExecution;
      if (value.accountId === undefined) {
        if (value.accounts !== undefined && value.accounts.length > 0) {
          for (const account of value.accounts) {
            if (!account.executorId.startsWith('paper:')) throw new Error('accounts[].executorId must be a paper executor');
            if (!(account.initialCash > 0)) throw new Error('accounts[].initialCash must be positive');
          }
          execution = { kind: 'paper', accounts: value.accounts };
        } else {
          if (value.initialCash === undefined || !(value.initialCash > 0)) throw new Error('initialCash is required for a backtest executor session');
          execution = { kind: 'backtest', initialCash: value.initialCash };
        }
      } else {
        const accounts = await rt.accounts.read();
        const account = accounts.items.find((item) => item.id === value.accountId);
        if (account === undefined) throw new Error('account-not-found');
        execution = executionForAccount(account);
      }
      const sessionId = context?.sessionId;
      if ((execution.kind === 'paper' || execution.kind === 'live' || execution.kind === 'testnet') && options.createNewExecutorSession !== undefined) {
        return options.createNewExecutorSession({
          strategyId: value.strategyId,
          name: value.name,
          execution,
          ...(sessionId === undefined || sessionId === '' ? {} : { sessionId }),
          ...(context?.cwd === undefined ? {} : { cwd: context.cwd }),
          ...(value.riskRuleId === undefined ? {} : { riskRuleId: value.riskRuleId }),
        });
      }
      /*
       * 实盘类 Executor Session 在建时就挂载它的策略：`trade.place` 与 `emitSignal` 都以
       * 「策略挂在这个会话上」为操作权判据。放在 create 而不是 start，是因为
       * 用户可能在建完 Executor Session 之后、启动之前就让 agent 先下一张 dry-session 单。
       * 已经被别的会话挂走的策略不抢（`strategy-in-use`）—— 那条失败会带上「问人
       * 要不要接管」的指引，agent 不必自己想该不该新建一条策略。
       */
      if (execution.kind !== 'backtest' && sessionId !== undefined && sessionId !== '') {
        const snapshot = await rt.strategies.read();
        const strategy = snapshot.items.find((item) => item.id === value.strategyId);
        if (strategy !== undefined && strategy.attachedSessionId !== sessionId) {
          await attachStrategy(rt, value.strategyId, sessionId, context);
        }
      }
      /*
       * 旧 runtime 的 Executor Session 用 slug 做目录名；新 JSONL 会话不需要。
       * 只有走到这里的回测/testnet 才要求 slug。
       */
      const slug = typeof value.slug === 'string' && value.slug !== '' ? value.slug : safeSlug(value.name);
      if (slug === undefined) {
        throw new Error(`执行会话 slug 不合法:名称「${value.name}」生成不出合法 slug（3-48 位小写字母/数字/短横线），请显式传 slug`);
      }
      return rt.createExecutorSession({
        strategyId: value.strategyId,
        name: value.name,
        slug,
        ...(value.riskRuleId === undefined ? {} : { riskRuleId: value.riskRuleId }),
        execution,
        ...(sessionId === undefined ? {} : { sessionId }),
      });
    },
  });
  add({
    name: 'session.start', side: 'host', title: '启动一个执行会话', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: { executorSessionId: { type: 'string' }, riskRuleId: { type: 'string' } },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; riskRuleId?: string };
      if (options.isNewExecutorSession !== undefined && await options.isNewExecutorSession(value.executorSessionId, context)) {
        // 新会话 create 返回时 loop 已 attach；start 只保持旧调用方的幂等成功。
        return { id: value.executorSessionId, status: 'running' };
      }
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      const executorSession = rt.status(value.executorSessionId);
      /*
       * live + 不需要人批的规则的一次运行级确认：同样只能由人给。别的组合直接启动。
       */
      const startRule = rt.riskRules.list().find((rule) => rule.id === executorSession.riskRuleId);
      if (executorSession.execution.kind === 'live' && startRule?.requiresHuman === false) {
        const approval = await options.approve?.(await startApprovalRequest(rt, executorSession), context) ?? 'unavailable';
        return rt.startExecutorSession(value.executorSessionId, approval, value.riskRuleId, context?.sessionId);
      }
      return rt.startExecutorSession(value.executorSessionId, undefined, value.riskRuleId, context?.sessionId);
    },
  });
  add({
    name: 'session.pause', side: 'host', title: '暂停一个执行会话', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { executorSessionId: string };
      if (options.isNewExecutorSession !== undefined && await options.isNewExecutorSession(value.executorSessionId, context)
        && options.pauseNewExecutorSession !== undefined) {
        return { ok: await options.pauseNewExecutorSession(value.executorSessionId, context) };
      }
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      return denied ?? rt.pauseExecutorSession(value.executorSessionId);
    },
  });
  add({
    name: 'session.stop', side: 'host', title: '停止一个执行会话', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { executorSessionId: string };
      if (options.isNewExecutorSession !== undefined && await options.isNewExecutorSession(value.executorSessionId, context)
        && options.stopNewExecutorSession !== undefined) {
        return { ok: await options.stopNewExecutorSession(value.executorSessionId, context) };
      }
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      return denied ?? rt.stopExecutorSession(value.executorSessionId);
    },
  });
  add({
    name: 'session.status', side: 'host', title: '读一个执行会话', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const id = (args as { executorSessionId: string }).executorSessionId;
      if (options.isNewExecutorSession !== undefined && await options.isNewExecutorSession(id, context)
        && options.statusNewExecutorSession !== undefined) {
        return options.statusNewExecutorSession(id, context);
      }
      return (await runtime(context)).status(id);
    },
  });
  add({
    name: 'session.list', side: 'host', title: '列出执行会话', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => {
      const legacy = (await runtime(context)).listExecutorSessions();
      if (options.listNewExecutorSessions === undefined) return legacy;
      const fresh = await options.listNewExecutorSessions(context);
      return [...fresh, ...legacy];
    },
  });
  add({
    name: 'session.report', side: 'host', title: '读执行会话的 result.json', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readSnapshot((args as { executorSessionId: string }).executorSessionId, 'result.json'),
  });
  add({
    name: 'session.logs', side: 'host', title: '读执行会话的 session.log', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readLog((args as { executorSessionId: string }).executorSessionId),
  });
  add({
    name: 'trigger.add', side: 'host', title: '给执行会话加一条价格触发器', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'instrumentId', 'kind', 'threshold'],
      properties: {
        executorSessionId: { type: 'string' }, id: { type: 'string' }, instrumentId: { type: 'string' },
        kind: { type: 'string', enum: ['price.cross', 'pct.change'] },
        threshold: { type: 'number' }, direction: { type: 'string', enum: ['above', 'below'] },
        referencePrice: { type: 'number' }, cooldownMs: { type: 'number' },
      },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; id?: string; instrumentId: string; kind: 'price.cross' | 'pct.change'; threshold: number; direction?: 'above' | 'below'; referencePrice?: number; cooldownMs?: number };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      return await rt.addTrigger({
        id: value.id ?? `trig_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        executorSessionId: value.executorSessionId, instrumentId: value.instrumentId, kind: value.kind,
        threshold: value.threshold, ...(value.direction === undefined ? {} : { direction: value.direction }),
        ...(value.referencePrice === undefined ? {} : { referencePrice: value.referencePrice }),
        cooldownMs: value.cooldownMs ?? 60_000,
      });
    },
  });
  add({
    name: 'trigger.remove', side: 'host', title: '删除触发器', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: async (args, context) => {
      const id = (args as { id: string }).id;
      const rt = await runtime(context);
      const spec = rt.listTriggers().find((item) => item.id === id);
      if (spec !== undefined) {
        const denied = operatorFailure(rt, spec.executorSessionId, context);
        if (denied !== undefined) return denied;
      }
      return await rt.removeTrigger(id);
    },
  });
  add({
    name: 'trigger.list', side: 'host', title: '列出触发器', idempotency: 'pure',
    args: { type: 'object', properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).listTriggers((args as { executorSessionId?: string }).executorSessionId),
  });
  add({
    name: 'trigger.states', side: 'host', title: '读触发器的已触发状态', idempotency: 'pure',
    args: { type: 'object', properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).listTriggerStates((args as { executorSessionId?: string }).executorSessionId),
  });
  add({
    name: 'network.egress_ip', side: 'host', title: '探测宿主出口 IP（填交易所白名单用）', idempotency: 'pure',
    args: { type: 'object' },
    run: async () => {
      // 探测地址写死在 egress.ts 里：这个能力不能被参数化成「替我访问任意 URL」。
      const found = await probeEgressIp(options.fetchImpl ?? fetch);
      if (found === undefined) throw new Error('egress-ip-unavailable: 无法探测当前出口 IP');
      return {
        ip: found.ip,
        ...(found.ipv4 === undefined ? {} : { ipv4: found.ipv4 }),
        ...(found.ipv6 === undefined ? {} : { ipv6: found.ipv6 }),
        source: found.source,
        at: Date.now(),
      };
    },
  });
  add({
    name: 'trigger.observe', side: 'host', title: '喂一次价格观察', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['instrumentId', 'price'], properties: { instrumentId: { type: 'string' }, price: { type: 'number' }, at: { type: 'number' } } },
    run: async (args, context) => {
      const value = args as { instrumentId: string; price: number; at?: number };
      return (await runtime(context)).observePrice({ instrumentId: value.instrumentId, price: value.price, at: value.at ?? Date.now() });
    },
  });
  add({
    name: 'signal.emit', side: 'host', title: '发一条信号给准入门', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'instrumentId', 'kind', 'digest', 'severity'],
      properties: {
        executorSessionId: { type: 'string' }, instrumentId: { type: 'string' },
        kind: { type: 'string', enum: ['price.cross', 'pct.change', 'bar.close', 'account.risk', 'order.fill', 'order.rejected'] },
        digest: { type: 'string' }, severity: { type: 'string', enum: ['info', 'attention', 'risk'] },
        dedupeKey: { type: 'string' }, cooldownMs: { type: 'number' },
      },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; instrumentId: string; kind: SignalKind; digest: string; severity: SignalSeverity; dedupeKey?: string; cooldownMs?: number };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      return rt.emitSignal({
        id: `sig_${randomUUID().replaceAll('-', '').slice(0, 12)}`, executorSessionId: value.executorSessionId,
        instrumentId: value.instrumentId, kind: value.kind, at: Date.now(),
        pointer: { fromSeq: 0, toSeq: 0 }, digest: value.digest,
        dedupeKey: value.dedupeKey ?? `${value.executorSessionId}:${value.instrumentId}:${value.kind}`,
        cooldownMs: value.cooldownMs ?? 60_000, severity: value.severity,
      });
    },
  });
  add({
    name: 'trade.place', side: 'host', title: '下一张订单', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'instrumentId', 'side', 'qty'],
      properties: {
        executorSessionId: { type: 'string' }, accountId: { type: 'string' }, instrumentId: { type: 'string' }, side: { type: 'string', enum: ['buy', 'sell'] },
        type: { type: 'string', enum: ['limit', 'market'] },
        qty: { type: 'number' }, limitPrice: { type: 'number' }, referencePrice: { type: 'number' }, basis: { type: 'string' },
        stopPrice: { type: 'number' },
        exitPlan: { type: 'string' },
        clientOrderId: { type: 'string' },
        dryRun: { type: 'boolean' }, reduceOnly: { type: 'boolean' },
      },
    },
    run: async (args, context) => {
      const value = args as {
        executorSessionId: string; accountId?: string; instrumentId: string; side: 'buy' | 'sell'; qty: number;
        type?: 'limit' | 'market'; limitPrice?: number; referencePrice?: number; stopPrice?: number;
        basis?: string; exitPlan?: string; clientOrderId?: string; dryRun?: boolean; reduceOnly?: boolean;
      };
      const type: 'limit' | 'market' = value.type === 'market' ? 'market' : 'limit';
      if (type === 'limit' && (typeof value.limitPrice !== 'number' || value.limitPrice <= 0)) {
        return { ok: false, code: 'bad-args', message: 'limitPrice must be positive' };
      }
      if (type === 'market' && (typeof value.referencePrice !== 'number' || value.referencePrice <= 0)) {
        return { ok: false, code: 'bad-args', message: 'referencePrice must be positive' };
      }
      const rt = await runtime(context);
      const executorSession = rt.status(value.executorSessionId);
      if (executorSession.sessionId !== '' && context?.sessionId !== executorSession.sessionId) {
        /*
         * 操作者的会话没了也能下单？不行 —— 但要说清怎么把这条 Executor Session 交回自己：
         * `session.resume` 会把 `sessionId` 改成调用方（谁 resume 谁是操作者）。
         */
        const alive = options.sessionAlive?.(executorSession.sessionId);
        return {
          ok: false,
          code: 'not-operator',
          message: alive === false
            ? (executorSession.status === 'running'
              ? `executorSession ${value.executorSessionId} 的操作者会话 ${executorSession.sessionId} 已经结束，但它还标着 running：先 session.pause，再 session.resume 领养（谁 resume 谁是操作者），然后才能下单。`
              : `executorSession ${value.executorSessionId} 的操作者会话 ${executorSession.sessionId} 已经结束：先 session.resume 领养这个执行会话（它会把操作者改成当前会话），再下单。`)
            : `executorSession ${value.executorSessionId} 属于会话 ${executorSession.sessionId}（${alive === true ? '还开着' : '无法确认是否还开着'}）：先在那个会话里下单，或用 ask_user_question 问用户要不要在这里接管。`,
        };
      }
      if (executorSession.execution.kind === 'backtest') {
        return { ok: false, code: 'session-backtest', message: 'backtest executor session does not trade' };
      }
      const common = {
        clientOrderId: value.clientOrderId ?? `coid_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        executorSessionId: value.executorSessionId,
        accountId: value.accountId ?? accountIdOfExecutorSession(executorSession)!,
        instrumentId: value.instrumentId,
        side: value.side,
        qty: value.qty,
        basis: value.basis ?? '',
        ...(typeof value.exitPlan === 'string' && value.exitPlan.trim() !== '' ? { exitPlan: value.exitPlan } : {}),
        ...(value.reduceOnly === true ? { reduceOnly: true } : {}),
      };
      // `stopPrice` 只对限价单有意义：它把这张单变成交易所侧止损限价单（币安 STOP）。
      // 市价单带 stopPrice 没有对应语义，直接拒绝，而不是静默忽略。
      if (type === 'market' && typeof value.stopPrice === 'number') {
        return { ok: false, code: 'bad-args', message: 'stopPrice only applies to limit orders' };
      }
      if (typeof value.stopPrice === 'number' && (!Number.isFinite(value.stopPrice) || value.stopPrice <= 0)) {
        return { ok: false, code: 'bad-args', message: 'stopPrice must be positive' };
      }
      const intent: OrderIntent = type === 'market'
        ? { ...common, type: 'market', referencePrice: value.referencePrice as number }
        : {
          ...common, type: 'limit', limitPrice: value.limitPrice as number,
          ...(typeof value.stopPrice === 'number' ? { stopPrice: value.stopPrice } : {}),
        };
      /*
       * 审批只在订单门真的返回 ask 时才请求（human-approval，或插件规则按单 ask）。
       * 判 deny 的单不骚扰人；预先算好结论还会让插件规则永远拿不到人批。
       * 没有桥（子 agent、无人页面、无会话）时订单门拿 `unavailable`，fail closed。
       */
      return rt.placeOrder({
        executorSessionId: value.executorSessionId,
        intent,
        approve: async (request) => await options.approve?.(request, context) ?? 'unavailable',
        ...(value.dryRun === undefined ? {} : { dryRun: value.dryRun }),
      });
    },
  });
  add({
    name: 'trade.status', side: 'host', title: '按 clientOrderId 查订单', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId', 'clientOrderId'], properties: { executorSessionId: { type: 'string' }, clientOrderId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; clientOrderId: string };
      const journal = await (await runtime(context)).readJournal(value.executorSessionId, 'transactions');
      return journal.records.filter((record) => {
        const intent = record.intent as { clientOrderId?: unknown } | undefined;
        const fill = record.fill as { clientOrderId?: unknown } | undefined;
        return intent?.clientOrderId === value.clientOrderId || fill?.clientOrderId === value.clientOrderId;
      });
    },
  });
  add({
    name: 'trade.open_orders', side: 'host', title: '列出挂单', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).openOrders((args as { executorSessionId: string }).executorSessionId),
  });
  add({
    name: 'trade.sync', side: 'host', title: '与交易所同步挂单成交', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { executorSessionId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      return denied ?? rt.syncExecutorSession(value.executorSessionId);
    },
  });
  add({
    name: 'trade.history', side: 'host', title: '列出成交', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readJournal((args as { executorSessionId: string }).executorSessionId, 'transactions'),
  });
  add({
    name: 'trade.cancel', side: 'host', title: '撤单', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId', 'clientOrderId'], properties: { executorSessionId: { type: 'string' }, clientOrderId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; clientOrderId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      return denied ?? rt.cancelOrder(value.executorSessionId, value.clientOrderId);
    },
  });
  add({
    name: 'executor.list', side: 'host', title: '列出已注册执行器（含模式与凭据字段）', idempotency: 'pure', args: { type: 'object' },
    /*
     * 只回 id 的话，agent 建 testnet/live 账户时不知道要问用户哪几个字段 ——
     * `credentialFields` 是执行器自己声明的，界面照它渲染，agent 也只能照它问。
     */
    run: async (_args, context) => (await runtime(context)).executors.list().map((executor) => ({
      id: executor.id,
      modes: [...executor.modes],
      orderTypes: [...(executor.orderTypes ?? ['limit'])],
      ...(executor.market === undefined ? {} : { market: executor.market }),
      ...(executor.venue === undefined ? {} : { venue: executor.venue }),
      ...(executor.marketType === undefined ? {} : { marketType: executor.marketType }),
      ...(executor.timeframe === undefined ? {} : { timeframe: executor.timeframe }),
      ...(executor.settleCurrency === undefined ? {} : { settleCurrency: executor.settleCurrency }),
      ...(executor.accountKind === undefined ? {} : { accountKind: executor.accountKind }),
      ...(executor.supportsLeverage === undefined ? {} : { supportsLeverage: executor.supportsLeverage }),
      ...(executor.maxLeverage === undefined ? {} : { maxLeverage: executor.maxLeverage }),
      ...(executor.supportsShort === undefined ? {} : { supportsShort: executor.supportsShort }),
      ...(executor.fees === undefined ? {} : { fees: executor.fees }),
      ...(executor.lotSize === undefined ? {} : { lotSize: executor.lotSize }),
      ...(executor.settlementDays === undefined ? {} : { settlementDays: executor.settlementDays }),
      ...(executor.description === undefined ? {} : { description: executor.description }),
      ...(executor.credentialFields === undefined ? {} : { credentialFields: executor.credentialFields }),
    })),
  });
  add({
    name: 'risk.list', side: 'host', title: '列出已注册风控规则', idempotency: 'pure', args: { type: 'object' },
    /*
     * 带 label：agent 要把「这条规则会拦什么」讲给用户听，只有 id 它只能照念一串标识符。
     * 缺省 label 由消费方退回 id（与界面同一条规则）。
     */
    run: async (_args, context) => (await runtime(context)).riskRules.list().map((rule) => ({
      id: rule.id,
      ...(rule.version === undefined ? {} : { version: rule.version }),
      ...(rule.label === undefined ? {} : { label: rule.label }),
      ...(rule.description === undefined ? {} : { description: rule.description }),
      ...(rule.builtin === true ? { builtin: true } : {}),
    })),
  });
  add({
    name: 'reconcile.list', side: 'host', title: '列出对账解决策略', idempotency: 'pure', args: { type: 'object' },
    // 与 risk.list 同一形状：id + label + description，agent 才能把「差异交给谁」
    // 讲清楚，而不是念一串标识符。
    run: async () => RECONCILE_POLICIES.map((policy) => ({
      id: policy.id,
      label: policy.label,
      description: policy.description,
      builtin: true,
    })),
  });
  add({
    name: 'session.reconcile', side: 'host', title: '与执行器对账一个执行会话', idempotency: 'pure', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { executorSessionId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      return denied ?? rt.reconcileExecutorSession(value.executorSessionId);
    },
  });
  /*
   * ── 策略的「改 / 删 / 正文 / 文件 / 挂载」──────────────────────────────
   * 这些以前只存在于 HTTP 路由与界面按钮里。agent 建完策略必然要能改它、
   * 写 `strategy.md`、挂到自己的会话上，否则「创建」只是一个存不进去的空壳。
   */
  add({
    name: 'strategy.update', side: 'host', title: '改一个策略的元数据', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['strategyId'],
      properties: {
        strategyId: { type: 'string' }, baseRevision: { type: 'number' },
        name: { type: 'string' }, description: { type: 'string' }, tags: { type: 'array' },
        sourceIds: { type: 'array' }, riskRuleId: { type: 'string' },
        riskRuleConfig: { type: 'object' },
        reconcilePolicyId: { type: 'string' }, reconcilePolicyConfig: { type: 'object' },
        /** 整份替换，不做深合并：删掉某个标的就把它从这份表里去掉。 */
        symbolLeverage: { type: 'object' },
      },
    },
    run: async (args, context) => {
      const value = args as Record<string, unknown>;
      const rt = await runtime(context);
      const snapshot = await rt.strategies.read();
      const current = snapshot.items.find((item) => item.id === value.strategyId);
      if (current === undefined) throw new Error('strategy-not-found');
      const patch: Record<string, unknown> = {};
      for (const key of ['name', 'description', 'tags', 'sourceIds', 'riskRuleId', 'riskRuleConfig', 'reconcilePolicyId', 'reconcilePolicyConfig', 'symbolLeverage'] as const) {
        if (Object.hasOwn(value, key)) patch[key] = value[key];
      }
      const next = { ...current, ...patch };
      const parsed = parseStrategy(next);
      if (!parsed.ok) throw new Error(parsed.message);
      /*
       * 只在这次真的改规则时校验:旧数据里可能躺着一条已卸载的规则,改名/改标签
       * 不该被它挡住(那样连修数据都做不到)。写规则本身仍然 fail closed。
       */
      if (Object.hasOwn(value, 'riskRuleId')
        && parsed.value.riskRuleId !== undefined
        && !rt.riskRules.list().some((rule) => rule.id === parsed.value.riskRuleId)) {
        throw new Error('risk-rule-missing');
      }
      if (Object.hasOwn(value, 'reconcilePolicyId')
        && parsed.value.reconcilePolicyId !== undefined
        && !RECONCILE_POLICIES.some((policy) => policy.id === parsed.value.reconcilePolicyId)) {
        throw new Error('reconcile-policy-missing');
      }
      const baseRevision = typeof value.baseRevision === 'number' ? value.baseRevision : snapshot.revision;
      return rt.strategies.update(current.id, patch as Partial<typeof current>, baseRevision);
    },
  });
  add({
    name: 'strategy.remove', side: 'host', title: '删一个还没有执行会话的策略', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['strategyId'],
      properties: { strategyId: { type: 'string' }, baseRevision: { type: 'number' } },
    },
    run: async (args, context) => {
      const value = args as { strategyId: string; baseRevision?: number };
      const rt = await runtime(context);
      const snapshot = await rt.strategies.read();
      const baseRevision = typeof value.baseRevision === 'number' ? value.baseRevision : snapshot.revision;
      return rt.removeStrategy(value.strategyId, baseRevision);
    },
  });
  add({
    name: 'strategy.document.get', side: 'host', title: '读 strategy.md', idempotency: 'pure',
    args: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readStrategyDocument((args as { strategyId: string }).strategyId),
  });
  add({
    name: 'strategy.document.set', side: 'host', title: '写 strategy.md（交易的决策依据）', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['strategyId', 'markdown'],
      properties: { strategyId: { type: 'string' }, markdown: { type: 'string' } },
    },
    run: async (args, context) => {
      const value = args as { strategyId: string; markdown: string };
      return (await runtime(context)).writeStrategyDocument(value.strategyId, value.markdown);
    },
  });
  /*
   * 信号脚本:策略自己把行情折成信号的那段 Pine。宿主每根新收盘的 K 线跑一次,
   * 状态切换时进准入门叫醒 agent。脚本与配置落在策略目录里(与 strategy.md 同级),
   * 改脚本不会推进 strategies.json 的 revision。
   */
  add({
    name: 'strategy.signal.get', side: 'host', title: '读策略的 Pine 信号脚本', idempotency: 'pure',
    args: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { strategyId: string };
      const script = await (await runtime(context)).readSignalScript(value.strategyId);
      if (script === undefined) return { strategyId: value.strategyId, configured: false };
      return { strategyId: value.strategyId, configured: true, path: script.path, script: script.script, config: script.config };
    },
  });
  add({
    name: 'strategy.signal.set', side: 'host', title: '写策略的 Pine 信号脚本（>0 多、<0 空、0 平）', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['strategyId', 'script'],
      properties: {
        strategyId: { type: 'string' }, script: { type: 'string' },
        timeframe: { type: 'string' }, plot: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = args as { strategyId: string; script: string; timeframe?: string; plot?: string };
      const written = await (await runtime(context)).writeSignalScript(value.strategyId, {
        script: value.script,
        ...(value.timeframe === undefined ? {} : { timeframe: value.timeframe }),
        ...(value.plot === undefined ? {} : { plot: value.plot }),
      });
      return { path: written.path, config: written.config, chars: written.script.length };
    },
  });
  add({
    name: 'strategy.signal.remove', side: 'host', title: '删策略的 Pine 信号脚本', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
    run: async (args, context) => ({
      removed: await (await runtime(context)).removeSignalScript((args as { strategyId: string }).strategyId),
    }),
  });
  add({
    name: 'strategy.files', side: 'host', title: '列策略目录里的文件', idempotency: 'pure',
    args: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).listStrategyFiles((args as { strategyId: string }).strategyId),
  });
  add({
    name: 'strategy.attach', side: 'host', title: '把策略挂到一个会话（默认调用方会话）', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['strategyId'],
      properties: { strategyId: { type: 'string' }, sessionId: { type: 'string' } },
    },
    run: async (args, context) => {
      const value = args as { strategyId: string; sessionId?: string };
      /*
       * 有会话线索时永远用调用方自己的：挂载=授权，允许传别人的 sessionId
       * 就等于允许替别人授权。只有非会话调用（旧客户端）才接受显式 id。
       */
      const sessionId = context?.sessionId ?? value.sessionId;
      if (sessionId === undefined || sessionId === '') throw new Error('sessionId is required');
      return attachStrategy(await runtime(context), value.strategyId, sessionId, context);
    },
  });
  add({
    name: 'strategy.detach', side: 'host', title: '把策略从会话上摘下来', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['strategyId'], properties: { strategyId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).detachStrategy((args as { strategyId: string }).strategyId),
  });
  add({
    name: 'strategy.nav', side: 'host', title: '策略切片的净值序列', idempotency: 'pure',
    args: {
      type: 'object', required: ['strategyId'],
      properties: {
        strategyId: { type: 'string' }, from: { type: 'number' }, to: { type: 'number' }, maxPoints: { type: 'number' },
      },
    },
    run: async (args, context) => {
      const value = args as { strategyId: string; from?: number; to?: number; maxPoints?: number };
      return (await runtime(context)).strategyNav(value.strategyId, {
        ...(value.from === undefined ? {} : { from: value.from }),
        ...(value.to === undefined ? {} : { to: value.to }),
        ...(value.maxPoints === undefined ? {} : { maxPoints: value.maxPoints }),
      });
    },
  });

  /*
   * ── 账户的「改 / 删 / 测 / 持仓」──────────────────────────────────────
   * 创建之后账户还会变：换模式、换执行器、改上限、测连接、移除。这些以前
   * 只有设置对话框能做，agent 只能看着一个建错的账户。
   */
  add({
    name: 'account.update', side: 'host', title: '改一个交易账户', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['accountId'],
      properties: {
        accountId: { type: 'string' }, label: { type: 'string' },
        mode: { type: 'string', enum: ['paper', 'testnet', 'live'] }, executorId: { type: 'string' },
        defaultRiskRuleId: { type: 'string' },
        balance: { type: 'number' },
        leverage: { type: 'number' }, marginMode: { type: 'string', enum: ['cross', 'isolated'] },
        positionMode: { type: 'string', enum: ['one-way', 'hedge'] },
        credentials: { type: 'object' },
      },
    },
    run: async (args, context) => {
      const value = args as Record<string, unknown>;
      const accountId = value.accountId as string;
      const patch: Record<string, unknown> = {};
      for (const key of ['label', 'mode', 'executorId', 'defaultRiskRuleId', 'balance', 'leverage', 'marginMode', 'positionMode'] as const) {
        if (Object.hasOwn(value, key)) patch[key] = value[key];
      }
      if (Object.keys(patch).length === 0 && value.credentials === undefined) {
        throw new Error('nothing to update');
      }
      return (await runtime(context)).updateAccount(accountId, patch, secretValuesOf(value.credentials));
    },
  });
  add({
    name: 'account.remove', side: 'host', title: '移除一个交易账户（连它的密钥）', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).removeAccount((args as { accountId: string }).accountId),
  });
  add({
    name: 'account.test', side: 'host', title: '测一个账户的连接', idempotency: 'pure', class: 'display',
    args: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).testAccount((args as { accountId: string }).accountId),
  });
  add({
    name: 'account.positions', side: 'host', title: '一个账户的持仓', idempotency: 'pure',
    args: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).accountPositions((args as { accountId: string }).accountId),
  });
  add({
    name: 'account.summary', side: 'host', title: '一个账户的余额与权益摘要', idempotency: 'pure',
    args: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).accountSummary((args as { accountId: string }).accountId),
  });

  /*
   * ── Executor Session 的「总闸 / 文件 / journal / 汇总 / 未知单」────────────────────
   * 总闸以前只有界面上那个开关。agent 是最需要能自己停手的一方（它比人更早
   * 看到失控），所以它必须能拉闸，也必须能读到拉闸后的事实。
   */
  add({
    name: 'session.kill_switch', side: 'host', title: '拉下 / 复位一个执行会话的总闸', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'latched'],
      properties: { executorSessionId: { type: 'string' }, latched: { type: 'boolean' } },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; latched: boolean };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      await rt.setKillSwitch(value.executorSessionId, value.latched);
      return rt.status(value.executorSessionId);
    },
  });
  add({
    name: 'session.files', side: 'host', title: '列执行会话目录里的文件', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).listExecutorSessionFiles((args as { executorSessionId: string }).executorSessionId),
  });
  add({
    name: 'session.journal', side: 'host', title: '读一类 journal', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionId', 'kind'],
      properties: {
        executorSessionId: { type: 'string' },
        kind: { type: 'string', enum: ['events', 'transactions', 'positions', 'audit'] },
        fromSeq: { type: 'number' }, limit: { type: 'number', minimum: 1, maximum: 500 },
      },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; kind: 'events' | 'transactions' | 'positions' | 'audit'; fromSeq?: number; limit?: number };
      return (await runtime(context)).readJournal(value.executorSessionId, value.kind, value.fromSeq, value.limit);
    },
  });
  add({
    name: 'session.summaries', side: 'host', title: '一次读多个执行会话的指标', idempotency: 'pure',
    args: {
      type: 'object', required: ['executorSessionIds'],
      properties: { executorSessionIds: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'string' } } },
    },
    run: async (args, context) => (await runtime(context)).summarizeExecutorSessions((args as { executorSessionIds: string[] }).executorSessionIds),
  });
  add({
    name: 'session.unknown.resolve', side: 'host', title: '把一张状态未知的单标记为未成交', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'clientOrderId'],
      properties: { executorSessionId: { type: 'string' }, clientOrderId: { type: 'string' } },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; clientOrderId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      return rt.resolveUnknownOrder(value.executorSessionId, value.clientOrderId);
    },
  });

  /*
   * ── 审批：能看、能撤，不能批。
   *
   * 批准/拒绝**刻意不是动作**。风控配置要求人类审批时，结论只能由人在 `ctx.approval`
   * 的对话里给；把 decide 开成动作，等于让 agent 自己盖章，这道门就不再是门。
   * 撤销（cancel）方向相反：它只会让一张单不发生，撤不回任何已经给出的同意。
   */
  add({
    name: 'approval.list', side: 'host', title: '列出待审批订单', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).approvals.list(),
  });
  add({
    name: 'approval.cancel', side: 'host', title: '撤掉一张待审批订单（不是批准）', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['approvalId'], properties: { approvalId: { type: 'string' } } },
    run: async (args, context) => {
      const approvalId = (args as { approvalId: string }).approvalId;
      const rt = await runtime(context);
      const entry = rt.approvals.list().find((item) => item.id === approvalId);
      if (entry === undefined) return false;
      const denied = operatorFailure(rt, entry.executorSessionId, context);
      if (denied !== undefined) return denied;
      return rt.approvals.cancel(approvalId);
    },
  });

  /* ── 保护单 ───────────────────────────────────────────────────────── */
  add({
    name: 'protective.add', side: 'host', title: '给持仓挂一张保护单（止损）', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'instrumentId', 'qty', 'triggerPrice', 'direction'],
      properties: {
        executorSessionId: { type: 'string' }, instrumentId: { type: 'string' }, qty: { type: 'number', minimum: 0 },
        triggerPrice: { type: 'number', minimum: 0 },
        /** 保护多头的止损是 sell（缺省）；保护空头是 buy。 */
        side: { type: 'string', enum: ['buy', 'sell'] },
        direction: { type: 'string', enum: ['above', 'below'] },
        ocoGroup: { type: 'string' }, clientOrderId: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = args as {
        executorSessionId: string; instrumentId: string; qty: number; triggerPrice: number;
        side?: 'buy' | 'sell'; direction: 'above' | 'below'; ocoGroup?: string; clientOrderId?: string;
      };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      return rt.addProtectiveOrder({
        executorSessionId: value.executorSessionId, instrumentId: value.instrumentId, side: value.side ?? 'sell',
        qty: value.qty, triggerPrice: value.triggerPrice, direction: value.direction,
        ...(value.ocoGroup === undefined ? {} : { ocoGroup: value.ocoGroup }),
        ...(value.clientOrderId === undefined ? {} : { clientOrderId: value.clientOrderId }),
      });
    },
  });
  add({
    name: 'protective.list', side: 'host', title: '列出保护单', idempotency: 'pure',
    args: { type: 'object', properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).listProtectiveOrders((args as { executorSessionId?: string }).executorSessionId),
  });
  add({
    name: 'protective.cancel', side: 'host', title: '取消一张保护单', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).cancelProtectiveOrder((args as { id: string }).id),
  });

  /* ── 组合（只读视图） / 归因 / 审计 ─────────────────────────────────── */
  add({
    name: 'portfolio.list', side: 'host', title: '列出组合切片（账户 + 策略）', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).portfolioViews(),
  });
  add({
    name: 'portfolio.status', side: 'host', title: '读一个组合切片', idempotency: 'pure',
    args: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: async (args, context) => {
      const view = await (await runtime(context)).portfolioViews();
      const found = view.portfolios.find((item) => item.id === (args as { id: string }).id);
      if (found !== undefined) return found;
      const failureEntry = view.failures.find((item) => item.id === (args as { id: string }).id);
      return failureEntry === undefined ? null : { error: failureEntry.message };
    },
  });
  add({
    name: 'allocation.list', side: 'host', title: '读归因表', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).allocations.read(),
  });
  add({
    name: 'allocation.replace', side: 'host', title: '整表替换归因', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['allocations', 'baseRevision'],
      properties: { allocations: { type: 'array' }, baseRevision: { type: 'number' } },
    },
    run: async (args, context) => {
      const value = args as { allocations: unknown[]; baseRevision: number };
      const items: Allocation[] = [];
      for (const entry of value.allocations) {
        const parsed = parseAllocation(entry);
        if (!parsed.ok) throw new Error(parsed.message);
        items.push(parsed.value);
      }
      const result = await (await runtime(context)).replaceAllocations(items, value.baseRevision);
      return { allocations: result.items, revision: result.revision };
    },
  });
  add({
    name: 'audit.list', side: 'host', title: '读审计流水', idempotency: 'pure',
    args: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 500 } } },
    run: async (args, context) => (await runtime(context)).readAudit((args as { limit?: number }).limit),
  });

  add({
    name: 'session.resume', side: 'host', title: '恢复一个执行会话', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId'],
      properties: { executorSessionId: { type: 'string' }, riskRuleId: { type: 'string' } },
    },
    run: async (args, context) => {
      const value = args as { executorSessionId: string; riskRuleId?: string };
      if (options.isNewExecutorSession !== undefined && await options.isNewExecutorSession(value.executorSessionId, context)
        && options.resumeNewExecutorSession !== undefined) {
        return { ok: await options.resumeNewExecutorSession(value.executorSessionId, context) };
      }
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.executorSessionId, context);
      if (denied !== undefined) return denied;
      const executorSession = rt.status(value.executorSessionId);
      /*
       * 已经在跑的 Executor Session 没有「恢复」可言，而 `startExecutorSession` 只会回一句 session-not-startable。
       * 唯一要恢复的其实是**操作者**（换了会话/宿主重启），那条路是 pause → resume：
       * 说清楚它，比让 agent 对着一个裸码重试有用。
       */
      if (executorSession.status === 'running') {
        return {
          ok: false,
          code: 'session-not-startable',
          message: `executorSession ${value.executorSessionId} 已经在运行，不需要 resume；要换操作者就先 session.pause，再 session.resume（谁 resume 谁是操作者）。`,
        };
      }
      /*
       * resume 一个 live + 不需要人批的 Executor Session 与 start 同义（都会重新承担风险），
       * 所以也必须过同一道人机确认。参数里没有 approval —— 同上，别让它可自填。
       */
      const resumeRule = rt.riskRules.list().find((rule) => rule.id === executorSession.riskRuleId);
      if (executorSession.execution.kind === 'live' && resumeRule?.requiresHuman === false) {
        const approval = await options.approve?.(await startApprovalRequest(rt, executorSession), context) ?? 'unavailable';
        return rt.startExecutorSession(value.executorSessionId, approval, value.riskRuleId, context?.sessionId);
      }
      return rt.startExecutorSession(value.executorSessionId, undefined, value.riskRuleId, context?.sessionId);
    },
  });

  return () => {
    for (const dispose of disposers) dispose();
  };
}
