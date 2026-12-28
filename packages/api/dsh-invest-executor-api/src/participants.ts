import type { StrategyLink, StrategyRef } from './account-reads.ts';
import { ExecutorApiError } from './view.ts';

export function strategyRef(value: unknown): StrategyRef {
  const participant = value as Partial<StrategyRef> | null;
  if (!participant || participant.kind !== 'strategy' || typeof participant.strategySessionId !== 'string'
    || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(participant.strategySessionId)) {
    throw new ExecutorApiError('bad-body', 'invalid strategy identity');
  }
  return { kind: 'strategy', strategySessionId: participant.strategySessionId };
}

export function strategyLink(value: unknown): StrategyLink {
  const participant = strategyRef(value);
  const { strategyId, version, expectedMode } = value as StrategyLink;
  if (![strategyId, version].every(v => typeof v === 'string' && /^[a-zA-Z0-9_.@+:/-]{1,160}$/.test(v))
    || !['paper', 'live', 'testnet'].includes(expectedMode)) {
    throw new ExecutorApiError('bad-body', 'invalid strategy declaration');
  }
  return { ...participant, strategyId, version, expectedMode };
}

export function foldParticipant(links: Map<string, StrategyLink | null>, event: { type: string; data?: unknown }) {
  if (event.type !== 'plugin:strategy-link') return;
  const participant = strategyRef(event.data);
  const closed = (event.data as { closed?: boolean }).closed === true;
  links.set(participant.strategySessionId, closed ? null : strategyLink(event.data));
}
