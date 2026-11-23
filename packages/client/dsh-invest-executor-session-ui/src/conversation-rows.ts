import { dateLocale, type Translate } from './i18n.ts';
import type { ActivityEventView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorConversationSnapshot } from './conversation-core/index.ts';
import { buildChatRows, type ChatRow } from './chat-row-model.ts';

/**
 * Build one row set for the whole conversation window instead of asking
 * buildChatRows once per Node. Node keys are recovered from event seqs and the
 * projection-only identities (approval/session), so the renderer stays keyed.
 */
export function buildConversationRowSet(options: {
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  readonly selectedAccountIds: readonly string[];
  readonly activity: readonly ActivityEventView[];
  readonly conversation: ExecutorConversationSnapshot;
}): { readonly rows: readonly ChatRow[]; readonly nodeRows: Map<string, ChatRow>; readonly rowNodeKey: Map<string, string> } {
  const { view, t, selectedAccountIds, activity, conversation } = options;
  const bySeq = new Map<number, ActivityEventView>();
  for (const entry of activity) bySeq.set(entry.seq, entry);
  const nodes = [...conversation.nodes.values()];
  for (const node of nodes) {
    for (const entry of node.events) bySeq.set(entry.seq, entry);
  }
  const allRows = buildChatRows(view, t, selectedAccountIds, [...bySeq.values()].sort((a, b) => a.seq - b.seq));
  const nodeKeyBySeq = new Map<number, string>();
  const nodeKeyByTurn = new Map<number, string>();
  for (const node of nodes) {
    for (const entry of node.events) nodeKeyBySeq.set(entry.seq, node.key);
    if (node.kind === 'turn-process' && node.turn !== undefined) nodeKeyByTurn.set(node.turn, node.key);
  }
  const sessionKey = nodes.find((node) => node.projection?.kind === 'session')?.key;
  const nodeRows = new Map<string, ChatRow>();
  const rowNodeKey = new Map<string, string>();
  const rows: ChatRow[] = [];
  for (const row of allRows) {
    let nodeKey = row.seq === undefined ? undefined : nodeKeyBySeq.get(row.seq);
    if (nodeKey === undefined && row.kind === 'approval' && row.actionId !== undefined) {
      nodeKey = `approval:${row.actionId}`;
    }
    if (nodeKey === undefined && row.id === 'session-status') nodeKey = sessionKey;
    if (nodeKey === undefined && row.turnKey !== undefined) {
      const turn = Number(row.turnKey);
      nodeKey = Number.isSafeInteger(turn) ? nodeKeyByTurn.get(turn) : undefined;
    }
    if (nodeKey === undefined) {
      rows.push(row);
      continue;
    }
    const node = conversation.nodes.get(nodeKey);
    if (node?.kind === 'clock-tick') {
      const turn = conversation.turns.find((entry) => entry.anchorSeq === node.anchorSeq);
      if (turn !== undefined) {
        const header: ChatRow = {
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
        nodeRows.set(nodeKey, header);
        rowNodeKey.set(header.id, nodeKey);
        rows.push(header);
        continue;
      }
    }
    const keyed: ChatRow = { ...row, ...(node?.turn === undefined ? {} : { turnKey: String(node.turn) }) };
    nodeRows.set(nodeKey, keyed);
    rowNodeKey.set(keyed.id, nodeKey);
    rows.push(keyed);
  }
  rows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  return { rows, nodeRows, rowNodeKey };
}
