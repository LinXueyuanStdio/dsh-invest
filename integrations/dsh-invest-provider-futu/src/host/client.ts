/** OpenD 会话：初始化 → 请求行情 / 静态信息。 */

import type { SocketLike } from 'dsh-invest';
import { CMD_HISTORY_KL, CMD_INIT, CMD_KEEP_ALIVE, CMD_ORDER_BOOK, CMD_STATIC_INFO, CMD_SUB, CMD_TICKER, DEFAULT_WS_URL } from '../shared/descriptor.ts';
import { responseOf, requestFrame } from './frame.ts';
import { Writer, allBytesOf, bytesField, doubleField, fieldsOf, numberField, textOf, type Field } from './proto.ts';
import type { FutuSymbol } from './symbol.ts';

export interface KLineRow {
  readonly time: string;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
}

/** `Qot_GetStaticInfo` 的一行：`SecurityStaticBasic` 里目录需要的字段。 */
export interface StaticInfoRow {
  readonly market: number;
  readonly code: string;
  readonly name: string;
  /** 上游标了退市/停牌；目录只留在市标的。 */
  readonly delisting: boolean;
}

export interface FutuClient {
  subscribe(symbol: FutuSymbol, channel: 'orderbook' | 'trades'): Promise<() => Promise<readonly Field[]>>;
  historyKLine(input: {
    readonly symbol: FutuSymbol;
    readonly klType: number;
    readonly beginDate: string;
    readonly endDate: string;
    readonly maxCount: number;
  }): Promise<readonly KLineRow[]>;
  /** 按 `market + secType` 拉全市场静态信息（不传代码表）。 */
  staticInfo(input: {
    readonly marketCode: number;
    readonly secType: number;
  }): Promise<readonly StaticInfoRow[]>;
  close(): void;
}

/** 上游返回 retType != 0；`notCovered` 供分类用。 */
export class FutuError extends Error {
  constructor(message: string, readonly notCovered: boolean) {
    super(message);
    this.name = 'FutuError';
  }
}

/** 权限/订阅类措辞都在 retMsg 里。 */
function isEntitlement(message: string): boolean {
  return /权限|订阅|额度|未开通|无权限/.test(message);
}

export function createFutuClient(options: {
  readonly openWebSocket: (url: string) => Promise<SocketLike>;
  readonly url?: string;
  readonly clientId?: string;
}): FutuClient {
  let socket: SocketLike | undefined;
  let heartbeatMs = 0;
  let nextHeartbeat = Infinity;
  let connecting: Promise<SocketLike> | undefined;

  const init = async (): Promise<SocketLike> => {
    const opened = await options.openWebSocket(options.url ?? DEFAULT_WS_URL);
    try {
      const c2s = new Writer().int(1, 101).string(2, options.clientId ?? 'dsh-invest').finish();
      const body = new Writer().bytes(1, c2s).finish();
      opened.send(requestFrame(CMD_INIT, body));
      const frame = responseOf(await opened.receive());
      if (frame.cmd !== CMD_INIT) throw new FutuError(`初始化响应 cmd=${frame.cmd}，期望 ${CMD_INIT}`, false);
      const fields = fieldsOf(frame.body);
      const retType = numberField(fields, 1) ?? -400;
      if (retType !== 0) {
        const message = textOf(bytesField(fields, 2)) ?? '未知错误';
        throw new FutuError(`OpenD 初始化失败：${message}`, isEntitlement(message));
      }
      const initData = bytesField(fields, 4);
      const interval = initData && numberField(fieldsOf(initData), 5);
      // 在服务端给定间隔的一半后，随下一次行情轮询串行发送心跳。
      heartbeatMs = interval ? interval * 500 : 0;
      nextHeartbeat = heartbeatMs ? Date.now() + heartbeatMs : Infinity;
      return opened;
    } catch (error) {
      // 握手没成交时这条连接无人持有；不关就泄漏到下一次尝试。
      try { opened.close(); } catch { /* 原始错误优先 */ }
      throw error;
    }
  };

  const connect = async (): Promise<SocketLike> => {
    connecting ??= init();
    const pending = connecting;
    try {
      socket = await pending;
    } catch (error) {
      /*
       * 失败不进缓存：下一次调用重新连。这条拒绝只能由调用方消费——宿主对未处理
       * 的拒绝是 fail-loud（直接结束进程），而「OpenD 没开」只是一次上游错误。
       */
      if (connecting === pending) connecting = undefined;
      throw error;
    }
    return socket;
  };

  /** 发一条业务请求并解出 `Response` 的字段；retType 非 0 一律抛。 */
  const call = async (cmd: number, c2s: Uint8Array): Promise<readonly Field[]> => {
    const opened = await connect();
    opened.send(requestFrame(cmd, new Writer().bytes(1, c2s).finish()));
    const frame = responseOf(await opened.receive());
    if (frame.cmd !== cmd) throw new FutuError(`响应 cmd=${frame.cmd}，期望 ${cmd}`, false);
    const fields = fieldsOf(frame.body);
    const retType = numberField(fields, 1) ?? -400;
    if (retType !== 0) {
      const message = textOf(bytesField(fields, 2)) ?? '未知错误';
      throw new FutuError(`OpenD 请求 ${cmd} 失败：${message}`, isEntitlement(message));
    }
    return fields;
  };

  return {
    async subscribe(symbol, channel) {
      const depth = channel === 'orderbook';
      const security = new Writer().int(1, symbol.marketCode).string(2, symbol.code).finish();
      // 不注册推送，保证此连接上一次请求只对应一条响应。
      await call(CMD_SUB, new Writer().bytes(1, security).int(2, depth ? 2 : 4).int(3, 1).int(4, 0).finish());
      const request = new Writer().bytes(1, security).int(2, depth ? 10 : 1000).finish();
      return async () => {
        if (Date.now() >= nextHeartbeat) {
          await call(CMD_KEEP_ALIVE, new Writer().int(1, Math.floor(Date.now() / 1000)).finish());
          nextHeartbeat = Date.now() + heartbeatMs;
        }
        const fields = await call(depth ? CMD_ORDER_BOOK : CMD_TICKER, request);
        const s2c = bytesField(fields, 4);
        if (!s2c) throw new FutuError('OpenD 行情响应缺少 S2C', false);
        return fieldsOf(s2c);
      };
    },
    async historyKLine(input) {
      const security = new Writer().int(1, input.symbol.marketCode).string(2, input.symbol.code).finish();
      const c2s = new Writer()
        .int(1, 0)
        .int(2, input.klType)
        .bytes(3, security)
        .string(4, input.beginDate)
        .string(5, input.endDate)
        .int(6, input.maxCount)
        .finish();
      const fields = await call(CMD_HISTORY_KL, c2s);
      const s2c = bytesField(fields, 4);
      if (s2c === undefined) return [];
      const rows: KLineRow[] = [];
      for (const raw of allBytesOf(fieldsOf(s2c), 2)) {
        const kl = fieldsOf(raw);
        const time = textOf(bytesField(kl, 1));
        const blank = (numberField(kl, 2) ?? 0) !== 0;
        if (time === undefined || blank) continue;
        const open = doubleField(kl, 4);
        const high = doubleField(kl, 3);
        const low = doubleField(kl, 5);
        const close = doubleField(kl, 6);
        if (open === undefined || high === undefined || low === undefined || close === undefined) continue;
        const volume = numberField(kl, 8);
        rows.push({ time, open, high, low, close, ...(volume === undefined ? {} : { volume }) });
      }
      return rows;
    },
    async staticInfo(input) {
      const c2s = new Writer().int(1, input.marketCode).int(2, input.secType).finish();
      const fields = await call(CMD_STATIC_INFO, c2s);
      const s2c = bytesField(fields, 4);
      if (s2c === undefined) return [];
      const rows: StaticInfoRow[] = [];
      for (const raw of allBytesOf(fieldsOf(s2c), 1)) {
        const basic = bytesField(fieldsOf(raw), 1);
        if (basic === undefined) continue;
        const base = fieldsOf(basic);
        const security = bytesField(base, 1);
        if (security === undefined) continue;
        const securityFields = fieldsOf(security);
        const code = textOf(bytesField(securityFields, 2))?.trim();
        const name = textOf(bytesField(base, 5))?.trim();
        if (code === undefined || code === '' || name === undefined || name === '') continue;
        rows.push({
          market: numberField(securityFields, 1) ?? input.marketCode,
          code,
          name,
          delisting: (numberField(base, 7) ?? 0) !== 0,
        });
      }
      return rows;
    },
    close() {
      socket?.close();
      socket = undefined;
      connecting = undefined;
    },
  };
}
