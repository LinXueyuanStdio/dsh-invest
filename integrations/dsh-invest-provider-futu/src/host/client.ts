/** OpenD 会话：初始化 → 请求历史 K 线。 */

import type { SocketLike } from 'dsh-invest';
import { CMD_HISTORY_KL, CMD_INIT, DEFAULT_WS_URL } from '../shared/descriptor.ts';
import { responseOf, requestFrame } from './frame.ts';
import { Writer, allBytesOf, bytesField, doubleField, fieldsOf, numberField, textOf } from './proto.ts';
import type { FutuSymbol } from './symbol.ts';

export interface KLineRow {
  readonly time: string;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
}

export interface FutuClient {
  historyKLine(input: {
    readonly symbol: FutuSymbol;
    readonly klType: number;
    readonly beginDate: string;
    readonly endDate: string;
    readonly maxCount: number;
  }): Promise<readonly KLineRow[]>;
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
  let ready: Promise<void> | undefined;

  const init = async (): Promise<SocketLike> => {
    const opened = await options.openWebSocket(options.url ?? DEFAULT_WS_URL);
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
    return opened;
  };

  return {
    async historyKLine(input) {
      if (ready === undefined) {
        const opening = init();
        ready = opening.then(() => undefined);
        socket = await opening;
      } else {
        await ready;
      }
      if (socket === undefined) throw new FutuError('OpenD 连接未建立', false);
      const security = new Writer().int(1, input.symbol.marketCode).string(2, input.symbol.code).finish();
      const c2s = new Writer()
        .int(1, 0)
        .int(2, input.klType)
        .bytes(3, security)
        .string(4, input.beginDate)
        .string(5, input.endDate)
        .int(6, input.maxCount)
        .finish();
      socket.send(requestFrame(CMD_HISTORY_KL, new Writer().bytes(1, c2s).finish()));
      const frame = responseOf(await socket.receive());
      if (frame.cmd !== CMD_HISTORY_KL) throw new FutuError(`K 线响应 cmd=${frame.cmd}`, false);
      const fields = fieldsOf(frame.body);
      const retType = numberField(fields, 1) ?? -400;
      if (retType !== 0) {
        const message = textOf(bytesField(fields, 2)) ?? '未知错误';
        throw new FutuError(`OpenD 拉取 K 线失败：${message}`, isEntitlement(message));
      }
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
    close() {
      socket?.close();
      socket = undefined;
      ready = undefined;
    },
  };
}
