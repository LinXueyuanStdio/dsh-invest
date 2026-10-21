/**
 * 动作代理:把 agent 的一次调用送到正确的一侧。
 *
 * 它只做四件事 —— 合并清单、按 `side` 路由、等结果、把失败翻译成码。**不解析业务**:
 * 不认识 Pine、不认识 K 线、不认识回测。所有真正的能力都在两侧的动作里。
 *
 * @module dsh-invest/host/actions/broker
 */

import {
  ENSURE_UI_ACTION,
  failure,
  isActionErrorCode,
  type ActionResult,
  type ActionErrorCode,
  type ActionRunContext,
  type InvestAction,
  type InvestActionInfo,
} from '../../shared/actions.ts';
import type { EngineInfo } from '../../shared/engines.ts';
import { validateArgs } from './args.ts';
import type { ActionRegistry } from './registry.ts';

/**
 * 代理眼里的「客户端」。
 *
 * 刻意做成一个薄接口而不是直接依赖通道实现:代理不该知道传输是 WebSocket 还是别的。
 * 这几个方法分成两组,对应两种问题:
 *  · `connected`/`paths`/`readyPath` 回答「现在能不能执行、要去哪」;
 *  · `request`/`navigate`/`waitReady` 是动作本身。
 *
 * `connected()` 是「有 socket」而不是「页面已就绪」—— 前者决定导航能否成立,后者
 * 决定请求能否下发。把两者合成一个布尔会让「页面开着但停在别的路径」无处表达。
 *
 * 每个方法都接受可选的 `sessionId`:那是**调用方会话**,不是「随便一个页面」。
 * 给出时只看/只发该会话的执行体,省略时保持第一版的全局行为(旧客户端与旧测试)。
 */
export interface ClientFace {
  /** 现在有没有页面连着(有 socket,不代表已就绪);给出会话只算该会话的页面。 */
  connected(sessionId?: string): boolean;
  /** 该会话客户端 self-report 的可用路径。 */
  paths(sessionId?: string): readonly string[];
  /** 该会话活动页面当前停在哪;没有就绪页面时 undefined。 */
  readyPath(sessionId?: string): string | undefined;
  /** 该会话活动页面 self-report 的动作清单。 */
  actions(sessionId?: string): readonly InvestActionInfo[];
  /** 该会话活动页面 self-report 的引擎清单。 */
  engines(sessionId?: string): readonly EngineInfo[];
  /** 该会话活动页面自报的会话/工作区;旧客户端或没 ready 时 undefined。 */
  binding?(sessionId?: string): ClientBinding | undefined;
  /** 发一条命令给该会话的活动页面并等回复。 */
  request(action: string, args: unknown, timeoutMs?: number, sessionId?: string): Promise<ActionResult>;
  /**
   * 发给该会话**页面壳**的一条请求:不要求页面已就绪。
   *
   * 旧页面半没有这个面 —— 那时 `ensurePage` 退回 `navigate` + `waitReady`。
   */
  shellRequest?(action: string, args: unknown, timeoutMs?: number, sessionId?: string): Promise<ActionResult>;
  /** 让该会话的客户端导航到某个路径;宿主不等待响应,ready 由 `waitReady` 轮询。 */
  navigate(path: string, sessionId?: string): void;
  /** 等该会话的页面停在某个路径;超时返回 false,由调用方翻译成 `ui-not-ready`。 */
  waitReady(path: string, timeoutMs?: number, sessionId?: string): Promise<boolean>;
}

/** 活动页面自报的会话归属;旧客户端没有这两项。 */
export interface ClientBinding {
  readonly sessionId?: string;
  readonly workspace?: string;
}

/** 一次调用的清单。 */
export interface ActionManifest {
  readonly actions: readonly InvestActionInfo[];
  readonly client: {
    readonly connected: boolean;
    readonly paths: readonly string[];
    /** 活动页面当前路径;没有就绪页面时字段缺席(而不是 null)。 */
    readonly path?: string;
    /** 活动页面声明的会话;旧客户端/没 ready 时缺席。 */
    readonly sessionId?: string;
    /** 活动页面声明的会话工作区;旧客户端/没 ready 时缺席。 */
    readonly workspace?: string;
  };
  readonly engines: readonly EngineInfo[];
}

/** 代理。 */
export interface Broker {
  /**
   * 合并两侧的清单。
   * @param context - 调用方会话/工作区;给出时只列该会话的客户端能力。
   */
  manifest(context?: ActionRunContext): ActionManifest;
  /**
   * 按名字执行一次动作。
   * @param name - 动作名。
   * @param args - 参数(省略视为空对象)。
   * @param context - 调用方的工作区上下文;宿主动作拿它决定文件落在哪,
   *   客户端动作拿 `sessionId` 决定发给哪个页面。
   * @returns 结果。
   */
  dispatch(name: string, args: unknown, context?: ActionRunContext): Promise<ActionResult>;
  /**
   * 只导航、不执行。`list_actions` 的起手式用它:发现调用没有客户端也必须成功。
   * @param path - 目标路径。
   * @param context - 调用方会话;给出时只导航该会话的页面。
   * @returns 成功(含 no-op)或 `unknown-path`。
   */
  openPath(path: string, context?: ActionRunContext): ActionResult;
  /**
   * 发现调用的起手式:**把面板摆到位**,再让人去读清单。
   *
   * 分两步,少一步都会在真实页面里失败:
   *  1. 请**页面壳**展开右侧栏,并打开目标 tab 或切到已经打开的那个 —— 这一请求
   *     不要求页面 ready,因为「面板还没开」正是它要处理的状态;
   *  2. 等那个路径的页面真的 ready —— 只有 ready 之后客户端动作才会出现在清单里。
   *
   * 等不到不是失败:发现调用必须照常返回清单,只把「为什么没开」写成一句提醒。
   * @param path - 目标路径;省略 = 「让面板可见就行」(由页面壳选它已有的 tab)。
   * @param context - 调用方会话;给出时只动该会话的页面。
   * @returns 开了就是 `opened: true`(带壳报告的实际路径),否则带一句原因。
   */
  ensurePage(path: string | undefined, context?: ActionRunContext): Promise<EnsurePageOutcome>;
}

/** 一次「把面板摆到位」的结果。 */
export type EnsurePageOutcome =
  | { readonly opened: true; readonly path?: string }
  | { readonly opened: false; readonly reason: string };

/** 代理的依赖。 */
export interface BrokerDeps {
  /** 宿主侧动作。 */
  readonly hostActions: ActionRegistry;
  /** 客户端侧动作的元数据;入参是调用方会话,清单不得跨会话借用。 */
  readonly clientActions: (sessionId?: string) => readonly InvestActionInfo[];
  /** 客户端连接面。省略 = 永远没有客户端。 */
  readonly client?: ClientFace;
  /** 已注册引擎。 */
  readonly engines?: () => readonly EngineInfo[];
  /**
   * 发现调用里等页面就绪的上限（毫秒）。省略时用 {@link OPEN_NOTICE_MS}。
   *
   * 留成注入项只为了测试不必真的等几秒；产品里没有理由改它。
   */
  readonly openNoticeMs?: number;
  /**
   * 等页面壳回答 `ui.ensure` 的上限（毫秒）。省略时用 {@link SHELL_ENSURE_TIMEOUT_MS}。
   *
   * 同上：只为测试而存在。
   */
  readonly ensureTimeoutMs?: number;
}

/**
 * 造一个代理。
 * @param deps - 依赖。
 * @returns 代理。
 */
export function createBroker(deps: BrokerDeps): Broker {
  const client = deps.client;
  const openNoticeMs = deps.openNoticeMs ?? OPEN_NOTICE_MS;
  const ensureTimeoutMs = deps.ensureTimeoutMs ?? SHELL_ENSURE_TIMEOUT_MS;

  /** 把导航请求送出去;送出去就算完成(是否真的打开由 `openPage` 回答)。 */
  const openPath = (path: string, context?: ActionRunContext): ActionResult => {
    if (client === undefined) {
      // 发现调用(列清单)在没有页面时也必须工作:这里不是失败,只是没有可执行体。
      return { ok: true, result: null };
    }
    const sessionId = context?.sessionId;
    try {
      if (!client.connected(sessionId)) return { ok: true, result: null };
      const missing = missingPath(client, path, sessionId);
      if (missing !== undefined) return failure('unknown-path', missing);
      if (sessionId === undefined) client.navigate(path);
      else client.navigate(path, sessionId);
      return { ok: true, result: null };
    } catch (error) {
      // 客户端面自己坏了也要有返回值:openPath 的调用方是 invoke,它不该 catch。
      return clientFaceFailure(`openPath(${path})`, error);
    }
  };

  return {
    manifest(context) {
      const sessionId = context?.sessionId;
      const readyPath = client?.readyPath(sessionId);
      const binding = client?.binding?.(sessionId);
      return {
        /*
         * 客户端/引擎放在 actions 之前:清单会被渲染层截断,把「现在有没有页面」
         * 放在最前面,模型才不会只看到一长串动作名而不知道页面在不在。
         */
        // 没有客户端面时如实说「没有」,而不是伪造一个永远连不上的替身 ——
        // 少一个对象就少一段没人走到的代码。
        client: {
          connected: client?.connected(sessionId) ?? false,
          paths: [...(client?.paths(sessionId) ?? [])],
          ...(readyPath === undefined ? {} : { path: readyPath }),
          ...(binding?.sessionId === undefined ? {} : { sessionId: binding.sessionId }),
          ...(binding?.workspace === undefined ? {} : { workspace: binding.workspace }),
        },
        // 宿主引擎在左、客户端上报在右:同一语言两边都注册时,清单里两条都在,
        // 由调用方按 side 选,而不是在这里偷偷去重。
        engines: [...(deps.engines?.() ?? []), ...(client?.engines(sessionId) ?? [])],
        actions: [...deps.hostActions.list(), ...deps.clientActions(sessionId)],
      };
    },

    async dispatch(name, args, context) {
      const sessionId = context?.sessionId;
      const host = deps.hostActions.get(name);
      const remote = host === undefined
        ? deps.clientActions(sessionId).find((action) => action.name === name)
        : undefined;
      const action = host ?? remote;
      if (action === undefined) {
        /*
         * 客户端动作的名字只在 ready 之后才可见(actions 来自 ready 上报)。在
         * 「有 socket、页面还没就绪」的窗口里说 action-unknown 是错的:那个码不可
         * 重试,而这里其实等一秒就会好。只有页面已 ready(它报过清单)或压根没有
         * 客户端面时,未知才是真的未知。
         */
        if (client !== undefined) {
          try {
            /*
             * 三种「不认识」必须分开:
             *  · 该会话根本没有页面 —— 动作名可能等页面打开后才出现,但现在没有
             *    执行体,说 `client-unavailable`(不可重试,但至少说的是事实);
             *  · 页面开着、还没 ready —— 等一秒就好,`ui-not-ready`;
             *  · 页面已 ready 且报了清单仍没有这个名字 —— 那才是真的没有。
             */
            if (!client.connected(sessionId)) {
              return failure('client-unavailable', `${name}:该会话没有客户端页面连接`);
            }
            if (client.readyPath(sessionId) === undefined) {
              return failure('ui-not-ready', `${name}:页面还没就绪,动作清单要等 ready 后才可见`);
            }
          } catch (error) {
            return clientFaceFailure(name, error);
          }
        }
        return failure('action-unknown', `没有这个动作:${name}`);
      }
      // 预校验在派发**之前**:让 `bad-args` 成为唯一能解释「参数不对」的码,
      // 而不是让两侧各自抛一个形状不同的异常。`undefined` 当作空对象,
      // 因为工具调用里 `args` 本来就是可省的。
      const value = args ?? {};
      const invalid = validateArgs(action.args, value);
      if (invalid !== undefined) {
        return failure('bad-args', `${name}:${invalid}`);
      }
      if (host !== undefined) return runHost(host, value, context ?? {});
      // `action` 非空且不是宿主动作,只剩客户端动作这一种可能。
      return runClient(action as InvestActionInfo, value, client, sessionId);
    },

    openPath,

    async ensurePage(path, context) {
      const sessionId = context?.sessionId;
      try {
        if (client === undefined) return { opened: false, reason: '没有客户端连接(只装了宿主半)' };
        if (!client.connected(sessionId)) {
          return { opened: false, reason: '该会话没有页面连着(面板没开或页面已关)' };
        }

        /*
         * 1) 请**页面壳**把面板摆出来。它不要求页面 ready —— 侧栏展开、tab 打开/
         *    切换都发生在页面组件挂载之前,这正是 `navigate` 做不到的那一步。
         */
        let target = path;
        if (client.shellRequest !== undefined) {
          const reply = await client.shellRequest(
            ENSURE_UI_ACTION,
            path === undefined ? {} : { path },
            ensureTimeoutMs,
            sessionId,
          );
          if (!reply.ok) {
            /*
             * 旧页面半不认这个保留名(`action-unknown`),或者页面还没就绪时它
             * 先回 `ui-not-ready` —— 两种都是「老路子还有机会」的信号。有目标
             * 路径时退回 navigate:在老客户端里它正是「展开侧栏 + 开/切 tab」那一步。
             *
             * 其他失败是壳给的确定答案(没有 sidebarRight、路径不存在……),
             * 再导航一次只会把同一件事再失败一遍。
             */
            const legacy = reply.code === 'action-unknown'
              || reply.code === 'ui-not-ready'
              || reply.code === 'timeout';
            if (!legacy || path === undefined) {
              return { opened: false, reason: reply.message };
            }
            const navigated = openPath(path, context);
            if (!navigated.ok) return { opened: false, reason: reply.message };
            target = path;
          } else {
            const reported = fieldText(reply.result, 'path');
            if (reported !== undefined) target = reported;
            /*
             * 固定页面的 tab(交易工作区)不参与壳的路径路由,也就永远不会 ready。
             * 它说「不用等」时,「面板开了」就是这次调用的全部答案。
             */
            if (fieldFlag(reply.result, 'readyExpected') === false) {
              return { opened: true, ...(target === undefined ? {} : { path: target }) };
            }
          }
        } else {
          /*
           * 旧页面半只认 navigate。没有目标路径时它不知道要开哪个 tab,只能如实说
           * 做不到;有路径时退回老路:导航 + 等 ready。
           */
          if (path === undefined) {
            const ready = client.readyPath(sessionId);
            return ready === undefined
              ? { opened: false, reason: '页面半是旧版本,不支持自动打开面板,请让用户手动打开右侧栏' }
              : { opened: true, path: ready };
          }
          const navigated = openPath(path, context);
          if (!navigated.ok) return { opened: false, reason: navigated.message };
        }

        // 2) 目标页面就绪了吗?只有 ready 之后客户端动作才会出现在清单里。
        if (target === undefined) {
          const ready = client.readyPath(sessionId);
          return ready === undefined
            ? { opened: false, reason: '面板已展开,但没有就绪的页面' }
            : { opened: true, path: ready };
        }
        if (client.readyPath(sessionId) === target) return { opened: true, path: target };
        const ready = sessionId === undefined
          ? await client.waitReady(target, openNoticeMs)
          : await client.waitReady(target, openNoticeMs, sessionId);
        if (ready) return { opened: true, path: target };
        return {
          opened: false,
          reason: `已请求打开 ${target},但 ${openNoticeMs / 1000}s 内页面没有就绪`,
        };
      } catch (error) {
        // 等不到就绪已经够糟了,再抛一次只会把「发现」也带崩。
        const message = error instanceof Error ? error.message : String(error);
        return { opened: false, reason: `等待页面就绪时出错(${message})` };
      }
    },
  };
}

/** 客户端动作的默认超时(设计 §18.5)。 */
const DEFAULT_CLIENT_TIMEOUT_MS = 20_000;
/** 请客户端开窗并等 ready 的上限(设计 §7:1 000 ms × 10)。 */
const OPEN_TIMEOUT_MS = 10_000;
/**
 * 发现调用里愿意为「面板开没开」等的时间。
 *
 * 不能取 1.5 秒这个量级:冷启动那一次要做的事是「挂载右侧栏 → 挂载 tab 正文 →
 * 图表页加载 Vela」,几秒很正常。等太短会把「正在开」误报成「没开」,agent 于是
 * 转告用户「请手动点开」—— 而它其实下一秒就好了。
 *
 * 仍然短于 `OPEN_TIMEOUT_MS`:发现调用欠的只是一份清单,动作调用还欠一个结果。
 */
const OPEN_NOTICE_MS = 5_000;
/**
 * 发现调用等页面壳回话的上限。
 *
 * 页面壳自己最多等 1.5 秒的 `sidebarRight` 注入,这里留一倍余量;壳级请求只是
 * 一次本地往返,真正的等待在随后的 ready 轮询里。
 */
const SHELL_ENSURE_TIMEOUT_MS = 4_000;

/**
 * 目标路径是否「确定不存在」。
 *
 * 空 `paths()` 有两种含义,不能混:
 *  · 页面还没 ready —— 客户端还没报,这是**不知道**,放行去导航;
 *  · 页面已 ready 但报空 —— 它明确说了「我一个路径都没有」,这是**确定缺失**。
 * 混掉的后果:第一种会让第一个动作被误判成 `unknown-path`,第二种会让导航到
 * 一个不存在的页面白等 10 秒。
 * @param client - 客户端面。
 * @param path - 目标路径。
 * @param sessionId - 调用方会话;给出时只看该会话页面报的路径。
 * @returns 一句带可用路径的说明;不存在时 undefined。
 */
function missingPath(client: ClientFace, path: string, sessionId?: string): string | undefined {
  const known = client.paths(sessionId);
  if (known.includes(path)) return undefined;
  if (known.length === 0 && client.readyPath(sessionId) === undefined) return undefined;
  return `客户端没有路径 ${path}(可用:${known.length === 0 ? '无' : known.join(', ')})`;
}

/**
 * 读壳回来的某个字符串字段。
 *
 * 壳的回复跨了一条 socket,不能信它的形状:类型不对或空串一律当「没报告」。
 * @param value - 壳回来的 `result`。
 * @param key - 字段名。
 * @returns 可用的字符串;没有时 undefined。
 */
function fieldText(value: unknown, key: string): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' && field !== '' ? field : undefined;
}

/**
 * 读壳回来的某个布尔字段。
 * @param value - 壳回来的 `result`。
 * @param key - 字段名。
 * @returns 布尔值;缺席或类型不符时 undefined。
 */
function fieldFlag(value: unknown, key: string): boolean | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'boolean' ? field : undefined;
}

/**
 * 客户端面自己抛错时的统一收尾。
 *
 * 失败码用 `timeout` 而不是新码:请求可能已经到达页面,状态同样未知。
 * @param action - 动作名或调用点。
 * @param error - 抛出的值。
 * @returns 失败结果。
 */
function clientFaceFailure(action: string, error: unknown): ActionResult {
  const message = error instanceof Error ? error.message : String(error);
  return failure('timeout', `${action}:客户端面调用失败,动作状态未知(${message})`);
}

/**
 * 把一个客户端动作送进浏览器。
 *
 * 顺序是合同的一部分:先判「有没有 socket」,再判「路径是否确定不存在」,然后才是
 * 导航 + 等 ready。反过来的话,一个没有执行体的宿主会在 `navigate` 上静默丢掉请求,
 * agent 只会看到一个迟到的超时。
 * @param action - 客户端动作的元数据。
 * @param args - 已验证的参数。
 * @param client - 客户端面。
 * @param sessionId - 调用方会话;每个客户端面查询与动作都只带它。
 * @returns 动作结果。
 */
async function runClient(
  action: InvestActionInfo,
  args: unknown,
  client: ClientFace | undefined,
  sessionId: string | undefined,
): Promise<ActionResult> {
  try {
    if (client === undefined || !client.connected(sessionId)) {
      return failure('client-unavailable', `${action.name}:没有客户端页面连接(先打开 dsh-invest 面板)`);
    }
    if (action.autoOpen !== undefined) {
      const missing = missingPath(client, action.autoOpen, sessionId);
      if (missing !== undefined) return failure('unknown-path', `${action.name}:${missing}`);
      if (client.readyPath(sessionId) !== action.autoOpen) {
        if (sessionId === undefined) client.navigate(action.autoOpen);
        else client.navigate(action.autoOpen, sessionId);
        const ready = sessionId === undefined
          ? await client.waitReady(action.autoOpen, OPEN_TIMEOUT_MS)
          : await client.waitReady(action.autoOpen, OPEN_TIMEOUT_MS, sessionId);
        if (!ready) {
          return failure(
            'ui-not-ready',
            `${action.name}:已请求打开 ${action.autoOpen},但页面未在 ${OPEN_TIMEOUT_MS / 1000}s 内就绪`,
          );
        }
        // ready 之后再查一次:页面可能开起来了,但它报的路径清单里没有这个目的地。
        const after = missingPath(client, action.autoOpen, sessionId);
        if (after !== undefined) return failure('unknown-path', `${action.name}:${after}`);
      }
    } else if (client.readyPath(sessionId) === undefined) {
      return failure('ui-not-ready', `${action.name}:页面还没就绪`);
    }
    const timeout = action.timeoutMs ?? DEFAULT_CLIENT_TIMEOUT_MS;
    // 只在有会话时多传一个实参:旧客户端的 `toHaveBeenCalledWith` 断言按参数个数比较,
    // 而「没有会话」与「会话是 undefined」对客户端面是同一件事。
    return await (sessionId === undefined
      ? client.request(action.name, args, timeout)
      : client.request(action.name, args, timeout, sessionId));
  } catch (error) {
    // 客户端面是外部实现:它抛错不能变成 dispatch 的异常。
    return clientFaceFailure(action.name, error);
  }
}

/**
 * 从抛出值上读失败码。
 *
 * `code` 是**外部给的**:非 Error 的抛出、原型链上的名字(`toString`)都可能在
 * 这里出现,所以只认封闭集合里的码(`isActionErrorCode`),否则当作没带。
 * @param error - 被抛出的东西。
 * @returns 合法的失败码;没有就 undefined。
 */
function thrownCode(error: unknown): ActionErrorCode | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return isActionErrorCode(code) ? code : undefined;
}

/**
 * 执行一个宿主侧动作并把它折叠成结果。
 *
 * 动作的实现允许抛错(它不该被强制认识 `ActionResult`),翻译在这一层做一次。
 * 抛出的错误**自带合法失败码时保留它**(宿主动作只能用封闭集合里的码说话,
 * 例如回测的 `engine-missing` / `bad-args`);没有码才落到 `script-error` ——
 * 那代表「运行时炸了」,而把带码的失败也改写成它会让 agent 丢掉那条能据以决策的信息。
 * @param action - 动作。
 * @param args - 参数。
 * @param context - 调用方的工作区上下文。
 * @returns 结果。
 */
async function runHost(
  action: InvestAction,
  args: unknown,
  context: ActionRunContext,
): Promise<ActionResult> {
  try {
    return { ok: true, result: await action.run(args, context) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = thrownCode(error) ?? 'script-error';
    return failure(code, `${action.name} 执行失败:${message}`);
  }
}
