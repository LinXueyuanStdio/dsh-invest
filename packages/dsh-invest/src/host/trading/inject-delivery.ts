import { createHash, randomUUID } from 'node:crypto';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { MuxSubscriptionDelivery } from '../mux/session-subscriptions.ts';

/** 订阅帧交给 agent 的正文上限（UTF-8 字节）；与 format 的 inject 校验一致。 */
const MAX_BODY_BYTES = 16_384;

/** agent 的最小面：只认 `followup`。 */
interface AgentLike {
  followup?(input: unknown): unknown;
}

interface AgentsLike {
  get?(id: string): unknown;
}

export interface InjectionDeliveryOptions {
  /** 写一条 pending 事件；宿主按订阅归属找到对应会话并负责盖 seq/at。 */
  readonly append: (input: MuxSubscriptionDelivery, event: PendingExecutorEvent) => Promise<void>;
  /** 惰性取 `ctx.agents`；服务晚到时不用重建投递面。 */
  readonly agents: () => unknown;
  readonly now?: () => number;
  /** 稳定 id；测试可注入。 */
  readonly newId?: () => string;
}

/** 一次投递的结果；messageId 是 agent 侧去重键，没有投递时不返回。 */
export interface InjectionDeliveryResult {
  readonly messageId?: string;
  readonly agentSeq?: number;
}

export type InjectionDeliver = (input: MuxSubscriptionDelivery) => Promise<InjectionDeliveryResult>;

/** 恢复面：读日志里的 prepared/sent，按 messageId 收口，不生成第二条注入。 */
export interface InjectionRecoveryInput {
  readonly events: readonly ExecutorEvent[];
  readonly append: (event: PendingExecutorEvent) => Promise<void>;
  /** 可选：查 agent inbox 是否已有 messageId；缺席时按「没有」处理并同 id 重发。 */
  readonly hasMessage?: (agentSessionId: string, messageId: string) => boolean | Promise<boolean>;
}

interface RecoveryEntry {
  readonly injectionId: string;
  readonly agentSessionId: string;
  readonly messageId: string;
  readonly text: string;
  readonly sent: boolean;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 折叠空白后按 UTF-8 字节截断；inject 的正文允许换行，但上限按字节算。 */
function bodyOf(text: string): string {
  if (Buffer.byteLength(text, 'utf8') <= MAX_BODY_BYTES) return text;
  let out = text;
  while (Buffer.byteLength(out, 'utf8') > MAX_BODY_BYTES) out = out.slice(0, Math.floor(out.length * 0.9));
  return out;
}

function digestOf(text: string): string {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`;
}

function keyText(key: unknown): string {
  if (typeof key === 'string') return key.slice(0, 200);
  try {
    const text = JSON.stringify(key);
    return (text === undefined ? String(key) : text).slice(0, 200);
  } catch {
    return '';
  }
}

/** 一条日志展示事件是不是「投递记账」（`inject/*`）。 */
function isInjectionEntry(entry: unknown): boolean {
  if (entry === null || typeof entry !== 'object') return false;
  const type = (entry as { type?: unknown }).type;
  return typeof type === 'string' && type.startsWith('inject/');
}

/**
 * 把订阅帧折成可投递的载荷；返回 undefined 表示这一帧不该投给 agent。
 *
 * `inject/*` 是**上一次投递自己写下**的记账事件。把它再折成一次注入，就是
 * 「投递唤醒投递」：一次注入写 3 条 inject 事件，每条又被投递成一次注入，
 * 于是呈指数级自激（真会话里抓到过 `exec-journal` 订阅的无限循环）。
 * journal 的首帧 `opened.entries` 同样要摘掉这些行，否则一次打开就会把整段
 * 注入历史塞进同一句提示。页面走 mux 连接，不经过这里，仍然能看到 inject 行。
 * @param payload - 订阅帧的原始载荷。
 * @returns 可投递的载荷；`undefined` = 吞掉这一帧。
 */
export function injectionPayloadOf(payload: unknown): unknown | undefined {
  if (payload === null || typeof payload !== 'object') return payload;
  const row = payload as Record<string, unknown>;
  if (row['type'] === 'entry' && isInjectionEntry(row['entry'])) return undefined;
  if (row['type'] === 'opened' && Array.isArray(row['entries'])) {
    return { ...row, entries: row['entries'].filter((entry) => !isInjectionEntry(entry)) };
  }
  return payload;
}

/** 订阅帧 → 给 agent 的一条 user message；只带这一帧，不拼完整日志。 */
export function injectionBodyOf(delivery: MuxSubscriptionDelivery): string {
  const at = delivery.meta === undefined || delivery.meta.asOf === undefined
    ? ''
    : ` @ ${new Date(delivery.meta.asOf).toISOString()}`;
  let payload: string;
  try {
    payload = JSON.stringify(delivery.payload);
  } catch {
    payload = String(delivery.payload);
  }
  if (payload === undefined) payload = String(delivery.payload);
  return bodyOf(
    `[dsh-invest ${delivery.kind} ${keyText(delivery.key)}${at}]\n${payload}`,
  );
}

/**
 * 把订阅帧写成 inject 四态并投递给 agent。
 *
 * 顺序是 prepared（先落盘）→ followup → sent → delivered；投递失败只写 failed，
 * 不排队、不重试。agentSeq 是本投递面按 agent 记的序号：宿主拿不到 agent 内部
 * 消息序号，拿一个递增的投递序号比伪造时间诚实。
 */
/**
 * 重启后收口未完成的注入：已投过但没确认的补 delivered；没有投过的同 messageId
 * 重投一次；agent 不在线写 failed。不写第二条 prepared，也不生成新 id。
 */
export async function recoverInjections(
  options: InjectionRecoveryInput & { readonly agents: () => unknown; readonly now?: () => number },
): Promise<number> {
  const now = options.now ?? Date.now;
  const prepared = new Map<string, RecoveryEntry>();
  const terminal = new Set<string>();
  const sent = new Set<string>();
  const deliveredSeq = new Map<string, number>();
  for (const event of options.events) {
    const data = event.data;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) continue;
    const row = data as Record<string, unknown>;
    const injectionId = row['injectionId'];
    if (typeof injectionId !== 'string' || injectionId === '') continue;
    if (event.type === 'inject/prepared') {
      const agentSessionId = row['agentSessionId'];
      const messageId = row['messageId'];
      const text = row['text'];
      if (typeof agentSessionId !== 'string' || typeof messageId !== 'string' || typeof text !== 'string') continue;
      prepared.set(injectionId, { injectionId, agentSessionId, messageId, text, sent: false });
      continue;
    }
    if (event.type === 'inject/sent') sent.add(injectionId);
    if (event.type === 'inject/delivered') {
      terminal.add(injectionId);
      const seq = row['agentSeq'];
      const entry = prepared.get(injectionId);
      if (entry !== undefined && typeof seq === 'number') {
        deliveredSeq.set(entry.agentSessionId, Math.max(deliveredSeq.get(entry.agentSessionId) ?? 0, seq));
      }
    }
    if (event.type === 'inject/failed') terminal.add(injectionId);
  }
  const lookup = (agentSessionId: string): AgentLike | undefined => {
    const service = options.agents();
    if (service === null || typeof service !== 'object') return undefined;
    const agents = service as AgentsLike;
    if (typeof agents.get !== 'function') return undefined;
    try {
      const agent = agents.get(agentSessionId);
      return agent !== null && typeof agent === 'object' ? agent as AgentLike : undefined;
    } catch {
      return undefined;
    }
  };
  let resolved = 0;
  for (const [injectionId, entry] of prepared) {
    if (terminal.has(injectionId)) continue;
    const wasSent = sent.has(injectionId) || entry.sent;
    let found = false;
    if (options.hasMessage !== undefined) {
      try { found = await options.hasMessage(entry.agentSessionId, entry.messageId); } catch { found = false; }
    }
    if (found) {
      const seq = (deliveredSeq.get(entry.agentSessionId) ?? 0) + 1;
      deliveredSeq.set(entry.agentSessionId, seq);
      await options.append({ v: 2, type: 'inject/delivered', data: { injectionId, agentSeq: seq } });
      resolved += 1;
      continue;
    }
    const agent = lookup(entry.agentSessionId);
    if (agent === undefined || typeof agent.followup !== 'function') {
      await options.append({ v: 2, type: 'inject/failed', data: { injectionId, reason: 'offline' } });
      resolved += 1;
      continue;
    }
    try {
      agent.followup({
        id: entry.messageId,
        role: 'user',
        content: [{ type: 'text', text: entry.text }],
        source: { kind: 'dsh-invest.executor' },
      });
    } catch (error) {
      await options.append({
        v: 2,
        type: 'inject/failed',
        data: { injectionId, reason: `throws:${messageOf(error)}`.slice(0, 200) },
      });
      resolved += 1;
      continue;
    }
    if (!wasSent) await options.append({ v: 2, type: 'inject/sent', data: { injectionId, at: now() } });
    const seq = (deliveredSeq.get(entry.agentSessionId) ?? 0) + 1;
    deliveredSeq.set(entry.agentSessionId, seq);
    await options.append({ v: 2, type: 'inject/delivered', data: { injectionId, agentSeq: seq } });
    resolved += 1;
  }
  return resolved;
}

export function createInjectionDelivery(options: InjectionDeliveryOptions): InjectionDeliver {
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => randomUUID().replaceAll('-', '').slice(0, 12));
  const agentSeq = new Map<string, number>();

  function lookup(agentSessionId: string): AgentLike | undefined {
    const service = options.agents();
    if (service === null || typeof service !== 'object') return undefined;
    const agents = service as AgentsLike;
    if (typeof agents.get !== 'function') return undefined;
    try {
      const agent = agents.get(agentSessionId);
      return agent !== null && typeof agent === 'object' ? agent as AgentLike : undefined;
    } catch {
      return undefined;
    }
  }

  return async (delivery) => {
    const payload = injectionPayloadOf(delivery.payload);
    if (payload === undefined) return {};
    const injectionId = `inj_${newId()}`;
    const messageId = `msg_${injectionId}`;
    const text = injectionBodyOf(payload === delivery.payload ? delivery : { ...delivery, payload });
    await options.append(delivery, {
      v: 2,
      type: 'inject/prepared',
      data: {
        injectionId,
        subscriptionId: delivery.subscriptionId,
        agentSessionId: delivery.agentSessionId,
        source: {
          kind: delivery.kind,
          key: keyText(delivery.key),
          ...(delivery.meta?.asOf === undefined ? {} : { at: delivery.meta.asOf }),
        },
        messageId,
        digest: digestOf(text),
        text,
      },
    });

    const agent = lookup(delivery.agentSessionId);
    if (agent === undefined || typeof agent.followup !== 'function') {
      await options.append(delivery, {
        v: 2,
        type: 'inject/failed',
        data: { injectionId, reason: 'offline' },
      });
      return {};
    }
    try {
      agent.followup({
        id: messageId,
        role: 'user',
        content: [{ type: 'text', text }],
        source: {
          kind: 'dsh-invest.executor',
          subscriptionId: delivery.subscriptionId,
          kindId: delivery.kind,
        },
      });
    } catch (error) {
      await options.append(delivery, {
        v: 2,
        type: 'inject/failed',
        data: { injectionId, reason: `throws:${messageOf(error)}`.slice(0, 200) },
      });
      return {};
    }
    const seq = (agentSeq.get(delivery.agentSessionId) ?? 0) + 1;
    agentSeq.set(delivery.agentSessionId, seq);
    await options.append(delivery, { v: 2, type: 'inject/sent', data: { injectionId, at: now() } });
    await options.append(delivery, { v: 2, type: 'inject/delivered', data: { injectionId, agentSeq: seq } });
    return { messageId, agentSeq: seq };
  };
}
