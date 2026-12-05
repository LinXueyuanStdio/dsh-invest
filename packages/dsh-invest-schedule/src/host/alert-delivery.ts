/**
 * 宿主投递：事件提醒与价格预警共用的一条 `ctx.schedule.create`。
 *
 * 只做「命中后建一条真实的一次性宿主任务」；inbox 不经过这里。宿主没装配
 * `ctx.schedule` 或全局 `hostPage` 关闭时返回失败回执，不静默降级。
 *
 * @module dsh-invest-schedule/host/alert-delivery
 */

/** 宿主的 `ctx.schedule` 最小面。 */
export interface HostScheduleLike {
  create(request: {
    readonly title: string;
    readonly prompt: string;
    readonly timing: { readonly kind: 'at'; readonly at: string };
    readonly target?:
      | { readonly kind: 'session'; readonly sessionId: string }
      | { readonly kind: 'new_once' };
  }): Promise<unknown>;
}

/** 投递依赖。 */
export interface AlertDeliveryDeps {
  readonly hostSchedule: () => HostScheduleLike | undefined;
  readonly hostPage: () => boolean;
  readonly now: () => number;
}

/** 宿主投递回执。 */
export type HostDeliveryReceipt =
  | { readonly delivery: 'host'; readonly deliveryRef?: string }
  | { readonly delivery: 'failed'; readonly deliveryError: string };

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/**
 * 建一条宿主一次性任务。
 * @param input - 标题、prompt、绑定会话与命中时刻。
 * @param deps - 宿主服务、全局开关与时钟。
 * @returns 回执；不抛错。
 */
export async function deliverHostAlert(
  input: {
    readonly title: string;
    readonly prompt: string;
    readonly sessionId?: string;
    /** 命中时刻（ISO）；任务排在 max(now, 命中) + 5s。 */
    readonly at: string;
  },
  deps: AlertDeliveryDeps,
): Promise<HostDeliveryReceipt> {
  if (!deps.hostPage()) {
    return { delivery: 'failed', deliveryError: '宿主投递已在插件设置里关闭(hostPage=false)' };
  }
  const host = deps.hostSchedule();
  if (host === undefined) {
    return { delivery: 'failed', deliveryError: '宿主没有装配 ctx.schedule' };
  }
  const at = new Date(Math.max(deps.now(), Date.parse(input.at)) + 5_000).toISOString();
  const target = input.sessionId === undefined
    ? { kind: 'new_once' as const }
    : { kind: 'session' as const, sessionId: input.sessionId };
  try {
    const created = await host.create({
      title: input.title.slice(0, 120),
      prompt: input.prompt,
      timing: { kind: 'at', at },
      target,
    });
    const id = textOf(recordOf(created)?.['id']);
    return { delivery: 'host', ...(id === undefined ? {} : { deliveryRef: id }) };
  } catch (error) {
    return { delivery: 'failed', deliveryError: error instanceof Error ? error.message : String(error) };
  }
}
