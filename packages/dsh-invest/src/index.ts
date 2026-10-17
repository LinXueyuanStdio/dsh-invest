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

import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { type ConfigInput, resolvePrefs, type InvestPrefs } from './config.ts';
import { createBroker } from './host/actions/broker.ts';
import { createActionRegistry } from './host/actions/registry.ts';
import { registerInvestActionTool, type ToolsLike } from './host/actions/tool.ts';
import { createBacktest } from './host/backtest/index.ts';
import { acquireSharedChannel } from './host/channel/shared.ts';
import {
  createUpgradeHandler,
  type UpgradeServerLike,
  type UpgradeSocketLike,
} from './host/channel/server.ts';
import {
  createDocumentStore,
  type CommitResult,
  type DocumentStore,
  type LoadResult,
} from './host/document/index.ts';
import { createEngineRegistry } from './host/engines/registry.ts';
import { createFetchJson, createHostFeed, type HostFeed } from './host/feed/index.ts';
import { handleBarsRoute } from './host/feed/route.ts';
import { InvestStore, storageDomainFaceOf, type StorageStatus } from './host/storage/index.ts';
import type { ChartDocument } from './shared/document.ts';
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

/**
 * 引擎契约的类型面,给子插件(`import type { InvestEngine } from 'dsh-invest'`)。
 *
 * 只导出类型,不导出任何实现:核心不 import 引擎。这也是许可证边界在类型层面的
 * 投影 —— AGPL 的运行时留在子插件里,核心只认识这份形状。
 */
export type {
  EngineBar,
  EngineCapabilities,
  EngineInfo,
  EngineMarker,
  EngineOutput,
  EnginePlot,
  EngineWarning,
  InvestEngine,
} from './shared/engines.ts';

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
  /** Node 已把 header 名字小写;按小写键读取。 */
  headers?: Record<string, string | string[] | undefined>;
  /**
   * 请求体事件面(Node `IncomingMessage` 的子集)。GET 上没有它,所以是可选的:
   * 缺了只让 POST 回 400(而不是让整个处理器崩)。
   */
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
  /** 超限或中断时主动断开请求流 —— 不把一个我们根本不打算接受的 body 读完。 */
  destroy?(): void;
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

/** 请求体上限:一次提交只是整份文档的一个 patch,1 MB 已经远超真实需要。 */
const MAX_BODY_BYTES = 1024 * 1024;

/** 读完请求体的三种结论。 */
type BodyResult =
  | { status: 'ok'; text: string }
  | { status: 'too-large' }
  | { status: 'unreadable' };

/** 把一片 chunk 折成字节(Buffer 就是 Uint8Array;其余按 UTF-8 编)。 */
function chunkBytes(chunk: unknown): Uint8Array {
  if (chunk instanceof Uint8Array) return chunk;
  return new TextEncoder().encode(typeof chunk === 'string' ? chunk : String(chunk));
}

/** 取 header 的第一个值;Node 的 `set-cookie` 之类才可能是数组。 */
function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * 读请求体,带硬上限。
 *
 * 超限时立刻结算并**不再读**:继续读一个我们不会接受的 body,等于把内存交给请求方
 * 决定。断开连接由调用方在**发完 413 之后**做(见 `commitChart`)—— 反过来的话
 * 客户端只看得到连接被断,读不到 413。分片先按字节累积、最后一次性解码,所以多字节
 * 字符被切在两片之间也不会坏。
 */
function readBody(req: HttpRequestLike): Promise<BodyResult> {
  if (typeof req.on !== 'function') return Promise.resolve({ status: 'unreadable' });
  const on = req.on.bind(req);
  return new Promise((resolve) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    let settled = false;
    const settle = (result: BodyResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    on('data', (chunk: unknown) => {
      const bytes = chunkBytes(chunk);
      size += bytes.byteLength;
      if (size > MAX_BODY_BYTES) {
        settle({ status: 'too-large' });
        return;
      }
      chunks.push(bytes);
    });
    on('end', () => {
      const merged = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      settle({ status: 'ok', text: new TextDecoder().decode(merged) });
    });
    on('error', () => { settle({ status: 'unreadable' }); });
    on('aborted', () => { settle({ status: 'unreadable' }); });
  });
}

/** 一次提交的参数。 */
interface CommitArgs {
  patch: Partial<ChartDocument>;
  baseRevision: number;
}

/** 校验 `{ patch, baseRevision }`;不合规时给一句能指出问题的话。 */
function readCommitArgs(
  payload: unknown,
): { ok: true; args: CommitArgs } | { ok: false; message: string } {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { ok: false, message: '请求体必须是 JSON 对象' };
  }
  const record = payload as { patch?: unknown; baseRevision?: unknown };
  if (typeof record.patch !== 'object' || record.patch === null || Array.isArray(record.patch)) {
    return { ok: false, message: 'patch 必须是对象' };
  }
  const baseRevision = record.baseRevision;
  if (typeof baseRevision !== 'number' || !Number.isInteger(baseRevision) || baseRevision < 0) {
    return { ok: false, message: 'baseRevision 必须是非负整数' };
  }
  return { ok: true, args: { patch: record.patch as Partial<ChartDocument>, baseRevision } };
}

/** 处理器需要的额外依赖。全部可选:缺席时对应路由降级,而不是让插件装不上。 */
export interface InvestHandlerExtras {
  /**
   * 文档存储的懒获取。**懒**是刻意的:apply 期间不碰磁盘,第一次 `/chart` 请求才建
   * 目录与文件 —— 插件加载不该因为一个只读目录变成会抛错的启动步骤。
   */
  documents?: () => DocumentStore | undefined;
  /**
   * epoch 判定。宿主通道在活动页面上提供它;没有(或没接)时写请求不做 epoch 门,
   * 行为与之前一致。
   */
  isCurrentEpoch?: (epoch: number) => boolean;
  /**
   * 行情缓存。没接上时 `/data/...` 落到既有的 404,而不是让插件装不上 ——
   * 行情是**可选能力**,与 `/chart` 的文档存储同一套降级策略。
   */
  feed?: HostFeed;
}

/** GET|HEAD /chart。 */
async function serveChart(res: HttpResponseLike, extras?: InvestHandlerExtras): Promise<void> {
  const store = extras?.documents?.();
  if (store === undefined) {
    sendJson(res, 503, {
      code: 'not-implemented',
      message: '文档存储不可用:本部署没有接上 chart.json。',
    });
    return;
  }
  let loaded: LoadResult;
  try {
    loaded = await store.load();
  } catch (error) {
    console.warn(`[dsh-invest] 读取 chart.json 失败:${describeError(error)}`);
    sendJson(res, 500, {
      code: 'not-implemented',
      message: `文档读取失败:${describeError(error)}`,
    });
    return;
  }
  if (!loaded.ok) {
    sendJson(res, 500, { code: loaded.code, message: loaded.message });
    return;
  }
  sendJson(res, 200, {
    document: loaded.doc,
    revision: loaded.doc.revision,
    source: loaded.source,
  });
}

/** POST /chart。 */
async function commitChart(
  req: HttpRequestLike,
  res: HttpResponseLike,
  extras?: InvestHandlerExtras,
): Promise<void> {
  /*
   * epoch 门在**读 body 之前**。
   *
   * 客户端只读守卫是自觉;一个旧标签页完全可以绕过它继续 POST。请求头里带上本页
   * 的 epoch,宿主对照活动 epoch:落后就 409 `superseded`。没有 header 的请求
   * 按旧客户端处理(不做这道门),所以升级顺序不受约束。
   */
  const epochHeader = firstHeader(req.headers?.['x-dsh-invest-epoch']);
  if (epochHeader !== undefined) {
    if (!/^\d+$/.test(epochHeader)) {
      sendJson(res, 400, { code: 'bad-args', message: 'x-dsh-invest-epoch 必须是非负整数。' });
      return;
    }
    const isCurrentEpoch = extras?.isCurrentEpoch;
    if (isCurrentEpoch !== undefined && !isCurrentEpoch(Number(epochHeader))) {
      sendJson(res, 409, {
        code: 'superseded',
        message: '这个页面已被更新的连接接管,写请求被拒绝。',
      });
      return;
    }
  }
  const store = extras?.documents?.();
  if (store === undefined) {
    sendJson(res, 503, {
      code: 'not-implemented',
      message: '文档存储不可用:本部署没有接上 chart.json。',
    });
    return;
  }
  const body = await readBody(req);
  if (body.status === 'too-large') {
    // 先回 413,**再**断开:反过来客户端只看到连接被断,读不到 413 ——
    // 超限就变成了一次无法解释的网络错误。
    sendJson(res, 413, { code: 'payload-too-large', message: '请求体超过 1 MB。' });
    req.destroy?.();
    return;
  }
  if (body.status === 'unreadable') {
    sendJson(res, 400, {
      code: 'bad-args',
      message: '请求体读不出来(连接中断,或没有 body)。',
    });
    return;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    sendJson(res, 400, { code: 'bad-args', message: '请求体不是合法 JSON。' });
    return;
  }
  const args = readCommitArgs(payload);
  if (!args.ok) {
    sendJson(res, 400, { code: 'bad-args', message: args.message });
    return;
  }
  let result: CommitResult;
  try {
    result = await store.commit(args.args.patch, args.args.baseRevision);
  } catch (error) {
    // 落盘失败(权限、磁盘满、路径被占)。闭集合里没有 io-error,所以回 not-implemented
    // —— 但**原因只在这里看得见**:响应里没有一个能表达 IO 的码。
    console.warn(`[dsh-invest] chart 提交失败:${describeError(error)}`);
    sendJson(res, 500, {
      code: 'not-implemented',
      message: `文档写入失败:${describeError(error)}`,
    });
    return;
  }
  if (result.ok) {
    sendJson(res, 200, { revision: result.revision });
    return;
  }
  if (result.code === 'stale-revision') {
    sendJson(res, 409, { code: 'stale-revision', revision: result.revision });
    return;
  }
  if (result.code === 'bad-args') {
    sendJson(res, 400, { code: 'bad-args', message: result.message });
    return;
  }
  sendJson(res, 500, { code: result.code, message: result.message });
}

/**
 * 发一条错误响应,信封**按路径**选。
 *
 * `/chart` 用扁平 `{ code, message }`(与它的 200/409 是同一套);health/stages 保持
 * 既有的 `{ error: { code, message } }`。按路径而不是按状态码/调用点来选:403 与 405
 * 发生在路由分派**之前**,按调用点写一定会漏,而状态码本身不表达"哪个接口"。
 * @param res - 响应面。
 * @param route - 已经归一化过的路径。
 * @param status - HTTP 状态。
 * @param code - 失败码。
 * @param message - 可读说明。
 */
function sendError(
  res: HttpResponseLike,
  route: string,
  status: number,
  code: string,
  message: string,
): void {
  if (route === '/chart') {
    sendJson(res, status, { code, message });
    return;
  }
  sendJson(res, status, { error: { code, message } });
}

/**
 * /dsh-invest/* 的处理器。
 *
 * 路由表:
 *  · GET|HEAD /dsh-invest/health → 存活 + 构建时间戳 + 阶段数 + 生效偏好;
 *  · GET|HEAD /dsh-invest/stages → 完整阶段模型(双语,见文件头的 locale 协议);
 *  · GET|HEAD /dsh-invest/chart  → `{ document, revision, source }`;
 *  · POST     /dsh-invest/chart  → `{ revision } | 409 | 400 | 413 | 500`;
 *  · GET|HEAD /dsh-invest/data/:venue/bars → `{ bars, asOf }`(接上 feed 时);
 *  · 其余 → 404,响应里列出可用路由(免得下一个人靠猜)。
 *
 * `/chart`(等磁盘)与 `/data/...`(等上游)是异步的;其余路径在任何 `await`
 * 之前就 `end()`。行情分派里的 `await` 只对 `/data/` 路径执行,所以同步调用本
 * 处理器的既有代码(用例、`scripts/verify.mjs`)看到的行为不变。
 * @param prefs - 解析后的入口偏好(健康检查里回报**生效值**,便于诊断
 *   「我在设置里改了,到底有没有生效」)。
 * @param storageStatus - 存储状态读取面(可选)。
 * @param extras - 文档存储等可选依赖。
 * @returns 路由处理器。
 */
export function createInvestHandler(
  prefs: InvestPrefs,
  storageStatus?: () => StorageStatus,
  extras?: InvestHandlerExtras,
): (req: HttpRequestLike, res: HttpResponseLike) => void | Promise<void> {
  return async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    // req.url 通常是路由前缀之后的相对路径(宿主已按前缀派发),但两种形态都容错:
    // 有的载体给全路径,有的带 query。先归一化路径只是为了**选信封**,门仍然在最前面。
    const raw = req.url ?? '/';
    const path = (raw.startsWith(ROUTE_PREFIX) ? raw.slice(ROUTE_PREFIX.length) : raw).split('?')[0] ?? '';
    const route = path === '' ? '/' : path;
    // 门在最前面:连"这个方法支不支持"都不该告诉非本机调用方。
    if (!isLoopback(req)) {
      sendError(res, route, 403, 'forbidden', 'dsh-invest 路由只允许本机访问。');
      return;
    }
    /*
     * 行情路由在方法门之前分派,但**只在 data 路径上 await**:把它对每个请求都
     * `await` 一次,连 `/health` 都会晚一个微任务才写响应 —— 而同步调用本处理器的
     * 既有代码(用例、verify.mjs)拿到的是「还没写」的替身。
     */
    if (extras?.feed !== undefined && route.startsWith('/data/')) {
      if (await handleBarsRoute(req, res, extras.feed)) return;
    }
    // `/chart` 是唯一有写方法的路由,所以方法门在它这里单独判。
    if (route === '/chart') {
      if (method === 'GET' || method === 'HEAD') return serveChart(res, extras);
      if (method === 'POST') return commitChart(req, res, extras);
      sendError(res, route, 405, 'method-not-allowed', `不支持 ${method}。`);
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      sendError(res, route, 405, 'method-not-allowed', `不支持 ${method}。`);
      return;
    }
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
        note: '预览版本:阶段模型 + 宿主行情缓存(/data/:venue/bars,进程内、不落盘)。',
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
        // `/chart` 有两种方法,所以清单从这一条开始带方法名 —— 只写路径会让人以为
        // GET 与 POST 是同一个入口。
        routes: [
          `GET ${ROUTE_PREFIX}/health`,
          `GET ${ROUTE_PREFIX}/stages`,
          `GET ${ROUTE_PREFIX}/chart`,
          `POST ${ROUTE_PREFIX}/chart`,
          `GET ${ROUTE_PREFIX}/data/:venue/bars`,
        ],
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
 * 工作区根目录。
 *
 * `DSH_INVEST_WORKSPACE` 优先,否则进程 cwd(集成契约 §3)。文档在
 * `<root>/.dsh-invest/chart.json`。刻意不新增 Config 字段:工作区由部署决定,
 * 不是用户偏好,而且偏好是 volatile 的(它会跟着界面刷新变,而文件路径不该)。
 * @returns 绝对路径基准。
 */
export function resolveWorkspaceRoot(): string {
  return process.env.DSH_INVEST_WORKSPACE ?? process.cwd();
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
   * 行情缓存一次 apply 只建一个:LRU 的命中率与单飞都建立在「同一个实例」上,
   * 每次请求新建一个等于没有缓存。它不依赖任何宿主服务,所以先建好即可。
   */
  const hostFeed = createHostFeed({ fetchJson: createFetchJson() });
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
  /*
   * 通道是**进程级**的单例,不是 apply 级:它回答「同一 workspace 里哪个页面是活动
   * 页面」,而同一进程里 apply 可能跑不止一次(会话切换/重载)。每次 apply 各建一个
   * 会让「页面把 ready 发给通道 B、agent 的工具属于通道 A」——于是 list_actions 永远
   * 看到空清单,chart.* 永远 ui-not-ready,而页面明明开着。引用计数保证最后一个
   * apply 清理时才销毁。
   */
  const channelLease = acquireSharedChannel((message) => console.warn(`[dsh-invest] ${message}`));
  const channel = channelLease.channel;
  /*
   * 文档存储:第一次 `/chart` 请求才建。
   *
   * apply 期间**不碰磁盘** —— 插件加载不该因为一个只读的工作区目录变成一个会抛错的
   * 启动步骤,而"用户从没打开过图表"是最常见的状态。路径在这里定下来,是因为
   * `process.cwd()` 在进程内基本不变,而请求期再解析会让同一个 store 的语义变得可疑。
   */
  const documentFile = join(resolveWorkspaceRoot(), '.dsh-invest', 'chart.json');
  let documentsStore: DocumentStore | undefined;
  const documents = (): DocumentStore => {
    documentsStore ??= createDocumentStore({ file: documentFile });
    return documentsStore;
  };
  /*
   * 回测是宿主侧动作:它不依赖 webServer、tools 或客户端页面,所以注册在 apply 里、
   * 由 ctx.effect 挂着 —— 关掉浏览器它照常能跑(设计 §16 的验收条件)。
   * 文档存储在回测里是**懒**获取的:只有真正跑完、要追加报告时才碰 chart.json。
   */
  const backtest = createBacktest({
    root: resolveWorkspaceRoot(),
    engines: hostEngines,
    documents: () => documents(),
  });
  ctx.effect(() => hostActions.register({
    name: 'backtest.run',
    side: 'host',
    title: '在工作区文件上跑一次回测,写出 result.json 并把报告追加进 chart.json',
    args: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string' },
        from: { type: 'number' },
        to: { type: 'number' },
      },
    },
    idempotency: 'mutable',
    run: (args) => backtest.run(args),
  }), 'dsh-invest: backtest');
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
        handler: createInvestHandler(prefs, () => store.status, {
          documents: () => documents(),
          isCurrentEpoch: (epoch) => channel.isCurrentEpoch(epoch),
          feed: hostFeed,
        }),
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
      const dispose = registerInvestActionTool(tools, broker, {
        screenshotDir: join(resolveWorkspaceRoot(), '.dsh-invest', 'screenshots'),
      });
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
  // 租约最后释放(清理循环倒序,所以 unshift 让它最后一个跑):先撤路由/工具,
  // 再断开客户端并结算在途请求。
  disposers.unshift(() => channelLease.release());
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
