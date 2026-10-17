/**
 * 宿主侧的 WebSocket 通道:把一次动作调用送进浏览器,再按 id 把回复对回来。
 *
 * 这一层只做传输与关联,不认动作语义。三条约束决定了它的形状:
 *
 *  1. **失败是返回值**。超时、没有客户端、页面没就绪都折叠成 `failure(...)`,
 *     代理与工具不需要 catch 任何东西。
 *  2. **同一 workspace 只认一个活动页面**(epoch 最大的那个)。旧页面收到
 *     `superseded` 后不再接收请求;但导航帧仍广播给所有连接 —— 一个尚未 ready 的
 *     页面正是最需要被导航到目标路径的那一个。
 *  3. **迟到的回复只计数不认领**。超时之后到达的 `res` 与未知 id 无法区分,而把
 *     它当成任何在途请求的回复都会把两个调用搅在一起。
 *
 * @module dsh-invest/host/channel/server
 */

import { failure, type ActionResult, type InvestActionInfo } from '../../shared/actions.ts';
import type { EngineInfo } from '../../shared/engines.ts';
import {
  parseClientFrame,
  serializeHostFrame,
  type ClientFrame,
  type HostFrame,
} from './frames.ts';

/**
 * 通道眼里的 socket。
 *
 * 刻意不 import `ws`:通道不知道传输实现,测试也就能用一个几十行的替身把它钉住。
 * `on` 的两种事件分开声明,调用方不需要为 message 的参数做联合类型收窄。
 */
export interface ChannelSocket {
  send(data: string): void;
  close(): void;
  on(event: 'message', listener: (data: unknown) => void): void;
  on(event: 'close', listener: () => void): void;
  /**
   * `error` 必须有监听者:Node 的 EventEmitter 在没有任何 error 监听者时会把
   * `'error'` 直接抛出,而 ws 内部在连接层出错时会 emit 它。少这条监听 = 一个
   * 断线能打死整个宿主进程。
   */
  on(event: 'error', listener: (error: unknown) => void): void;
}

/** 通道的构造选项(测试用来压缩等待时间)。 */
export interface ChannelOptions {
  /** 非致命错误的日志出口。 */
  warn?: (message: string) => void;
  /** `request` 缺省超时。 */
  defaultTimeoutMs?: number;
  /** `waitReady` 缺省等待上限。 */
  readyWaitMs?: number;
  /** `waitReady` 的轮询间隔。 */
  readyPollMs?: number;
}

/** 一个页面 self-report 的就绪状态。 */
interface ReadyInfo {
  path: string;
  paths: string[];
  actions: InvestActionInfo[];
  engines: EngineInfo[];
  epoch: number;
}

/** 一条连接。`ready` 为空表示页面还没挂载完。 */
interface Entry {
  socket: ChannelSocket;
  ready?: ReadyInfo;
  /** 畸形的 ready 只警告一次:一条坏连接不该把日志刷爆。 */
  warnedMalformedReady?: boolean;
}

/** 一条在途请求。`entry` 用来在连接断开时只结算它自己那一份。 */
interface PendingRequest {
  readonly action: string;
  readonly entry: Entry;
  readonly resolve: (value: ActionResult) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** 通道对代理暴露的面;代理的 `ClientFace` 是它的子集。 */
export interface Channel {
  /** 接管一条连接;返回幂等 detach。 */
  attach(socket: ChannelSocket): () => void;
  /** 向活动页面下发一次动作并等回复。 */
  request(action: string, args: unknown, timeoutMs?: number): Promise<ActionResult>;
  /** 向所有连接发一帧;死连接被容忍。 */
  broadcast(frame: HostFrame): void;
  /** 当前连着的 socket 数。 */
  clients(): number;
  /** 至少有一条连接(不等于页面已就绪)。 */
  connected(): boolean;
  /** 活动页面自报的可用路径。 */
  paths(): readonly string[];
  /** 活动页面当前路径;没有就绪页面时 undefined。 */
  readyPath(): string | undefined;
  /** 活动页面的动作清单。 */
  actions(): readonly InvestActionInfo[];
  /** 活动页面的引擎清单。 */
  engines(): readonly EngineInfo[];
  /**
   * 这个 epoch 是否仍算「当前」。
   *
   * 判据是**高水位**(`epochFloor`),不是活动页面的 epoch:活动页卸载/断开后水位
   * 仍然保留,否则一个早已被接管的旧页面会在新页面卸载后重新通过写的 epoch 门。
   * 没有接受过任何 ready 时恒为真(从没 ready 过的旧客户端不该被当成过期请求)。
   */
  isCurrentEpoch(epoch: number): boolean;
  /** 请所有页面导航到某个路径。 */
  navigate(path: string): void;
  /** 轮询等待活动页面停在某个路径。 */
  waitReady(path: string, timeoutMs?: number): Promise<boolean>;
  /** 超时/未知 id 的迟到回复计数。 */
  lateReplies(): number;
  /** 解析失败的帧计数。 */
  malformedFrames(): number;
  /** 关闭所有连接并结算在途请求。 */
  dispose(): void;
}

/** 看起来像 ready 的原始文本(用于「畸形 ready」的一次性诊断)。 */
const READY_TOPIC = /"topic"\s*:\s*"ready"/;

/** 让定时器不要单独吊住进程;假定时器实现没有 unref,所以要做特征探测。 */
function unref(timer: ReturnType<typeof setTimeout>): void {
  (timer as { unref?: () => void }).unref?.();
}

/** 把 socket 载荷解成文本;ws 在服务端把文本帧也交成 Buffer。 */
const decoder = new TextDecoder();
function decodePayload(data: unknown): string | undefined {
  if (typeof data === 'string') return data;
  if (data instanceof Uint8Array) return decoder.decode(data);
  if (data instanceof ArrayBuffer) return decoder.decode(new Uint8Array(data));
  return undefined;
}

/**
 * 造一个通道。
 * @param options - 超时/轮询/日志出口。
 * @returns 通道。
 */
export function createChannel(options: ChannelOptions = {}): Channel {
  const warn = options.warn;
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 20_000;
  const readyWaitMs = options.readyWaitMs ?? 10_000;
  const readyPollMs = options.readyPollMs ?? 1_000;

  // Map 而不是 Set:attach 要按 socket 去重,二次 attach 必须是 no-op。
  const entries = new Map<ChannelSocket, Entry>();
  const pending = new Map<string, PendingRequest>();
  /** waitReady 的未决 finish;dispose 时统一 resolve(false)。 */
  const waiters = new Set<(value: boolean) => void>();
  let active: Entry | undefined;
  /**
   * epoch 高水位。
   *
   * 一旦接受过 epoch，就**永不回退** —— 即使页面卸载/连接断开也不清。否则一个
   * 早已被接管的旧页面会在新页面卸载后重新通过 `/chart` 的 epoch 门。
   */
  let epochFloor: number | undefined;
  let sequence = 0;
  let late = 0;
  let malformed = 0;
  let disposed = false;

  /** 发一帧;失败只 warn,不把异常抛回调用方。 */
  function send(entry: Entry, frame: HostFrame): boolean {
    try {
      entry.socket.send(serializeHostFrame(frame));
      return true;
    } catch (error) {
      warn?.(`通道发送失败:${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  }

  /** 结算满足条件的在途请求(默认超时的语义:状态未知)。 */
  function failPending(match: (request: PendingRequest) => boolean, reason: string): void {
    for (const [id, request] of [...pending]) {
      if (!match(request)) continue;
      clearTimeout(request.timer);
      pending.delete(id);
      request.resolve(failure('timeout', `${request.action}:${reason}`));
    }
  }

  /**
   * 摘掉一条连接;活动状态与它在途请求一并收尾。
   *
   * 在途请求按 `timeout` 结算而不是新造一个码:断线时「动作是否已生效」无法得知,
   * 而 timeout 的语义正是状态未知;消息里必须把这句话说出来(见 failure 文案)。
   */
  function detach(entry: Entry): void {
    if (entries.get(entry.socket) !== entry) return;
    entries.delete(entry.socket);
    if (active === entry) active = undefined;
    failPending((request) => request.entry === entry, '连接已断开,动作状态未知');
  }

  /** 处理一条回复。 */
  function handleReply(frame: Extract<ClientFrame, { ch: 'res' }>): void {
    const request = pending.get(frame.id);
    if (request === undefined) {
      // 超时之后到达、或根本不是我们发的 id:无法认领,只计数。
      late += 1;
      return;
    }
    clearTimeout(request.timer);
    pending.delete(frame.id);
    if (frame.ok) {
      request.resolve(frame.revision === undefined
        ? { ok: true, result: frame.result }
        : { ok: true, result: frame.result, revision: frame.revision });
      return;
    }
    request.resolve(failure(frame.code, frame.message));
  }

  /**
   * 处理 ready:高水位以下的一律拒绝;高水位以上按「非活动连接接管」处理。
   *
   * 同 epoch 且 owner 还活着时**不接管**:一个被 supersede 的旧页面可能因为重连
   * 或注册表变化再发一次同 epoch 的 ready,它不能把真正的 owner 挤掉(否则宿主会
   * 把写请求发给一个只读页面)。owner 卸载/断开后,同 epoch 的 ready 才是刷新/重连
   * 场景,应当接受。
   *
   * 同一 socket 的重复 ready 原地更新,不给自己发 superseded。
   */
  function handleReady(entry: Entry, frame: Extract<ClientFrame, { topic: 'ready' }>): void {
    if (epochFloor !== undefined && frame.epoch < epochFloor) {
      // 被淘汰的旧页面(哪怕换了新 socket)不能借 ready 复活。
      send(entry, { ch: 'evt', topic: 'superseded' });
      return;
    }
    if (active !== undefined && active !== entry) {
      if (frame.epoch === epochFloor && entries.has(active.socket)) {
        // owner 还握着这个 epoch:新来的同 epoch 连接是旧页面在重新自报,拒绝它。
        send(entry, { ch: 'evt', topic: 'superseded' });
        return;
      }
      send(active, { ch: 'evt', topic: 'superseded' });
      active.ready = undefined;
    }
    entry.ready = {
      path: frame.path,
      paths: [...frame.paths],
      actions: [...frame.actions],
      engines: [...frame.engines],
      epoch: frame.epoch,
    };
    active = entry;
    // 只有被接受的 ready 才推进高水位。
    epochFloor = frame.epoch;
  }

  /**
   * 处理 `not-ready`:页面卸载了,但 socket 还活着。
   *
   * 只清这条连接的 ready,不摘连接 —— 刷新/切走之后同一个页面会重新 ready。
   * 清 `active` 是必须的:否则 `readyPath()` 会继续指着一个已经不在的页面,
   * 宿主会对着它下发请求(navigate 也失去意义)。高水位 `epochFloor` 不清。
   */
  function handleNotReady(entry: Entry): void {
    entry.ready = undefined;
    // 页面已经卸载,它名下在途的请求不可能再有回包 —— 按「状态未知」立刻结算,
    // 而不是让调用方等满超时。
    failPending((request) => request.entry === entry, '页面已卸载,动作状态未知');
    if (active !== entry) return;
    active = undefined;
    // epochFloor 刻意不清:旧页面不能因为新页面卸载而重新变成“当前”。
  }

  /** 处理一条入站帧。 */
  function handleMessage(entry: Entry, data: unknown): void {
    const text = decodePayload(data);
    if (text === undefined) {
      malformed += 1;
      return;
    }
    const frame = parseClientFrame(text);
    if (frame === undefined) {
      malformed += 1;
      if (entry.warnedMalformedReady !== true && READY_TOPIC.test(text)) {
        entry.warnedMalformedReady = true;
        warn?.('收到畸形的 ready 帧,已忽略;这条连接的同类警告不再重复');
      }
      return;
    }
    if (frame.ch === 'res') {
      handleReply(frame);
      return;
    }
    if (frame.topic === 'not-ready') {
      handleNotReady(entry);
      return;
    }
    handleReady(entry, frame);
  }

  /** 向所有连接广播;不经过 `this`,方法被解构后仍然工作。 */
  function broadcastFrame(frame: HostFrame): void {
    for (const entry of entries.values()) send(entry, frame);
  }

  return {
    attach(socket) {
      // dispose 是终态;同一 socket 的二次 attach 也只该有一条连接与一份监听。
      if (disposed || entries.has(socket)) return () => {};
      const entry: Entry = { socket };
      entries.set(socket, entry);
      socket.on('message', (data) => handleMessage(entry, data));
      socket.on('close', () => detach(entry));
      return () => detach(entry);
    },

    async request(action, args, timeoutMs) {
      if (entries.size === 0) {
        return failure('client-unavailable', `${action}:没有客户端连接(先打开 dsh-invest 面板)`);
      }
      if (active === undefined) {
        return failure('ui-not-ready', `${action}:页面还没就绪`);
      }
      const entry = active;
      const timeout = timeoutMs ?? defaultTimeoutMs;
      const id = `req-${++sequence}`;
      return new Promise<ActionResult>((resolve) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolve(failure('timeout', `${action}:超时(${timeout}ms),动作状态未知`));
        }, timeout);
        unref(timer);
        pending.set(id, { action, entry, resolve, timer });
        if (!send(entry, { ch: 'req', id, action, args, deadlineMs: timeout })) {
          // 连发送都失败,就一定不会有回包;立刻按「状态未知」收尾,而不是等满超时。
          clearTimeout(timer);
          pending.delete(id);
          resolve(failure('timeout', `${action}:发送失败,动作状态未知`));
        }
      });
    },

    broadcast(frame) {
      broadcastFrame(frame);
    },

    clients() {
      return entries.size;
    },

    connected() {
      return entries.size > 0;
    },

    paths() {
      return active?.ready === undefined ? [] : [...active.ready.paths];
    },

    readyPath() {
      return active?.ready?.path;
    },

    actions() {
      return active?.ready === undefined ? [] : [...active.ready.actions];
    },

    engines() {
      return active?.ready === undefined ? [] : [...active.ready.engines];
    },

    isCurrentEpoch(epoch) {
      return epochFloor === undefined || epoch >= epochFloor;
    },

    navigate(path) {
      broadcastFrame({ ch: 'evt', topic: 'navigate', path });
    },

    waitReady(path, timeoutMs) {
      const isThere = (): boolean => active?.ready?.path === path;
      if (isThere()) return Promise.resolve(true);
      const limit = timeoutMs ?? readyWaitMs;
      return new Promise<boolean>((resolve) => {
        let poll: ReturnType<typeof setTimeout> | undefined;
        let deadline: ReturnType<typeof setTimeout> | undefined;
        const finish = (value: boolean): void => {
          waiters.delete(finish);
          clearTimeout(deadline);
          if (poll !== undefined) clearTimeout(poll);
          resolve(value);
        };
        waiters.add(finish);
        deadline = setTimeout(() => finish(false), limit);
        unref(deadline);
        const tick = (): void => {
          if (isThere()) {
            finish(true);
            return;
          }
          poll = setTimeout(tick, readyPollMs);
          unref(poll);
        };
        poll = setTimeout(tick, readyPollMs);
        unref(poll);
      });
    },

    lateReplies() {
      return late;
    },

    malformedFrames() {
      return malformed;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of [...entries.values()]) {
        entries.delete(entry.socket);
        try {
          entry.socket.close();
        } catch {
          /* 连接已经不在了:清理路径不该因为一条死连接中断。 */
        }
      }
      active = undefined;
      for (const finish of [...waiters]) finish(false);
      failPending(() => true, '通道已释放,动作状态未知');
      entries.clear();
    },
  };
}

/** 升级请求的最小切面(remoteAddress 用于 loopback 门,headers 用于同源门)。 */
export interface UpgradeRequestLike {
  socket?: { remoteAddress?: string };
  /** Node 已把 header 名字小写;这里按小写键读取。 */
  headers?: Record<string, string | string[] | undefined>;
}

/** 升级 socket 的最小切面(拒绝时唯一要做的动作)。 */
export interface UpgradeSocketLike {
  destroy(): void;
}

/** WebSocketServer 在 `noServer` 模式下被用到的方法(只有 error 监听是可选的)。 */
export interface UpgradeServerLike {
  handleUpgrade(req: unknown, socket: unknown, head: unknown, onSocket: (socket: ChannelSocket) => void): void;
  close(): void;
  on?(event: 'error', listener: (error: unknown) => void): void;
}

/** 取 header 的第一个值;Node 的 `set-cookie` 之类才可能是数组。 */
function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** host 比较前统一大小写与尾斜杠。 */
function normalizeHost(value: string): string {
  return value.replace(/\/+$/, '').toLowerCase();
}

/**
 * Origin 门。
 *
 * 浏览器会给 WebSocket 带上 `Origin`,而 loopback 门只证明「请求来自本机」——
 * 一个任意网页都能从本机发起连接。所以有 Origin 时必须证明它与 Host 同源,
 * 否则升级请求会把执行体交给一个 drive-by 页面。
 *
 * Origin 缺席时放行:非浏览器客户端(curl/脚本/测试)不会带它,而它们已经过了
 * loopback 门。`Origin: null` 明确拒绝。
 * @param req - 升级请求。
 * @returns 是否可以继续握手。
 */
function sameOrigin(req: UpgradeRequestLike): boolean {
  const origin = firstHeader(req.headers?.origin);
  if (origin === undefined) return true;
  const host = firstHeader(req.headers?.host);
  if (host === undefined || origin === 'null') return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  return normalizeHost(originHost) === normalizeHost(host);
}

/**
 * 造 upgrade 处理器:先过 loopback 门与同源门,再把握手交给 WebSocketServer。
 *
 * 两道门都在 `handleUpgrade` **之前**:WebSocket 握手一旦被接管,响应就不再经过
 * HTTP 那一层的接口检查,所以判断必须是升级路径上自己的第一件事。
 * @param options - 通道、升级服务器、loopback 判定与 warn 出口。
 * @returns upgrade 处理器。
 */
export function createUpgradeHandler(options: {
  readonly channel: Pick<Channel, 'attach'>;
  readonly server: UpgradeServerLike;
  readonly isLoopback: (req: UpgradeRequestLike) => boolean;
  readonly warn?: (message: string) => void;
}): (req: UpgradeRequestLike, socket: UpgradeSocketLike, head: unknown) => void {
  // WebSocketServer 自身也会 emit 'error';没有监听者时同样会变成进程级异常。
  options.server.on?.('error', (error) => {
    options.warn?.(`WebSocketServer 出错:${error instanceof Error ? error.message : String(error)}`);
  });
  return (req, socket, head) => {
    if (!options.isLoopback(req)) {
      socket.destroy();
      return;
    }
    if (!sameOrigin(req)) {
      socket.destroy();
      return;
    }
    options.server.handleUpgrade(req, socket, head, (client) => {
      // 必须在 attach 之前:ws 的 'error' 没有监听者时,Node 会把事件变成进程级异常。
      client.on('error', (error) => {
        options.warn?.(`WebSocket 连接出错:${error instanceof Error ? error.message : String(error)}`);
      });
      options.channel.attach(client);
    });
  };
}
