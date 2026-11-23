import { dateLocale, type Translate } from './i18n.ts';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorConversationSnapshot } from './conversation-core/index.ts';
import { buildChatRows, type ChatRow } from './chat-row-model.ts';

/**
 * Materialize one ChatRow set from the NodeStore, not from a second scan of the
 * whole activity window. Each activity Node contributes the row built from its
 * own lifecycle events; projection Nodes contribute the session/approval rows.
 */
export function buildConversationRowSet(options: {
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  readonly selectedAccountIds: readonly string[];
  readonly activity: readonly import('dsh-invest-executor-api').ActivityEventView[];
  readonly conversation: ExecutorConversationSnapshot;
}): { readonly rows: readonly ChatRow[]; readonly nodeRows: Map<string, ChatRow>; readonly rowNodeKey: Map<string, string> } {
  const { view, t, selectedAccountIds, activity, conversation } = options;
  const projectionRows = buildChatRows(view, t, selectedAccountIds, [])
    .filter((row) => row.kind === 'approval' || row.id === 'session-status');
  const sessionRow = projectionRows.find((row) => row.id === 'session-status');
  const approvalRows = new Map(projectionRows.filter((row) => row.kind === 'approval' && row.actionId !== undefined)
    .map((row) => [row.actionId!, row]));

  const nodeRows = new Map<string, ChatRow>();
  const rowNodeKey = new Map<string, string>();
  const rows: ChatRow[] = [];
  const add = (key: string, row: ChatRow): void => {
    nodeRows.set(key, row);
    rowNodeKey.set(row.id, key);
    rows.push(row);
  };

  for (const node of conversation.nodes.values()) {
    if (node.projection?.kind === 'session') {
      if (sessionRow !== undefined) add(node.key, sessionRow);
      continue;
    }
    if (node.projection?.kind === 'approval') {
      const row = approvalRows.get(node.projection.approval.actionId);
      if (row !== undefined) add(node.key, row);
      continue;
    }
    if (node.projection?.kind === 'account') continue;
    if (node.events.length === 0) continue;

    const built = buildChatRows(view, t, selectedAccountIds, node.events);
    const candidate = node.kind === 'turn-process'
      ? built.find((row) => row.kind === 'turn')
      : node.kind === 'clock-tick'
        ? built.find((row) => row.kind === 'system')
        : built.find((row) => row.kind !== 'approval' && row.id !== 'session-status' && row.kind !== 'turn');
    if (candidate === undefined) continue;
    let row: ChatRow = { ...candidate, ...(node.turn === undefined ? {} : { turnKey: String(node.turn) }) };
    if (node.kind === 'clock-tick') {
      const turn = conversation.turns.find((entry) => entry.anchorSeq === node.anchorSeq);
      if (turn !== undefined) {
        row = {
          ...row,
          id: `turn-header:${turn.turn}`,
          kind: 'turn',
          title: t('executor.chat.turn.start', { turn: turn.turn }),
          turnKey: String(turn.turn),
          turnHeader: true,
          turnHeaderStatus: turn.status === 'open' ? t('executor.chat.turnNav.open')
            : turn.status === 'error' ? t('executor.chat.turnNav.failed') : t('executor.chat.turnNav.closed'),
          meta: [
            new Date(turn.time).toLocaleTimeString(dateLocale(t), { hour: '2-digit', minute: '2-digit', hour12: false }),
            turn.tickSeq === null ? '' : `#${String(turn.tickSeq)}`,
          ].filter((value) => value !== ''),
        };
      }
    }
    add(node.key, row);
  }

  const sessionKey = [...nodeRows.keys()].find((key) => key.startsWith('session:'));
  const unkeyed = projectUnkeyedRows(view, t, selectedAccountIds, activity);
  for (const row of unkeyed) {
    if (row.id === 'session-status' && sessionKey !== undefined) continue;
    const key = row.actionId === undefined ? undefined : `approval:${row.actionId}`;
    if (key !== undefined && nodeRows.has(key)) continue;
    rows.push(row);
  }
  rows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  return { rows, nodeRows, rowNodeKey };
}

/**
 * Rows that have no durable Node owner (currently session status/account
 * projections). Keeping this narrow is deliberate: anything event-backed must
 * go through its Node.
 */
function projectUnkeyedRows(
  view: ExecutorSessionView,
  t: Translate,
  selectedAccountIds: readonly string[],
  _activity: readonly import('dsh-invest-executor-api').ActivityEventView[],
): readonly ChatRow[] {
  return buildChatRows(view, t, selectedAccountIds, [])
    .filter((row) => row.kind === 'approval' || row.id === 'session-status');
}
