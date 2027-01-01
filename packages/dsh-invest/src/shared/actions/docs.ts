/**
 * 动作的自描述补充：成功形状、示例、失败码与联动。
 *
 * 参数 schema 留在各动作自己的定义里（它和实现同处一处，改实现时看得见）。
 * 这里补的是「跑一次才知道」的那部分：`returns` 说明成功结果的形状，`links`
 * 说明这一步之后通常接哪个动作。动作自己声明了同名字段时以动作为准。
 *
 * @module dsh-invest/shared/actions/docs
 */

/** 一个动作补充的那几行说明。 */
export interface ActionDoc {
  /** 成功结果的形状（JSON Schema 片段）。 */
  readonly returns?: Readonly<Record<string, unknown>>;
  /** 一条可直接套用的参数示例。 */
  readonly examples?: readonly unknown[];
  /** 常伴随这个动作出现的失败码。 */
  readonly errors?: readonly string[];
  /** 联动：这一步前后通常接哪些动作。 */
  readonly links?: readonly string[];
}

const str = { type: 'string' };
const num = { type: 'number' };
const int = { type: 'integer' };
const bool = { type: 'boolean' };
const obj = { type: 'object' };
const array = (items: object) => ({ type: 'array', items });
// 固定回执默认要求全部字段。分区、来源或执行状态会影响结果时，只列稳定字段。
function fields<T extends Record<string, object>>(
  properties: T,
  required: readonly (keyof T & string)[] = Object.keys(properties),
) {
  return { type: 'object', properties, required, additionalProperties: false };
}
const strings = array(str);
const rows = array(obj);
const revision = fields({ revision: int });
const ok = fields({ ok: bool });
const file = { path: str, absolutePath: str };
const instrument = { venue: 'tencent', market: 'stock', ticker: '600519' };
const session = { executorSessionId: 'es_demo' };
const account = { accountId: 'acct_demo' };
const strategy = { strategyId: 'strat_demo' };
const intent = { intentId: 'intent_demo' };
const key = { apiKeyId: str, name: str, suffix: str, createdAt: num };
const pine = '//@version=6\nindicator("Close")\nplot(close)';
const chart = { chartSlug: str, revision: int };
const drawn = fields({
  ...chart,
  drawing: fields({ drawingId: str, drawingType: str, points: rows, label: str, style: obj }, [
    'drawingId',
    'drawingType',
    'points',
  ]),
});
const canvas = { canvasSlug: 'research' };
const card = { ...canvas, cardId: 'card_1' };
const canvasFields = {
  canvasSlug: str,
  document: fields(
    {
      name: str,
      cards: rows,
      edges: rows,
      version: int,
      createdAt: num,
      updatedAt: num,
      revision: int,
      snap: obj,
      view: obj,
    },
    ['cards', 'edges', 'version', 'revision'],
  ),
};
const edited = fields(canvasFields);
const home = fields({
  board: str,
  surface: str,
  revision: int,
  status: str,
  persisted: bool,
  count: int,
  views: rows,
});
const ai = fields(
  {
    loggedIn: bool,
    oauth: strings,
    lastFailure: obj,
    turnstile: bool,
    error: obj,
    endpoints: obj,
    user: obj,
    credentials: str,
    balance: obj,
    subscription: obj,
    models: obj,
    key: obj,
  },
  ['loggedIn'],
);
const login = {
  anyOf: [
    ai,
    fields({ twoFactor: bool, flowToken: str, methods: strings, note: str }, ['twoFactor', 'flowToken']),
  ],
};
const opened = fields({ url: str, opened: bool });
const task = { taskId: 'task_demo' };
const taskView = fields(
  {
    taskId: str,
    title: str,
    handler: str,
    lastResult: obj,
    disabledReason: str,
    nextAttemptAt: str,
    agentSessionId: str,
    workspace: str,
    rule: obj,
    scheduledAt: str,
    failures: int,
    nextAt: str,
    createdAt: str,
    payload: obj,
    timing: obj,
    status: str,
    updatedAt: str,
  },
  ['taskId', 'handler', 'title', 'status', 'payload', 'timing'],
);
const runView = fields(
  {
    runId: str,
    taskId: str,
    trigger: str,
    occurrenceAt: str,
    ok: bool,
    durationMs: num,
    startedAt: str,
    finishedAt: str,
    error: str,
  },
  ['runId', 'taskId', 'ok', 'trigger', 'startedAt', 'finishedAt'],
);
const alert = { alertId: 'alert_demo' };
const alertView = fields(
  {
    record: fields(
      {
        alertId: str,
        title: str,
        rule: obj,
        agentSessionIds: strings,
        enabled: bool,
        createdAt: str,
        updatedAt: str,
      },
      ['alertId', 'rule', 'enabled'],
    ),
    status: fields(
      {
        alertId: str,
        state: str,
        attempts: int,
        transport: str,
        lastBarAt: str,
        lastClose: num,
        lastError: str,
        retryAt: str,
      },
      ['alertId', 'state', 'attempts'],
    ),
    lastEvent: obj,
  },
  ['record', 'status'],
);
const settings = fields({
  schemaVersion: int,
  builtins: rows,
  custom: rows,
  exchanges: rows,
  exchangeSources: rows,
  proxy: obj,
  general: obj,
  replay: obj,
});
const brokerAccount = fields(
  {
    accountId: str,
    label: str,
    mode: str,
    executorId: str,
    revision: int,
    defaultRiskRuleId: str,
    credentialRef: obj,
    createdAt: num,
    updatedAt: num,
    state: str,
    leverage: num,
    marginMode: str,
    positionMode: str,
    balance: num,
  },
  ['accountId', 'label', 'mode', 'executorId', 'revision'],
);
const strategyView = fields(
  {
    strategyId: str,
    name: str,
    slug: str,
    revision: int,
    tags: strings,
    createdAt: num,
    updatedAt: num,
    agentSessionId: str,
    description: str,
    riskRuleConfig: obj,
    sourceIds: strings,
    reconcilePolicyId: str,
    reconcilePolicyConfig: obj,
    instrumentLeverage: obj,
    executorSessionIds: strings,
    riskRuleId: str,
  },
  ['strategyId', 'name', 'slug', 'revision'],
);
const strategyFile = { strategyId: str, ...file };
const allocations = fields({ revision: int, allocations: rows });
const actionListing = {
  actionName: str,
  owner: str,
  actionId: str,
  available: bool,
  target: obj,
  kind: str,
  mode: str,
  pluginId: str,
  executorId: str,
  accountId: str,
  inputSchema: obj,
  riskClass: str,
  admission: str,
  capabilities: obj,
  returns: obj,
  examples: rows,
  errors: strings,
};
const sessionView = fields(
  {
    executorSessionId: str,
    status: str,
    asOfSeq: int,
    accounts: rows,
    positions: rows,
    orders: rows,
    actions: rows,
    inbox: rows,
    executors: rows,
    title: str,
    strategyId: str,
    strategies: rows,
    strategyReports: rows,
    clock: obj,
    portfolio: obj,
    connectivity: obj,
    link: obj,
    policy: obj,
    activity: rows,
    turns: rows,
    history: obj,
    reconcile: rows,
    counts: obj,
    fills: rows,
    approvals: rows,
    subscriptions: rows,
    injects: rows,
    attention: rows,
  },
  ['executorSessionId'],
);
const plan = {
  ...session,
  ...account,
  instrument,
  automationId: '8f8b3ddc-9076-4678-9391-c63497bf1551',
  plan: { kind: 'twap', side: 'buy', qty: 200, count: 2, price: 100, intervalMs: 60000 },
};
const automation = fields(
  {
    automationId: str,
    accountId: str,
    status: str,
    plan: obj,
    instrument: obj,
    contract: obj,
    budget: num,
    progress: obj,
    reason: str,
  },
  ['automationId', 'accountId', 'status', 'plan', 'instrument'],
);
const series = fields({ items: rows, nextCursor: { type: ['string', 'null'] }, truncated: bool });
const lake = { readOnly: bool, writerPid: { type: ['integer', 'null'] }, revision: int, generatedAt: num };
const intentView = fields(
  {
    requestId: str,
    target: obj,
    selector: obj,
    kinds: strings,
    timeframes: strings,
    createdAt: num,
    startedAt: num,
    finishedAt: num,
    detail: str,
    lastAttempt: obj,
    degraded: bool,
    revision: int,
    intentId: str,
    state: str,
    venue: str,
    market: str,
    seriesTotal: int,
    seriesDone: int,
    coveragePct: num,
  },
  ['intentId', 'state', 'venue', 'market'],
);
const changedIntent = fields({ intent: intentView });
const group = { baseRevision: 1, groupId: 'group_demo' };
const membership = { baseRevision: 1, itemIds: ['item_demo'] };
const groupView = fields({
  revision: int,
  group: fields({ groupId: str, name: str, order: int }, ['groupId', 'name']),
});
const indicator = { indicatorId: 'library_demo' };
const focus = fields({
  focus: fields(
    {
      country: str,
      indicatorCode: str,
      mode: str,
      lens: str,
      year: { type: ['string', 'null'] },
      compare: strings,
    },
    [],
  ),
});

/** 注册表投影时补齐，动作自己的声明优先。 */
export const ACTION_DOCS: Readonly<Record<string, ActionDoc>> = Object.freeze({
  'account.create': {
    examples: [
      {
        label: '测试网账户',
        mode: 'testnet',
        executorId: 'testnet:binance:spot',
        credentials: { apiKey: '…', apiSecret: '…' },
      },
    ],
    returns: { ...brokerAccount, description: '新建账户；随后用 account.test 验证连通' },
    links: ['account.test', 'executor.create'],
    errors: ['bad-args', 'strategy-in-use'],
  },
  'account.update': {
    examples: [{ ...account, label: '研究账户' }],
    returns: { ...brokerAccount, description: '更新后的账户' },
    links: ['executor.read_account'],
  },
  'account.remove': { examples: [account], returns: revision, links: ['executor.list_accounts'] },
  'account.test': {
    examples: [account],
    returns: {
      ...fields({ ok: bool, state: str, code: str, message: str }, ['ok', 'state']),
      description: '连通性结果与失败原因',
    },
    links: ['executor.read_account', 'provider.configure'],
    errors: ['bad-args', 'data-unavailable'],
  },
  'allocation.list': {
    examples: [{}],
    returns: { ...allocations, description: '分配项与 revision' },
    links: ['allocation.replace'],
  },
  'allocation.replace': {
    examples: [
      {
        baseRevision: 1,
        allocations: [
          {
            strategyId: 'strat_xxx',
            accountId: 'acct_xxx',
            share: 0.4,
            instrument: { venue: 'binance', ticker: 'BTCUSDT', market: 'spot' },
          },
        ],
      },
    ],
    returns: { ...allocations, description: '替换后的分配项与 revision' },
    links: ['allocation.list'],
    errors: ['bad-args', 'stale-revision'],
  },
  'risk.list': {
    examples: [{}],
    returns: array(
      fields({ riskRuleId: str, label: str, description: str, version: str, builtin: bool }, ['riskRuleId']),
    ),
  },
  'reconcile.list': {
    examples: [{}],
    returns: array(fields({ reconcilePolicyId: str, label: str, description: str, builtin: bool })),
  },
  'network.egress_ip': {
    examples: [{}],
    returns: fields({ ip: str, ipv4: str, ipv6: str, source: str, at: int }, ['ip', 'source', 'at']),
  },
  'strategy.list': { examples: [{ limit: 10 }], links: ['strategy.status', 'strategy.create'] },
  'strategy.status': { links: ['strategy.update', 'strategy.attach'] },
  'strategy.create': {
    examples: [{ name: '小时线突破', tags: ['动量'] }],
    returns: { ...strategyView, description: '新策略；带 strategyId 与 revision' },
    links: ['strategy.update', 'strategy.attach', 'executor.create'],
    errors: ['bad-args', 'strategy-in-use'],
  },
  'strategy.update': {
    examples: [{ ...strategy, name: '日线观察' }],
    returns: strategyView,
    links: ['strategy.status', 'strategy.attach'],
    errors: ['bad-args', 'stale-revision', 'strategy-in-use'],
  },
  'strategy.remove': {
    examples: [strategy],
    returns: revision,
    links: ['strategy.list'],
    errors: ['strategy-in-use'],
  },
  'strategy.attach': {
    examples: [strategy],
    returns: { ...strategyView, description: '挂载结果；同策略二次挂载会被拒' },
    links: ['executor.create', 'executor.read_snapshot'],
    errors: ['strategy-in-use', 'blocked-session'],
  },
  'strategy.detach': { examples: [strategy], returns: strategyView, links: ['strategy.attach'] },
  'strategy.document.set': {
    examples: [{ ...strategy, markdown: '# 研究计划' }],
    returns: { ...fields(strategyFile), description: '写入后的路径' },
    links: ['strategy.document.get'],
    errors: ['stale-revision'],
  },
  'strategy.files': {
    examples: [strategy],
    returns: {
      ...fields({ ...file, files: rows }),
      description: '目录相对/绝对路径与文件清单(名称、大小、mtime)',
    },
    links: ['strategy.document.get'],
  },
  'strategy.signal.get': {
    examples: [strategy],
    returns: {
      ...fields({ ...strategyFile, configured: bool, config: obj, bytes: int, lines: int }, [
        'strategyId',
        'configured',
      ]),
      description: 'signal.pine 的路径、配置与大小；未配置时 configured=false',
    },
    links: ['strategy.signal.set'],
  },
  'strategy.signal.set': {
    examples: [{ ...strategy, script: pine, timeframe: '1d' }],
    returns: {
      ...fields({ ...strategyFile, config: obj, chars: int }, ['strategyId', 'path', 'absolutePath', 'chars']),
      description: '写入路径、配置与字符数；只影响之后创建的执行会话',
    },
    links: ['strategy.signal.get', 'executor.create'],
    errors: ['script-error'],
  },
  'strategy.signal.remove': {
    examples: [strategy],
    returns: fields({ removed: bool }),
    links: ['strategy.signal.get'],
  },

  'executor.api_key.create': {
    examples: [{ ...session, name: '研究客户端' }],
    returns: fields({ ...key, apiKey: str }),
  },
  'executor.api_key.delete': {
    examples: [{ ...session, apiKeyId: 'key_demo' }],
    returns: fields({ deleted: bool }),
  },
  'executor.api_key.list': { examples: [session], returns: fields({ items: array(fields(key)) }) },
  'executor.automation.preview': {
    examples: [plan],
    returns: fields(
      {
        accountId: str,
        instrument: obj,
        plan: obj,
        contract: obj,
        budget: num,
        notional: num,
        reserved: num,
        currency: str,
        reserveCurrency: str,
        unit: str,
      },
      ['accountId', 'instrument', 'plan'],
    ),
  },
  'executor.automation.start': { examples: [plan], returns: automation },
  'executor.automation.stop': { examples: [{ ...session, automationId: plan.automationId }], returns: automation },
  'executor.automation.list': { examples: [session], returns: array(automation) },
  'executor.link': {
    examples: [session],
    returns: fields({ ok: bool, executorSessionId: str, alreadyLinked: bool, title: str }, ['ok']),
    links: ['executor.read_snapshot'],
  },
  'executor.unlink': { examples: [session], returns: ok, links: ['executor.link'] },
  'executor.stop': { examples: [session], returns: ok, links: ['executor.list_sessions'] },
  'executor.read_snapshot': {
    examples: [session],
    returns: sessionView,
    links: ['executor.list_actions', 'executor.list_inbox', 'executor.submit'],
  },
  'executor.seed_positions': {
    examples: [
      {
        executorSessionId: 'es_xxx',
        accounts: [
          {
            accountId: 'paper:es_xxx:paper-tencent-stock',
            cash: 80,
            positions: [
              {
                instrument: { venue: 'tencent', ticker: '603667', market: 'stock' },
                qty: 2200,
                avgPrice: 52.405,
                sellableQty: 2200,
              },
            ],
          },
        ],
      },
    ],
    returns: { ...sessionView, description: '同 executor.read_snapshot：seed 完成后重新读到的会话视图' },
    links: ['executor.read_snapshot'],
    errors: ['bad-args', 'executor-not-seedable', 'executor-session-not-empty', 'executor-session-not-running'],
  },
  'executor.create': {
    examples: [
      {
        accounts: [
          {
            executorId: 'paper:binance:linear-usdt',
            accountId: 'paper:paper-binance-linear-usdt-20261208a',
            accountRef: 'paper:paper-binance-linear-usdt-20261208a',
            pluginId: 'binance',
            venue: 'binance',
            kind: 'perp',
            mode: 'paper',
            leverage: 3,
            marginMode: 'cross',
            positionMode: 'one-way',
            initialCash: 10000,
          },
        ],
        purpose: 'strategy',
        riskMode: 'full-access',
        strategyId: 'strat_xxx',
      },
    ],
    returns: { ...sessionView, description: '新会话视图（等同 executor.read_snapshot）' },
    links: ['executor.list_actions', 'executor.submit'],
    errors: ['bad-args', 'strategy-in-use'],
  },
  'executor.list_sessions': {
    examples: [{}],
    returns: array(
      fields(
        {
          executorSessionId: str,
          status: str,
          title: str,
          mode: str,
          createdAt: num,
          lastSeq: int,
          strategyId: str,
          riskRuleId: str,
          sessionIds: strings,
          accountIds: strings,
          startedAt: num,
        },
        ['executorSessionId'],
      ),
    ),
    links: ['executor.read_snapshot'],
  },
  'executor.list_events': {
    examples: [{ ...session, limit: 20 }],
    returns: fields({ executorSessionId: str, asOfSeq: int, firstSeq: int, lastSeq: int, events: rows }, [
      'executorSessionId',
      'events',
    ]),
  },
  'executor.list_actions': {
    examples: [session],
    returns: {
      anyOf: [
        array(fields({ ...actionListing, argumentNames: strings, required: strings }, ['actionName'])),
        fields(actionListing, ['actionName', 'inputSchema']),
      ],
      description: '这条会话能提交的 action（含 inputSchema/target）',
    },
    links: ['executor.submit'],
  },
  'executor.reconcile': {
    examples: [session],
    returns: {
      ...fields({ checked: int, drift: int, resolved: int, failed: int }),
      description: '一轮对账的计数',
    },
    links: ['executor.read_snapshot'],
    errors: ['bad-args'],
  },
  'executor.read_paths': {
    examples: [session],
    returns: fields(
      {
        executorSessionId: str,
        workspace: str,
        directory: str,
        sqlite: str,
        wal: str,
        shm: str,
        lock: str,
        files: strings,
        schema: obj,
      },
      ['executorSessionId'],
    ),
  },
  'executor.read_order_form': {
    examples: [{ ...session, ...account, instrument }],
    returns: fields({ form: { type: ['object', 'null'] } }),
  },
  'executor.read_market': {
    returns: {
      anyOf: [
        fields(
          {
            executorSessionId: str,
            instrument: obj,
            executor: obj,
            session: obj,
            price: fields({ last: num, at: num, source: str, open: num, high: num, low: num }, ['last']),
            spec: obj,
            specSource: str,
          },
          ['executorSessionId', 'instrument'],
        ),
        fields({ executorSessionId: str, accountId: str, kind: { const: 'time' }, time: num }),
        fields(
          {
            executorSessionId: str,
            accountId: str,
            instrument: obj,
            kind: { enum: ['instruments', 'marks', 'fundingIntervals', 'funding', 'bars'] },
            items: rows,
          },
          ['executorSessionId', 'accountId', 'kind', 'items'],
        ),
      ],
    },
  },
  'live.detach': { examples: [{}], returns: fields({ ok: bool, sessionId: str }) },

  'backtest.engines': {
    examples: [{}],
    returns: array(
      fields({ engineId: str, sourceIds: strings, label: str, assetClasses: strings, capabilities: obj }, [
        'engineId',
        'sourceIds',
      ]),
    ),
    links: ['backtest.estimate'],
  },
  'backtest.estimate': {
    examples: [{ sourceIds: ['tencent'] }],
    returns: fields({ engine: obj, estimate: obj }),
    links: ['backtest.run'],
    errors: ['data-unavailable'],
  },
  'backtest.run': {
    examples: [{ runName: 'smoke' }],
    returns: {
      ...fields(
        {
          runName: str,
          chartSlug: str,
          metrics: obj,
          reportAppended: bool,
          warnings: rows,
          resultPath: str,
          mode: str,
          scriptHash: str,
          studyId: str,
          contract: obj,
          warning: str,
        },
        ['runName', 'resultPath', 'mode', 'metrics', 'reportAppended'],
      ),
      description: '回测结果与统计',
    },
    links: ['strategy.nav'],
    errors: ['bad-args', 'data-unavailable'],
  },
  'chart.backtest.list': {
    examples: [{ limit: 10 }],
    returns: {
      ...fields({ chartSlug: str, reports: rows, jobs: rows, runs: rows }),
      description: '图上的回测报告、本会话后台任务与 backtest.sqlite 运行索引;按时间倒序',
    },
    links: ['chart.backtest.result', 'chart.backtest.run'],
  },
  'chart.backtest.run': {
    examples: [
      {
        scriptSource: '//@version=6\nstrategy("MA", initial_capital=100000)\nstrategy.entry("L", strategy.long)',
        from: '2025-01-01',
        to: '2025-12-31',
        wait: false,
      },
      { studyId: 's1', from: '2025-01-01', to: '2025-12-31' },
    ],
    returns: fields(
      {
        status: str,
        chartSlug: str,
        jobId: str,
        runName: str,
        studyId: str,
        metrics: obj,
        reportAppended: bool,
        mode: str,
        staged: bool,
        scriptHash: str,
        from: num,
        to: num,
        warnings: rows,
        message: str,
      },
      ['status', 'chartSlug'],
    ),
    links: ['chart.backtest.status', 'chart.backtest.result', 'chart.apply_script'],
    errors: ['bad-args', 'engine-missing', 'data-unavailable', 'script-error'],
  },
  'chart.backtest.status': {
    examples: [{ jobId: 'job_demo' }],
    returns: {
      ...fields({ jobId: str, status: str, chartSlug: str, runName: str, studyId: str, result: obj, error: str }, [
        'status',
      ]),
      description: '后台任务状态与结果摘要;或按 run 返回完成摘要',
    },
    links: ['chart.backtest.result', 'chart.backtest.list'],
  },
  'chart.backtest.result': {
    examples: [{ runName: 'main-20261213-120000000', trades: 20, equity: 24 }],
    returns: fields(
      {
        runName: str,
        chartSlug: str,
        mode: str,
        metrics: obj,
        tradeCount: int,
        initialCash: num,
        scriptHash: str,
        studyId: str,
        from: num,
        to: num,
        trades: rows,
        equity: rows,
      },
      ['runName', 'mode', 'metrics'],
    ),
    links: ['chart.backtest.run', 'chart.apply_script'],
    errors: ['bad-args'],
  },
  'chart.list': {
    examples: [{}],
    returns: fields(
      {
        charts: array(fields({ ...chart, name: str, instrument: obj, timeframe: str }, ['chartSlug'])),
        activeChartSlug: str,
        openChartSlugs: strings,
      },
      ['charts', 'openChartSlugs'],
    ),
    links: ['chart.bars'],
  },
  'chart.set_instrument': { examples: [{ instrument }], returns: fields({ ...chart, instrument: obj }) },
  'chart.set_timeframe': { examples: [{ timeframe: '1d' }], returns: fields({ ...chart, timeframe: str }) },
  'chart.add_drawing': {
    examples: [{ drawingType: 'hline', points: [{ time: 1735689600000, price: 100 }] }],
    returns: drawn,
  },
  'chart.update_drawing': { examples: [{ drawingId: 'drawing_1', label: '观察价' }], returns: drawn },
  'chart.remove_drawing': {
    examples: [{ drawingId: 'drawing_1' }],
    returns: fields({ chartSlug: str, revision: int, drawingId: str }),
  },
  'chart.run_script': {
    examples: [{ scriptSource: pine, lastBars: 5 }],
    returns: fields(
      {
        chartSlug: str,
        instrument: obj,
        timeframe: str,
        bars: int,
        series: rows,
        crossings: rows,
        warnings: rows,
        crossingCount: int,
        alertConditions: rows,
        drawings: rows,
        broker: obj,
        strategy: obj,
        variables: obj,
        alerts: rows,
      },
      ['chartSlug', 'instrument', 'timeframe', 'bars', 'series', 'crossings', 'crossingCount'],
    ),
  },
  'chart.apply_script': {
    examples: [{ scriptSource: pine }],
    returns: fields({ ...chart, studyId: str, projection: obj }, ['chartSlug', 'studyId', 'revision']),
  },
  'chart.screenshot': {
    examples: [{}],
    returns: {
      anyOf: [fields({ path: str, bytes: int }), fields({ error: str }), fields({ dataUrl: str })],
      description: '工具将客户端返回的 dataUrl 保存为 PNG，成功返回 path 和 bytes，保存失败返回 error。',
    },
    links: ['chart.bars'],
    errors: ['client-unavailable', 'ui-not-ready'],
  },

  'detail.open': {
    examples: [{ instrument }],
    returns: fields({ ok: bool, instanceId: str, templateId: str }),
    links: ['data.view_instrument'],
  },
  'detail.close': { examples: [{}], returns: fields({ open: bool }), links: ['detail.open'] },
  'detail.state': {
    examples: [{}],
    returns: fields({ snapshot: obj, chartState: { type: ['object', 'null'] } }),
    links: ['detail.open'],
  },
  'detail.set_tab': { examples: [{ tabId: 'chart' }], returns: fields({ tabId: str }) },
  'detail.chart.screenshot': {
    examples: [{}],
    returns: fields({ dataUrl: str }),
    links: ['detail.open'],
    errors: ['client-unavailable'],
  },
  'detail.chart.get_state': { examples: [{}], returns: fields({ state: obj }) },
  'detail.chart.set_instrument': {
    examples: [{ instrument }],
    returns: fields({ instrument: obj, timeframe: str }),
  },
  'detail.chart.set_timeframe': {
    examples: [{ timeframe: '1d' }],
    returns: fields({ timeframe: str, state: obj }),
  },

  'download.markets': {
    examples: [{ venue: 'tencent' }],
    returns: fields({ markets: rows }),
    links: ['download.instruments'],
  },
  'download.instruments': {
    examples: [{ venue: 'tencent', market: 'stock', query: '600519' }],
    returns: fields(
      { ...lake, tickers: strings, order: str, nextCursor: { type: ['string', 'null'] }, total: int },
      ['tickers', 'total', 'order'],
    ),
    links: ['download.create'],
  },
  'download.create': {
    examples: [
      {
        venue: 'binance',
        market: 'linear-usdt',
        mode: 'static',
        tickers: ['BTCUSDT'],
        timeframes: ['1h'],
        from: '2026-01-01',
        to: '2026-01-02',
      },
    ],
    returns: fields({ created: bool, intent: intentView, truncated: bool }, ['created', 'intent']),
    links: ['download.wait', 'download.status', 'download.series'],
    errors: ['bad-args', 'read-only'],
  },
  'download.list': {
    examples: [{ limit: 10 }],
    returns: {
      ...fields({
        total: int,
        stateCounts: obj,
        intents: array(intentView),
        nextCursor: { type: ['string', 'null'] },
      }),
      description: 'Intent 摘要行 + total/stateCounts + nextCursor;detail:"full" 带 target/selector',
    },
    links: ['download.status'],
  },
  'download.status': {
    examples: [intent],
    returns: {
      ...fields({ intent: intentView, series, lastAttempt: { type: ['object', 'null'] } }),
      description: '单个 intent 的状态与进度',
    },
    links: ['download.wait', 'download.pause'],
  },
  'download.series': {
    examples: [{ ...intent, limit: 20 }],
    returns: { ...series, description: '已落盘的序列与分页' },
    links: ['chart.bars'],
  },
  'download.progress': {
    examples: [intent],
    returns: {
      ...fields(
        {
          intentId: str,
          state: str,
          seriesTotal: int,
          seriesDone: int,
          coveragePct: int,
          attemptsPerMinute: num,
          note: str,
        },
        ['intentId', 'state', 'seriesTotal', 'seriesDone', 'coveragePct'],
      ),
      description: '进度与预计剩余',
    },
    links: ['download.status'],
  },
  'download.wait': {
    examples: [{ ...intent, timeoutMs: 3000 }],
    returns: {
      ...fields({ reached: bool, intent: intentView, series }),
      description: '等到目标状态的 intent 摘要',
    },
    links: ['download.series'],
    errors: ['timeout'],
  },
  'download.pause': { examples: [intent], returns: changedIntent },
  'download.resume': { examples: [intent], returns: changedIntent },
  'download.retry': { examples: [intent], returns: changedIntent },
  'download.extend': {
    examples: [{ ...intent, to: '2026-02-01' }],
    returns: fields({ previousIntentId: str, intent: intentView }),
    links: ['download.wait'],
  },
  'download.delete': {
    examples: [intent],
    returns: fields({ intentId: str, deleted: bool }),
    links: ['download.list'],
  },
  'download.storage': {
    examples: [{}],
    returns: {
      ...fields(
        {
          ...lake,
          bytes: obj,
          markets: rows,
          compaction: obj,
          cache: obj,
          series: obj,
          freeBytes: { type: ['number', 'null'] },
        },
        ['bytes', 'markets', 'cache'],
      ),
      description: '占用与配额',
    },
    links: ['download.list'],
  },
  'download.reindex': {
    examples: [{ seriesId: 'series_demo' }],
    returns: fields({ ...lake, reindexed: int, done: bool, remaining: int, failed: int }, ['reindexed', 'done']),
    links: ['download.status'],
  },
  'download.compact': {
    examples: [{}],
    returns: {
      ...fields({ ...lake, compacted: int, merged: int }, ['compacted', 'merged']),
      description: '压缩后状态',
    },
    links: ['download.storage'],
  },

  'canvas.list': {
    examples: [{}],
    returns: fields({
      workspace: str,
      canvases: array(fields({ canvasSlug: str, name: str, summary: obj }, ['canvasSlug'])),
    }),
    links: ['canvas.get'],
  },
  'canvas.create': {
    examples: [{ name: '我的研究板' }],
    returns: edited,
    links: ['canvas.get', 'canvas.connect'],
  },
  'canvas.get': { examples: [canvas], returns: edited, links: ['canvas.create'] },
  'canvas.rename': { examples: [{ ...canvas, name: '行业研究' }], returns: edited, links: ['canvas.get'] },
  'canvas.delete': {
    examples: [canvas],
    returns: fields({ canvasSlug: str, removed: bool }),
    links: ['canvas.list'],
  },
  'canvas.add_card': {
    examples: [{ ...canvas, cardType: 'text', title: '研究笔记' }],
    returns: fields({ ...canvasFields, card: obj }),
  },
  'canvas.move_card': { examples: [{ ...card, x: 100, y: 50 }], returns: edited },
  'canvas.resize_card': { examples: [{ ...card, width: 320, height: 200 }], returns: edited },
  'canvas.update_card': { examples: [{ ...card, title: '行业观察' }], returns: edited },
  'canvas.set_subscription': { examples: [{ ...card, subscription: null }], returns: edited },
  'canvas.remove_card': { examples: [card], returns: fields({ ...canvasFields, removedEdges: strings }) },
  'canvas.connect': {
    examples: [{ ...canvas, fromCardId: 'card_1', toCardId: 'card_2' }],
    returns: fields({ ...canvasFields, edgeId: str }),
    links: ['canvas.get', 'canvas.disconnect'],
  },
  'canvas.disconnect': { examples: [{ ...canvas, edgeId: 'edge_1' }], returns: edited, links: ['canvas.connect'] },
  'canvas.apply_ops': {
    examples: [{ ...canvas, operations: [{ operationType: 'move_card', cardId: 'card_1', x: 100, y: 50 }] }],
    returns: fields({ ...canvasFields, summary: obj }),
  },

  'home.cards.list': { examples: [{ board: 'discover' }], returns: home, links: ['home.cards.set'] },
  'home.cards.set': {
    examples: [{ board: 'discover', cards: { market: { enabled: true } } }],
    returns: home,
    links: ['home.cards.list'],
  },
  'home.cards.reset': { examples: [{ board: 'discover' }], returns: home, links: ['home.cards.list'] },
  'watchlist.add': {
    examples: [
      {
        baseRevision: 0,
        items: [
          {
            instrument: { venue: 'binance', ticker: 'NVDAUSDT', market: 'linear-usdt' },
            family: 'perp',
            groupId: 'default',
          },
        ],
      },
    ],
    returns: revision,
    links: ['watchlist.list', 'chart.bars'],
    errors: ['bad-args'],
  },
  'watchlist.remove': { examples: [membership], returns: revision, links: ['watchlist.list'] },
  'watchlist.pin': { examples: [{ ...membership, pinned: true }], returns: revision, links: ['watchlist.list'] },
  'watchlist.move': {
    examples: [{ ...membership, groupId: 'default' }],
    returns: revision,
    links: ['watchlist.list'],
  },
  'watchlist.group.add': {
    examples: [{ name: '观察组', baseRevision: 1 }],
    returns: groupView,
    links: ['watchlist.group.rename', 'watchlist.list'],
  },
  'watchlist.group.rename': {
    examples: [{ ...group, name: '重点观察' }],
    returns: groupView,
    links: ['watchlist.group.add'],
  },
  'watchlist.group.remove': {
    examples: [{ ...group, targetGroupId: 'default' }],
    returns: revision,
    links: ['watchlist.list'],
  },
  'chain.focus': {
    examples: [{ chainId: 'battery' }],
    returns: fields({
      chainId: str,
      nodeId: str,
      companies: strings,
      productMatches: strings,
      inputs: strings,
      outputs: strings,
    }),
  },
  'world.focus': { examples: [{ country: 'CHN', indicatorCode: 'NY.GDP.MKTP.CD' }], returns: focus },
  'world.compare': { examples: [{ countries: ['CHN', 'USA'], indicatorCode: 'NY.GDP.MKTP.CD' }], returns: focus },
  'research.download_pdf': {
    examples: [{ infoCode: 'AP202601010000000001' }],
    returns: fields({ file: str, bytes: int, url: str, infoCode: str }, ['file', 'bytes']),
  },
  'finnhub.download_filing': {
    examples: [{ documentId: 'filing_demo' }],
    returns: fields({ path: str, bytes: int }),
  },

  'chart.indicator_list': { examples: [{}] },
  'chart.indicator_search': { examples: [{ query: 'RSI', limit: 10 }] },
  'chart.indicator_open': { examples: [{ tabId: 'all', query: 'RSI' }] },
  'chart.indicator_add': { examples: [{ indicatorId: 'native:rsi' }] },
  'chart.indicator_remove': { examples: [{ handleId: 'handle_demo' }] },
  'chart.indicator_favorite': { examples: [{ ...indicator, favorite: true }] },
  'indicator.search': { examples: [{ query: '均线', limit: 10 }] },
  'indicator.get': { examples: [indicator] },
  'indicator.attach_strategy': { examples: [{ ...strategy, ...indicator }] },
  'executor.indicator_attach': { examples: [{ ...session, ...indicator }] },

  'me.schedule.event-alert.list': { examples: [{}], returns: fields({ tasks: array(taskView) }) },
  'me.schedule.event-alert.create': {
    examples: [
      {
        title: '回购公告',
        payload: { spec: { title: '回购公告', query: '股份回购', everyMs: 3600000, lookbackMs: 86400000 } },
      },
    ],
    returns: taskView,
  },
  'me.schedule.event-alert.update': { examples: [{ ...task, title: '回购进展' }], returns: taskView },
  'me.schedule.event-alert.pause': { examples: [task], returns: taskView },
  'me.schedule.event-alert.resume': { examples: [task], returns: taskView },
  'me.schedule.event-alert.run': { examples: [task], returns: runView },
  'me.schedule.event-alert.lastResult': {
    examples: [task],
    returns: fields({ task: taskView, runs: array(runView) }),
  },
  'me.schedule.price-alert.list': { examples: [{}], returns: fields({ alerts: array(alertView) }) },
  'me.schedule.price-alert.create': {
    examples: [{ title: '价格提醒', rule: { instrument, direction: 'above', level: 100, timeframe: '5m' } }],
    returns: alertView,
  },
  'me.schedule.price-alert.update': { examples: [{ ...alert, title: '价格观察' }], returns: alertView },
  'me.schedule.price-alert.pause': { examples: [alert], returns: alertView },
  'me.schedule.price-alert.resume': { examples: [alert], returns: alertView },
  'me.schedule.price-alert.remove': { examples: [alert], returns: fields({ deleted: bool }) },
  'me.schedule.price-alert.lastEvent': { examples: [alert], returns: fields({ view: alertView, hits: rows }) },

  'me.token_plan.status': { examples: [{}], returns: ai },
  'me.token_plan.balance': { examples: [{}], returns: ai },
  'me.token_plan.login': { examples: [{ username: '<用户名>', password: '<密码>' }], returns: login },
  'me.token_plan.login_2fa': { examples: [{ flowToken: '<验证流程标识>', code: '<验证码>' }], returns: login },
  'me.token_plan.logout': { examples: [{}], returns: ai },
  'me.token_plan.register': { examples: [{}], returns: opened },
  'me.token_plan.models': { examples: [{}], returns: fields({ models: strings, count: int }) },
  'me.token_plan.plans': { examples: [{}], returns: fields({ plans: rows }) },
  'me.token_plan.open_recharge': { examples: [{}], returns: opened },
  'me.token_plan.recharge_balance': { examples: [{ planId: 1 }], returns: fields({ planId: int, status: ai }) },
  'settings.get': { examples: [{}], returns: settings, links: ['settings.set'] },
  'settings.set': {
    examples: [{ settings: { general: { compact: true } } }],
    returns: { ...settings, description: '写入后的设置' },
    links: ['settings.get'],
    errors: ['stale-revision'],
  },
  'profile.get': {
    examples: [{}],
    returns: { ...fields({ exists: bool, profile: obj }, ['exists']), description: '投资画像' },
    links: ['profile.set'],
  },
  'profile.set': {
    examples: [{ profile: { version: 1, updatedAt: '2026-01-01T00:00:00Z', markets: ['cn'], goal: 'research' } }],
    returns: fields({ profile: obj }),
    links: ['profile.get'],
  },
  'provider.configure': {
    examples: [{ providerId: 'binance', values: { apiKey: '…', secret: '…' } }],
    returns: {
      ...fields(
        {
          providerId: str,
          configured: bool,
          fields: rows,
          label: obj,
          description: obj,
          plugin: str,
          values: obj,
          secrets: obj,
          writable: bool,
        },
        ['providerId', 'configured', 'fields'],
      ),
      description: '配置结果；secret 只写不读',
    },
    links: ['provider.list', 'account.test'],
    errors: ['bad-args'],
  },
  'source.configure': {
    examples: [{ sourceId: 'custom_source_id', enabled: true }],
    returns: { ...fields({ settings, source: obj }), description: '更新后的设置与数据源' },
    links: ['source.list', 'provider.configure', 'account.test'],
    errors: ['bad-args'],
  },
  'update.check': {
    examples: [{ force: false }],
    returns: {
      ...fields({
        check: fields({ state: str, bundle: obj, latest: str, reason: str, code: str, message: str }, ['state']),
        channel: str,
        checkedAt: num,
        cached: bool,
      }),
      description: '版本比较结果',
    },
  },

  'chart.bars': { links: ['chart.screenshot'], errors: ['bad-args', 'data-unavailable'] },
  'chart.get_state': { links: ['chart.bars'] },
  'executor.list_accounts': { links: ['executor.read_account', 'executor.list_positions'] },
  'executor.list_inbox': { links: ['executor.submit'] },
  'executor.list_positions': { links: ['executor.read_account', 'executor.list_orders'] },
  'executor.read_account': { links: ['executor.list_positions', 'executor.list_orders'] },
  'executor.submit': {
    links: ['executor.read_snapshot', 'executor.list_inbox', 'executor.list_orders'],
    errors: ['bad-args', 'action-unknown', 'blocked-session', 'timeout'],
  },
  'executor.subscribe': { links: ['executor.unsubscribe'], errors: ['bad-args', 'unsupported'] },
  'executor.unsubscribe': { links: ['executor.subscribe'] },
  'provider.list': { links: ['provider.configure'] },
  'source.list': { links: ['source.configure'] },
  'strategy.document.get': { links: ['strategy.document.set'] },
  'strategy.nav': { links: ['strategy.status'] },
  'watchlist.list': { links: ['watchlist.add', 'data.view_instrument'] },
});
