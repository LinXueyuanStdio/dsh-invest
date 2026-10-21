/**
 * 动作契约(双半共享,纯类型 + 两个纯函数)。
 *
 * 面向 agent 的接口只有 `invest_action(name, args)`,所以这里定义的是**唯一**
 * 会被两侧同时实现的东西:一个动作声明它在哪里执行(`side`)、参数长什么样、
 * 是否可重试、失败用什么码。任何一侧的实现都不得扩展这个形状 —— 一旦扩展,
 * 另一侧就必须认识它,「加能力只加动作」这条就不成立了。
 *
 * @module dsh-invest/shared/actions
 */

/** 动作在哪一侧执行。路由只看这一个字段。 */
export type ActionSide = 'client' | 'host';

/**
 * 失败码。封闭集合:两侧的实现都必须落在这几个里。
 *
 * 刻意区分「没有客户端」(`client-unavailable`)与「客户端在、但页面没就绪」
 * (`ui-not-ready`):前者重试一万次也一样,后者隔一秒就可能好了。合成一个码的
 * 后果是 agent 对着一个永远好不了的错误反复重试。
 */
export type ActionErrorCode =
  | 'bad-args'
  | 'action-unknown'
  | 'client-unavailable'
  | 'ui-not-ready'
  | 'unknown-path'
  | 'timeout'
  | 'engine-missing'
  | 'script-error'
  /*
   * 策略被另一个会话挂着。它**不是** `script-error`:后者告诉 agent「运行时炸了,
   * 照消息修参数」,而这里要做的是回去问人「要不要接管」。混成 script-error 的
   * 后果是 agent 新建一条同名策略绕开,用户原来的 Run 与成交历史就断在那里了。
   */
  | 'strategy-in-use'
  | 'stale-revision'
  | 'superseded'
  | 'not-implemented';

/** 参数 schema。刻意不引入 JSON Schema 依赖:第一版只需要形状,由消费方解释。 */
export type ActionArgsSchema = Record<string, unknown>;

/**
 * 页面壳的**保留请求名**(不是动作,不进 `list_actions`)。
 *
 * 它走同一条 `req`/`res` 通道,但处理者是页面级外壳而不是动作注册表 —— 于是
 * **页面还没 ready 时也能执行**。「把面板摆出来」正是 ready 之前唯一有意义的事。
 * 子插件不应注册同名动作:外壳会先截住它。
 */
export const ENSURE_UI_ACTION = 'ui.ensure';

/**
 * 一次动作调用的运行上下文。
 *
 * `cwd` 是**调用方会话**的工作区(工具来自 `exec.agent.session.header.cwd`),
 * 不是进程 cwd。宿主动作靠它把文件写到正确的工作区。
 *
 * `sessionId` 是**调用方会话本身**(工具来自 `exec.agent.session.id`)。客户端动作
 * 靠它选执行体:同一个进程里可能同时开着多个会话的页面,请求只能交给同一个会话
 * 的那一页;缺省表示调用方没有会话线索,退回旧版的「全局单活动页面」行为。
 */
export interface ActionRunContext {
  /** 绝对路径;缺省表示调用方没有会话信息,由动作自己决定回退。 */
  readonly cwd?: string;
  /** 调用方会话 id;缺省表示没有会话线索(旧客户端/非会话调用)。 */
  readonly sessionId?: string;
  /**
   * 调用方工具回合的取消信号。只给宿主动作用:审批要能在用户停止回合时撤回,
   * 否则问题面板会挂到一个已经结束的回合上。不随客户端动作下发。
   */
  readonly signal?: AbortSignal;
}

/** 动作的元数据面 —— 也就是 `list_actions` 返回的那一份。 */
export interface InvestActionInfo {
  /** 全局唯一,建议 `域.动词`(例:`chart.run_script`)。 */
  readonly name: string;
  /** 在哪一侧执行。 */
  readonly side: ActionSide;
  /** 一句话说明,进 `list_actions` 与工具描述。 */
  readonly title: string;
  /** 参数 schema,agent 靠它自检,宿主靠它预校验。 */
  readonly args: ActionArgsSchema;
  /** 目的地路径。省略 = 任意页面都能执行;给出 = 需要那个页面在场。 */
  readonly autoOpen?: string;
  /** `pure` 可任意重试;`mutable` 成功后推进 revision,撞车即 `stale-revision`。 */
  readonly idempotency: 'pure' | 'mutable';
  /** 超过这个时间就是 unknown,不是失败。 */
  readonly timeoutMs?: number;
}

/** 动作 = 元数据 + 执行体。 */
export interface InvestAction extends InvestActionInfo {
  /**
   * 真正执行。失败**抛**错(由代理翻译成码),成功直接返回结果。
   * @param args - 已预校验的参数。
   * @param context - 本次调用的工作区上下文(见 {@link ActionRunContext})。
   */
  run(args: unknown, context?: ActionRunContext): Promise<unknown>;
}

/** 一次动作调用的结果。失败是返回值,不是异常。 */
export type ActionResult =
  | { readonly ok: true; readonly result: unknown; readonly revision?: number }
  | {
      readonly ok: false;
      readonly code: ActionErrorCode;
      readonly message: string;
      readonly retryable: boolean;
    };

/**
 * 哪些码值得重试。
 *
 * 由码推导而不是由调用方填:让每个调用点自己判断,结果是同一个码在两处有不同答案,
 * 而 agent 只能看到它碰巧遇到的那个。
 */
const RETRYABLE: Readonly<Record<ActionErrorCode, boolean>> = {
  'bad-args': false,
  'action-unknown': false,
  'client-unavailable': false,
  'ui-not-ready': true,
  'unknown-path': false,
  timeout: false,
  'engine-missing': false,
  'script-error': false,
  'strategy-in-use': false,
  'stale-revision': false,
  superseded: false,
  'not-implemented': false,
};

/**
 * 造一个失败结果。
 * @param code - 失败码。
 * @param message - 给人看的一句话;调用方不解析它。
 * @returns 带 `retryable` 的失败结果。
 */
export function failure(code: ActionErrorCode, message: string): ActionResult {
  return { ok: false, code, message, retryable: RETRYABLE[code] };
}

/**
 * 这个码是否可重试。
 * @param code - 失败码。
 * @returns 是否可重试。
 */
export function isRetryable(code: ActionErrorCode): boolean {
  return RETRYABLE[code];
}

/**
 * 收窄成失败码。
 *
 * 只认自己的键(`Object.hasOwn`):`toString` / `constructor` 这些原型链上的名字
 * 会让 `value in RETRYABLE` 得到真,于是「一个随便的字符串」被当成合法失败码。
 * @param value - 待收窄的值。
 * @returns 是不是封闭集合里的码。
 */
export function isActionErrorCode(value: unknown): value is ActionErrorCode {
  return typeof value === 'string' && Object.hasOwn(RETRYABLE, value);
}

/**
 * 从动作里剥出可序列化的元数据。
 * @param action - 动作。
 * @returns 元数据(不含 `run`)。
 */
export function actionInfo(action: InvestAction): InvestActionInfo {
  const info: InvestActionInfo = {
    name: action.name,
    side: action.side,
    title: action.title,
    args: action.args,
    idempotency: action.idempotency,
    ...(action.autoOpen === undefined ? {} : { autoOpen: action.autoOpen }),
    ...(action.timeoutMs === undefined ? {} : { timeoutMs: action.timeoutMs }),
  };
  return info;
}
