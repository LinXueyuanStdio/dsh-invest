/**
 * 执行会话自己的账户通道：`balance` / `orders` / `positions` / `myTrades`。
 *
 * 实盘的账户事实来自交易所的用户数据流（`watchBalance` 这类），paper 的账本在
 * 执行会话自己的日志里。两者对 agent 是同一组订阅通道，所以这里把**会话视图**
 * 按同一套 semantics 折成帧：首帧给当前快照，之后只推变化的那一行。
 *
 * 行情通道不经过这里 —— 它们仍由真实行情源供给。
 *
 * @module dsh-invest/host/trading/executor-account-stream
 */

import type { ExecutorSessionView, ExecutorViewEvent } from 'dsh-invest-executor-api';

/** 由会话账本供给的账户通道。 */
export type AccountStreamKind = 'balance' | 'orders' | 'positions' | 'myTrades';

const ACCOUNT_KINDS: readonly AccountStreamKind[] = ['balance', 'orders', 'positions', 'myTrades'];

/**
 * 这个 kind 是不是会话账户通道。
 * @param kind - 订阅 kind。
 * @returns 是账户通道时收窄类型。
 */
export function isAccountStreamKind(kind: string): kind is AccountStreamKind {
  return (ACCOUNT_KINDS as readonly string[]).includes(kind);
}

/** 一帧的投递面；背压与投递由订阅层负责。 */
export type AccountStreamPush = (payload: unknown) => void;

/** 首帧条数上限：历史订单/成交不该在订阅打开时刷屏。 */
const PRIME_LIMIT = 50;

/** 首帧之后的变化检测器。 */
export interface AccountStreamTicker {
  /** 打开时的当前快照。 */
  prime(view: ExecutorSessionView): void;
  /** 视图前进后只推变化。 */
  update(view: ExecutorSessionView): void;
}

function rowsOf(kind: AccountStreamKind, view: ExecutorSessionView, accountId: string | undefined): readonly unknown[] {
  const visible = <T extends { readonly accountId: string }>(rows: readonly T[]): readonly T[] =>
    accountId === undefined ? rows : rows.filter((row) => row.accountId === accountId);
  switch (kind) {
    case 'balance': return visible(view.accounts);
    case 'positions': return visible(view.positions);
    case 'orders': return visible(view.orders);
    case 'myTrades': return visible(view.fills);
  }
}

/** 一条可比较的身份；余额按账户，其余按各自的业务主键。 */
function rowKeyOf(kind: AccountStreamKind, row: unknown): string {
  const record = row as Record<string, unknown>;
  if (kind === 'balance') return String(record['accountId'] ?? '');
  if (kind === 'orders') return String(record['clientOrderId'] ?? '');
  if (kind === 'myTrades') return String(record['fillId'] ?? '');
  const instrument = record['instrument'] as Record<string, unknown> | undefined;
  return [record['executorId'], record['accountId'], instrument?.['venue'], instrument?.['market'], instrument?.['ticker']].join('\u0000');
}

/**
 * 造一个按 kind 推送会话账户帧的 ticker。
 * @param kind - 账户通道。
 * @param push - 帧投递。
 * @param accountId - 只看一个账户；省略 = 会话全部账户。
 * @returns 首帧与增量两个入口。
 */
export function createAccountStreamTicker(
  kind: AccountStreamKind,
  push: AccountStreamPush,
  accountId?: string,
): AccountStreamTicker {
  /** 已经推过的行指纹；余额整组比较，其余按行主键。 */
  let seen = new Map<string, string>();
  let balanceSignature: string | undefined;

  const emit = (rows: readonly unknown[]): void => {
    if (kind === 'balance') {
      if (rows.length === 0) return;
      const signature = JSON.stringify(rows);
      if (signature === balanceSignature) return;
      balanceSignature = signature;
      push([...rows]);
      return;
    }
    for (const row of rows) {
      if (seen.get(rowKeyOf(kind, row)) === JSON.stringify(row)) continue;
      push(row);
    }
  };

  const remember = (rows: readonly unknown[]): void => {
    seen = new Map(rows.map((row) => [rowKeyOf(kind, row), JSON.stringify(row)]));
  };

  const recent = (rows: readonly unknown[]): readonly unknown[] => {
    if (kind === 'orders' || kind === 'myTrades') {
      return [...rows]
        .sort((left, right) => Number((right as { time?: unknown }).time ?? 0) - Number((left as { time?: unknown }).time ?? 0))
        .slice(0, PRIME_LIMIT);
    }
    return rows;
  };

  return {
    prime(view) {
      const rows = rowsOf(kind, view, accountId);
      if (kind === 'balance') {
        remember(rows);
        balanceSignature = undefined;
        emit(rows);
        return;
      }
      const initial = recent(rows);
      remember(initial);
      for (const row of initial) push(row);
    },
    update(view) {
      const rows = rowsOf(kind, view, accountId);
      if (kind === 'balance') {
        emit(rows);
        remember(rows);
        return;
      }
      emit(rows);
      remember(rows);
    },
  };
}

/** 一条账户订阅的源；`start` 同步返回停止函数。 */
export interface AccountStreamSource {
  start(push: AccountStreamPush, signal: AbortSignal): () => void;
}

/**
 * 把一条执行会话视图流折成账户帧。
 *
 * 首帧是 `view/replace`（订阅层保证），之后是 patch；补丁按顶层键合并，
 * 与页面的视图流同一套语义。
 * @param options - kind、账户过滤与上游视图流。
 * @returns 可启动的订阅源。
 */
export function createAccountStreamSource(options: {
  readonly kind: AccountStreamKind;
  readonly accountId?: string;
  readonly open: () => AsyncIterable<ExecutorViewEvent>;
}): AccountStreamSource {
  return {
    start(push, signal) {
      let stopped = false;
      let iterator: AsyncIterator<ExecutorViewEvent> | undefined;
      let view: ExecutorSessionView | undefined;
      const ticker = createAccountStreamTicker(options.kind, push, options.accountId);
      const halt = (): void => {
        stopped = true;
        void iterator?.return?.();
      };
      signal.addEventListener('abort', halt, { once: true });
      void (async () => {
        try {
          iterator = options.open()[Symbol.asyncIterator]();
          if (stopped) {
            void iterator.return?.();
            return;
          }
          for (;;) {
            const next = await iterator.next();
            if (stopped || next.done === true) break;
            if (next.value.type === 'view/replace') {
              if (view === undefined) ticker.prime(next.value.view);
              else ticker.update(next.value.view);
              view = next.value.view;
              continue;
            }
            view = { ...(view as ExecutorSessionView), ...next.value.patch };
            ticker.update(view);
          }
        } catch {
          // 会话读失败：这一条订阅不再有帧，停止由订阅层收口。
        }
      })();
      return () => {
        signal.removeEventListener('abort', halt);
        halt();
      };
    },
  };
}
