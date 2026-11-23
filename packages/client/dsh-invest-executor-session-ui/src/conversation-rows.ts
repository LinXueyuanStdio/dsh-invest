import { dateLocale, type Translate } from './i18n.ts';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ActivityEventView } from 'dsh-invest-executor-api';
import type { ExecutorConversationSnapshot } from './conversation-core/index.ts';
import { buildChatRows, type ChatRow } from './chat-row-model.ts';

/** Build one node-keyed row set for the conversation path. */
export function buildConversationRowSet(options: {
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  readonly selectedAccountIds: readonly string[];
  readonly activity: readonly ActivityEventView[];
  readonly conversation: ExecutorConversationSnapshot;
}): { readonly rows: readonly ChatRow[]; readonly nodeRows: Map<string, ChatRow>; readonly rowNodeKey: Map<string, string> } {
  const { view, t, selectedAccountIds, activity, conversation } = options;
  const legacyRows = buildChatRows(view, t, selectedAccountIds, activity);
  const nodeRows = new Map<string, ChatRow>();
  const rowNodeKey = new Map<string, string>();
  const conversationRows: ChatRow[] = [];
  if (conversation !== undefined) {
    const extras = buildChatRows(view, t, selectedAccountIds, []);
    const sessionExtra = extras.find((row) => row.id === 'session-status');
    const approvalExtras = new Map(extras.filter((row) => row.kind === 'approval').map((row) => [row.actionId ?? '', row]));
    const usedExtras = new Set<string>();
    for (const node of conversation.nodes.values()) {
      if (node.source === 'projection') {
        if (node.projection?.kind === 'session' && sessionExtra !== undefined) {
          usedExtras.add(sessionExtra.id);
          conversationRows.push(sessionExtra);
          continue;
        }
        if (node.projection?.kind === 'approval') {
          const row = approvalExtras.get(node.projection.approval.actionId);
          if (row !== undefined) {
            usedExtras.add(row.id);
            conversationRows.push(row);
          }
          continue;
        }
        if (node.projection?.kind === 'account') continue;
        // Baseline open actions/orders carry a synthetic event and render
        // through the normal row path.
      }
      const built = buildChatRows(view, t, selectedAccountIds, node.events);
      const candidate = node.kind === 'turn-process'
        ? built.find((row) => row.kind === 'turn')
        : built.find((row) => row.kind !== 'approval' && row.id !== 'session-status');
      if (candidate === undefined) continue;
      if (node.kind === 'clock-tick') {
        const turn = conversation.turns.find((entry) => entry.anchorSeq === node.anchorSeq);
        if (turn !== undefined) {
          const row: ChatRow = {
            ...candidate,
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
          nodeRows.set(node.key, row);
          conversationRows.push(row);
          continue;
        }
      }
      const row: ChatRow = { ...candidate, ...(node.turn === undefined ? {} : { turnKey: String(node.turn) }) };
      nodeRows.set(node.key, row);
      conversationRows.push(row);
    }
    for (const [nodeKey, row] of nodeRows) rowNodeKey.set(row.id, nodeKey);
    conversationRows.push(...extras.filter((row) => !usedExtras.has(row.id) && (row.kind === 'approval' || row.id === 'session-status')));
    conversationRows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  }
  const rows = conversation !== undefined && conversationRows.length > 0 ? conversationRows : legacyRows;
  return { rows, nodeRows, rowNodeKey };

}
