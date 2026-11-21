/**
 * agent session 的 1:1 link 投影。
 *
 * link 是日志里的一等事件，不是 header 字段：executor 可以在 agent 离线时继续跑，
 * 也可以在 paused/stopped 后重新 link。`unlinked` 保留最后的 sessionId 供 UI 说明
 * 「原来连的是谁」，`broken` 由读侧判定（agent 侧会话不在了），投影本身不猜。
 *
 * @module dsh-invest-executor-session-projection/link
 */

import type { ExecutorEvent } from 'dsh-invest-executor-session-format';

export type LinkStatus = 'none' | 'linked' | 'unlinked' | 'repaired' | 'broken';

export interface LinkProjectionState {
  readonly status: LinkStatus;
  readonly sessionId?: string;
  readonly linkId?: string;
  readonly asOfSeq: number;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function projectLink(events: readonly ExecutorEvent[]): LinkProjectionState {
  let state: LinkProjectionState = { status: 'none', asOfSeq: 0 };
  for (const event of events) {
    if (event.type !== 'link/agent' && event.type !== 'link/unlinked' && event.type !== 'link/repaired') continue;
    const data = record(event.data);
    const sessionId = typeof data?.['sessionId'] === 'string' && data['sessionId'] !== '' ? data['sessionId'] : undefined;
    const linkId = typeof data?.['linkId'] === 'string' && data['linkId'] !== '' ? data['linkId'] : undefined;
    const nextSessionId = sessionId ?? state.sessionId;
    const nextLinkId = linkId ?? state.linkId;
    state = {
      status: event.type === 'link/unlinked' ? 'unlinked' : event.type === 'link/repaired' ? 'repaired' : 'linked',
      ...(nextSessionId === undefined ? {} : { sessionId: nextSessionId }),
      ...(nextLinkId === undefined ? {} : { linkId: nextLinkId }),
      asOfSeq: event.seq,
    };
  }
  return state;
}
