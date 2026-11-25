/**
 * agent session 的 link 投影。
 *
 * link 是日志里的一等事件，不是 header 字段：executor 可以在 agent 离线时继续跑；
 * 一条会话同时连多个 agent session，N 个平等，没有 binding/role。`links` 是每个
 * agent session 的最新状态，`status/sessionId/linkId` 保留「最后一条 link 事件」的旧口径，
 * 供只认单会话的读侧继续用。`unlinked` 保留最后的 sessionId 供 UI 说明「原来连的是谁」，
 * `broken` 由读侧判定（agent 侧会话不在了），投影本身不猜。
 *
 * @module dsh-invest-executor-session-projection/link
 */

import type { ExecutorEvent } from 'dsh-invest-executor-session-format';

export type LinkStatus = 'none' | 'linked' | 'unlinked' | 'repaired' | 'broken';

export interface LinkedAgent {
  readonly sessionId: string;
  readonly status: 'linked' | 'unlinked' | 'repaired';
  readonly linkId?: string;
  readonly asOfSeq: number;
}

export interface LinkProjectionState {
  readonly status: LinkStatus;
  readonly sessionId?: string;
  readonly linkId?: string;
  readonly asOfSeq: number;
  readonly links: readonly LinkedAgent[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

type LinkEventType = 'link/agent' | 'link/unlinked' | 'link/repaired';

/** 同一 sessionId 在 `links` 里只占一行：后到的 link 事件更新它，不追加副本。 */
function applyLinks(
  links: readonly LinkedAgent[],
  type: LinkEventType,
  sessionId: string | undefined,
  linkId: string | undefined,
  seq: number,
): readonly LinkedAgent[] {
  if (type === 'link/unlinked' && sessionId === undefined) {
    return links.map((link): LinkedAgent => ({ ...link, status: 'unlinked', asOfSeq: seq }));
  }
  if (sessionId === undefined) return links;
  const status = type === 'link/unlinked' ? 'unlinked' : type === 'link/repaired' ? 'repaired' : 'linked';
  const entry: LinkedAgent = { sessionId, status, ...(linkId === undefined ? {} : { linkId }), asOfSeq: seq };
  if (!links.some((link) => link.sessionId === sessionId)) return [...links, entry];
  return links.map((link): LinkedAgent => (link.sessionId === sessionId ? entry : link));
}

export function projectLink(events: readonly ExecutorEvent[]): LinkProjectionState {
  let state: LinkProjectionState = { status: 'none', asOfSeq: 0, links: [] };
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
      links: applyLinks(state.links, event.type, sessionId, linkId, event.seq),
    };
  }
  return state;
}
