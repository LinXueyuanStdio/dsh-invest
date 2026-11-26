import { createHash, randomUUID } from 'node:crypto';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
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
    const injectionId = `inj_${newId()}`;
    const messageId = `msg_${injectionId}`;
    const text = injectionBodyOf(delivery);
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
