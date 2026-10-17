/**
 * dsh-invest —— host 半(预览版)。
 *
 * 职责(release 0.1.0 只做这几件,都是只读的):
 *  1. 持有「投资全生命周期」的阶段模型 —— 单一真源在 `src/shared/stages.ts`,
 *     浏览器半 import 同一份,所以两半不可能漂移;
 *  2. 导出入口配置 schema(`src/config.ts`),它同时驱动 cordis 的校验与
 *     Plugins 页的偏好表单;
 *  3. 在共享 webServer 上注册 /dsh-invest/* 只读路由(只允许 loopback),
 *     返回阶段模型 JSON,给后续接入真实持仓/行情/研究数据留出稳定的接缝。
 *
 * 浏览器半(exports "./client")由 client-modules 依据 package.json 的
 * `dsh.client` 声明加载,注册官方右侧栏 tab。
 *
 * 为什么 0.1.0 是静态的:本包当前的目标是**确立 npm 包名 `dsh-invest`**
 * 并验证双半插件的装载链路,而不是交付投资能力。所以:
 *  · 界面不读数据(host 路由挂了也不影响右侧栏渲染);
 *  · 不写任何用户数据、不碰凭据、不执行外部命令;
 *  · `apply` 里所有宿主服务都是**可选注入**(`ctx.inject`),缺了只少一条路由,
 *    不会让插件 pending —— 硬 inject 等待会挡住整条启动链。
 *
 * ## 阶段表的 locale 协议(这是一个**决定**,不是默认行为)
 *
 * `GET /dsh-invest/stages` 返回的文案是**双语**的(`{zh, en}` 两个字段都在),
 * 响应因此与语言无关:
 *  · 消费者不需要协商语言,也不需要发 `Accept-Language`;
 *  · 同一份响应能被不同语言的浏览器/进程共享缓存;
 *  · 加一种语言是**纯增量**改动,不会改已有字段的类型(把 `title: '发现'`
 *    改成按语言变化的值则会改)。
 *
 * 代价是响应体大一点(每种语言各一份),对一张 4 阶段、几十条文案的表可以忽略。
 * 响应里的 `locales` 声明了可用的语言集合,消费者按它选字段。
 * @module dsh-invest
 */

import { WebSocketServer } from 'ws';
import { type ConfigInput, resolvePrefs, type InvestPrefs } from './config.ts';
import { createBroker } from './host/actions/broker.ts';
import { createActionRegistry } from './host/actions/registry.ts';
import { registerInvestActionTool, type ToolsLike } from './host/actions/tool.ts';
import {
  createChannel,
  createUpgradeHandler,
  type UpgradeServerLike,
  type UpgradeSocketLike,
} from './host/channel/server.ts';
import { createEngineRegistry } from './host/engines/registry.ts';
import { InvestStore, storageDomainFaceOf, type StorageStatus } from './host/storage/index.ts';
import { describeError } from './shared/errors.ts';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from './shared/locale.ts';
import { INVEST_IDENTITY, LIFECYCLE_STAGES } from './shared/stages.ts';

/** 插件名(loader 诊断用)。 */
export const name = 'dsh-invest';

/** 路由前缀。 */
export const ROUTE_PREFIX = '/dsh-invest';

/**
 * 入口配置 schema。
 *
 * 这个导出是**宿主契约的一部分**:harness 从插件模块上读 `Config` 来校验
 * loader 行的 `config:` 并派生 Plugins 页的表单。改名或去掉它,配置面就消失。
 */
export { Config } from './config.ts';

/** 构建时间戳(由 scripts/build.mjs 通过 esbuild define 注入)。 */
declare const __BUILD_STAMP__: string | undefined;

/** 本产物的构建时间;未注入时回退为「未知」。 */
const BUILD_STAMP: string = typeof __BUILD_STAMP__ === 'string' ? __BUILD_STAMP__ : '未知';

/** 宿主 webServer 的最小结构切面(只用到 register / registerUpgrade)。 */
interface WebServerLike {
  register(route: {
    kind: 'prefix' | 'exact';
    path: string;
    handler: (req: HttpRequestLike, res: HttpResponseLike) => void;
  }): () => void;
  /**
   * 升级路由。不是每个载体都有(老版本/受限部署),所以是可选的:缺了只少
   * `/dsh-invest/ws`,HTTP 路由照常 —— 降级而不是抛错。
   */
  registerUpgrade?(route: {
    path: string;
    handler: (req: HttpRequestLike, socket: UpgradeSocketLike, head: unknown) => void;
  }): () => void;
}

/** 请求对象最小切面(不引 @types/node,类型在构建期被 esbuild 擦除)。 */
interface HttpRequestLike {
  url?: string;
  method?: string;
  socket?: { remoteAddress?: string };
}

/** 响应对象最小切面。 */
interface HttpResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

/** 宿主 ctx 的最小结构切面(只用到 effect / inject / provide)。 */
interface HostCtx {
  effect(fn: () => (() => void) | void, label?: string): void;
  inject?(
    deps: readonly string[],
    fn: (injected: { get(name: string): unknown }) => (() => void) | void,
  ): { dispose?: () => void } | void;
  /**
   * 提供服务。不是每个载体都有(老版本/受限部署),所以是可选的:缺了只少一个
   * 服务面,引擎仍然可以注册进本地注册表。
   */
  provide?(name: string, value: unknown): unknown;
}

/** 写一个 JSON 响应。 */
function sendJson(res: HttpResponseLike, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  // 只读诊断接口:明确禁止缓存,免得界面看到过期的阶段表。
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body, null, 2));
}

/**
 * 判断请求是否来自本机。
 *
 * 与 dsh-git 同一条规矩:这层是安全边界。0.1.0 的路由只回静态阶段表(没有秘密),
 * 但接缝的形状现在就要对 —— 将来接上持仓/账户数据时,门必须已经在这里了。
 * 地址读不到时(`remoteAddress` 为 undefined,某些代理/测试环境)**拒绝**,
 * 不做「读不到就放行」的降级。
 */
export function isLoopback(req: HttpRequestLike): boolean {
  const address = req.socket?.remoteAddress ?? '';
  return address === '127.0.0.1'
    || address === '::1'
    || address === '::ffff:127.0.0.1'
    || address === '::ffff:7f00:1';
}

/**
 * /dsh-invest/* 的处理器。
 *
 * 路由表(release 0.1.0):
 *  · GET|HEAD /dsh-invest/health → 存活 + 构建时间戳 + 阶段数 + 生效偏好;
 *  · GET|HEAD /dsh-invest/stages → 完整阶段模型(双语,见文件头的 locale 协议);
 *  · 其余 → 404,响应里列出可用路由(免得下一个人靠猜)。
 * @param prefs - 解析后的入口偏好(健康检查里回报**生效值**,便于诊断
 *   「我在设置里改了,到底有没有生效」)。
 * @returns 路由处理器。
 */
export function createInvestHandler(
  prefs: InvestPrefs,
  storageStatus?: () => StorageStatus,
): (req: HttpRequestLike, res: HttpResponseLike) => void {
  return (req, res) => {
    if (!isLoopback(req)) {
      sendJson(res, 403, { error: { code: 'forbidden', message: 'dsh-invest 路由只允许本机访问。' } });
      return;
    }
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, { error: { code: 'method-not-allowed', message: `不支持 ${method}。` } });
      return;
    }
    // req.url 通常是路由前缀之后的相对路径(宿主已按前缀派发),但两种形态都容错:
    // 有的载体给全路径,有的带 query。
    const raw = req.url ?? '/';
    const path = (raw.startsWith(ROUTE_PREFIX) ? raw.slice(ROUTE_PREFIX.length) : raw).split('?')[0];
    const route = path === '' ? '/' : path;
    if (route === '/' || route === '/health') {
      sendJson(res, 200, {
        ok: true,
        name: INVEST_IDENTITY.name,
        version: INVEST_IDENTITY.version,
        build: BUILD_STAMP,
        stages: LIFECYCLE_STAGES.length,
        locales: SUPPORTED_LOCALES,
        prefs,
        // 存储状态**恒在**(接上时)。三态自己表达区别,而不是靠字段的有无:
        //   · `uninitialized` —— 服务还没到,从没尝试打开;
        //   · `unavailable`   —— 尝试过,失败(原因在 `storageError`);
        //   · `ready`         —— 打开了。
        // 消费方因此不需要"字段在不在"这种分支,而那正是最容易写错的一种分支。
        ...(storageStatus === undefined ? {} : { storage: storageStatus() }),
        note: '预览版本:只提供静态阶段模型,未接入任何行情数据。',
      });
      return;
    }
    if (route === '/stages') {
      sendJson(res, 200, {
        ok: true,
        // 响应与语言无关:默认语言一并声明,消费者据此选字段(见文件头)。
        defaultLocale: DEFAULT_LOCALE,
        locales: SUPPORTED_LOCALES,
        value: LIFECYCLE_STAGES,
      });
      return;
    }
    sendJson(res, 404, {
      error: {
        code: 'not-found',
        message: `没有这条路由:${raw}`,
        routes: [`${ROUTE_PREFIX}/health`, `${ROUTE_PREFIX}/stages`],
      },
    });
  };
}

/**
 * 把引擎注册表作为 `investEngines` 服务提供出去。
 *
 * **不 import 任何引擎实现**:没有 Pine 包时清单里就没有 `pine`,而注册表本身照常
 * 可用。已有人提供同名服务时 cordis 的 `provide` 会抛 —— 那是正常路径(重装、多实例
 * 共用 scope),跳过并告警,绝不让它冒出去挡住整个插件。
 * @param ctx - 宿主插件上下文。
 * @param engines - 刚建好的注册表。
 */
function provideEngines(ctx: HostCtx, engines: ReturnType<typeof createEngineRegistry>): void {
  if (typeof ctx.provide !== 'function') {
    console.warn('[dsh-invest] ctx.provide 不可用,investEngines 未提供(子插件无法发现引擎)。');
    return;
  }
  try {
    ctx.provide('investEngines', engines);
  } catch (error) {
    console.warn(`[dsh-invest] investEngines 未提供(可能已被提供):${describeError(error)}`);
  }
}

/**
 * 插件入口。
 *
 * `webServer` 走**可选注入**(不是静态 `inject` 数组):拿不到也只是没有 HTTP 接缝,
 * 右侧栏界面照常渲染。静态 inject 的等待会挡住本插件激活,那是更坏的失败形态。
 * @param ctx - 宿主插件上下文。
 * @param config - loader 行 `config:` 块(已由 {@link Config} 校验)。
 */
export function apply(ctx: HostCtx, config?: ConfigInput): void {
  const prefs = resolvePrefs(config);
  /*
   * 引擎注册表先建、先提供:它不依赖 webServer/tools,所以即使注入面整个不可用,
   * 子插件也能发现「宿主有哪些引擎」。执行体永远在子插件里,核心不 import 它。
   */
  const hostEngines = createEngineRegistry((message) => console.warn(`[dsh-invest] ${message}`));
  provideEngines(ctx, hostEngines);
  if (typeof ctx.inject !== 'function') {
    console.info('[dsh-invest] ctx.inject 不可用,/dsh-invest 路由未注册(右侧栏界面不受影响)。');
    return;
  }
  const store = new InvestStore();
  // 动作注册表先建好:后续计划(回测/数据源/交易)往这里注册宿主侧动作,
  // 而工具侧的 broker 只认注册表,不需要每次加动作都改入口。
  const hostActions = createActionRegistry((message) => console.warn(`[dsh-invest] ${message}`));
  // 通道一次 apply 只建一个:它是「同一 workspace 里哪个页面是活动页面」的唯一账本。
  const channel = createChannel({ warn: (message) => console.warn(`[dsh-invest] ${message}`) });
  const disposers: Array<() => void> = [];
  try {
    const fiber = ctx.inject(['webServer'], (injected) => {
      const webServer = injected.get('webServer') as WebServerLike | undefined;
      if (webServer === undefined || typeof webServer.register !== 'function') {
        console.info('[dsh-invest] webServer 不可用,/dsh-invest 路由未注册(右侧栏界面不受影响)。');
        return;
      }
      const dispose = webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: createInvestHandler(prefs, () => store.status),
      });
      if (typeof dispose === 'function') {
        disposers.push(dispose);
      }
      /*
       * WS 升级与 HTTP 前缀是两条独立的路由:webServer 按 **exact pathname** 派发升级,
       * 所以这里不能再塞进前缀处理器。`noServer` 让 ws 不自己监听端口,握手交给宿主
       * 已经持有的 server。
       */
      if (typeof webServer.registerUpgrade === 'function') {
        const server = new WebSocketServer({ noServer: true }) as unknown as UpgradeServerLike;
        const disposeUpgrade = webServer.registerUpgrade({
          path: `${ROUTE_PREFIX}/ws`,
          handler: createUpgradeHandler({
            channel,
            server,
            isLoopback,
            warn: (message) => console.warn(`[dsh-invest] ${message}`),
          }),
        });
        if (typeof disposeUpgrade === 'function') {
          disposers.push(disposeUpgrade);
        }
        disposers.push(() => server.close());
        console.info(`[dsh-invest] 已注册 ${ROUTE_PREFIX}/ws (WebSocket,仅本机)`);
      } else {
        console.info('[dsh-invest] webServer 没有 registerUpgrade,/dsh-invest/ws 未注册(HTTP 路由不受影响)。');
      }
      console.info(
        `[dsh-invest] 已注册 ${ROUTE_PREFIX}/* (build ${BUILD_STAMP} UTC;`
        + `阶段 ${LIFECYCLE_STAGES.length} 个;预览版本,只读静态数据)`,
      );
    });
    // 子 fiber 的回调返回值即 disposer;把它一并登记进本插件的清理链。
    if (fiber !== undefined && typeof fiber.dispose === 'function') {
      disposers.push(() => fiber.dispose?.());
    }
  } catch (error) {
    console.warn(`[dsh-invest] 路由接线失败(右侧栏界面不受影响):${String(error)}`);
  }
  /*
   * 存储:与 webServer 分开一条可选注入。
   *
   * 分开的理由是**失败要互不牵连**:存储打不开时路由照常服务(health 里那条
   * `storage` 会如实说 `persistent: false` 与原因),反过来也一样。
   * `open` 是异步的而 inject 回调是同步的,所以 promise 挂在这里不等它 ——
   * **等它会把整条激活链变成一个会 pending 的异步边界**,而"打开失败"本来就是
   * 一条正常路径(降级到内存态),不是异常。
   */
  try {
    const fiber = ctx.inject(['storageDomain'], (injected) => {
      const face = storageDomainFaceOf(injected.get('storageDomain'));
      ctx.effect(() => {
        void store.open(face);
        return () => { void store.close(); };
      }, 'dsh-invest: storage');
    });
    if (fiber !== undefined && typeof fiber.dispose === 'function') {
      disposers.push(() => fiber.dispose?.());
    }
  } catch (error) {
    console.warn(`[dsh-invest] 存储接线失败(界面不受影响,数据只存在内存里):${String(error)}`);
  }
  /*
   * 工具:与路由、存储第三条独立的可选注入。
   *
   * `tools` 不是每个部署都有的服务,所以用动态 inject:缺席只少一个 agent 入口,
   * 绝不能让插件 pending。broker 的客户端面就是上面那个 channel:动作清单来自活动
   * 页面 ready 时 self-report 的 actions,没有页面时客户端动作回 `client-unavailable`,
   * 而发现调用(`list_actions`)没有页面也照常工作。
   */
  try {
    const fiber = ctx.inject(['tools'], (injected) => {
      const tools = injected.get('tools') as ToolsLike | undefined;
      if (tools === undefined || typeof tools.register !== 'function') {
        console.info('[dsh-invest] tools 服务不可用,invest_action 工具未注册(其余功能不受影响)。');
        return;
      }
      const broker = createBroker({
        hostActions,
        client: channel,
        clientActions: () => channel.actions(),
        // 宿主引擎来自本插件提供的 `investEngines` 注册表;客户端上报的在 broker 里
        // 追加在右侧,同一语言两边都有时两条都在(由调用方按 side 选)。
        engines: () => hostEngines.list(),
      });
      const dispose = registerInvestActionTool(tools, broker);
      if (typeof dispose === 'function') {
        disposers.push(dispose);
      }
      console.info('[dsh-invest] 已注册 invest_action 工具(动作从 list_actions 发现)');
    });
    if (fiber !== undefined && typeof fiber.dispose === 'function') {
      disposers.push(() => fiber.dispose?.());
    }
  } catch (error) {
    console.warn(`[dsh-invest] invest_action 接线失败(路由与界面不受影响):${String(error)}`);
  }
  // channel.dispose 最后登记;清理循环倒序执行,所以它最先跑:先断开客户端并
  // 结算在途请求,再撤路由与 WebSocketServer。
  disposers.push(() => channel.dispose());
  ctx.effect(() => () => {
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
        /* 已清理 */
      }
    }
    disposers.length = 0;
  }, 'dsh-invest: routes');
}
