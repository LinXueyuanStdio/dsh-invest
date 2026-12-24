/** 会话面板交易区的选中态：分区正文是数据主，标题下拉读它的投影。 */

export interface TradingSessionChoice {
  readonly id: string;
  readonly label: string;
  readonly live?: boolean;
}

export interface TradingSessionProjection {
  readonly choices: readonly TradingSessionChoice[];
  readonly selectedId?: string;
}

const projections = new Map<string, TradingSessionProjection>();
const projectionListeners = new Set<() => void>();
const selections = new Map<string, string>();
const selectionListeners = new Set<() => void>();

/** 长会话列表里来回切过很多 agent 会话：只留最近用过的，避免按会话无限增长。 */
const MAX_SESSIONS = 256;

function remember<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > MAX_SESSIONS) {
    const oldest = map.keys().next().value as K | undefined;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function sameChoices(left: readonly TradingSessionChoice[], right: readonly TradingSessionChoice[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index]?.id !== right[index]?.id || left[index]?.label !== right[index]?.label) return false;
  }
  return true;
}

function notify(listeners: Set<() => void>): void {
  for (const listener of listeners) listener();
}

export function projectTradingSession(sessionId: string, projection: TradingSessionProjection): void {
  const current = projections.get(sessionId);
  if (current !== undefined
    && current.selectedId === projection.selectedId
    && sameChoices(current.choices, projection.choices)) return;
  remember(projections, sessionId, projection);
  notify(projectionListeners);
}

export function clearTradingProjection(sessionId: string): void {
  if (!projections.delete(sessionId)) return;
  notify(projectionListeners);
}

export function tradingProjectionOf(sessionId: string | undefined): TradingSessionProjection | undefined {
  return sessionId === undefined ? undefined : projections.get(sessionId);
}

export function subscribeTradingProjection(listener: () => void): () => void {
  projectionListeners.add(listener);
  return () => { projectionListeners.delete(listener); };
}

export function selectTradingSession(sessionId: string, choiceId: string): void {
  if (selections.get(sessionId) === choiceId) return;
  remember(selections, sessionId, choiceId);
  notify(selectionListeners);
}

export function tradingSelectionOf(sessionId: string | undefined): string | undefined {
  return sessionId === undefined ? undefined : selections.get(sessionId);
}

export function subscribeTradingSelection(listener: () => void): () => void {
  selectionListeners.add(listener);
  return () => { selectionListeners.delete(listener); };
}
