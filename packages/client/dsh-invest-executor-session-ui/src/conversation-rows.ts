import { dateLocale, type Translate } from './i18n.ts';
import type { ActivityEventView, ExecutorSessionView, ExecutorTurnView } from 'dsh-invest-executor-api';
import type { ExecutorChatNode, ExecutorConversationSnapshot } from './conversation-core/index.ts';
import { buildChatRows, type ChatRow } from './chat-row-model.ts';

export interface ChatRowOfNodeOptions {
  readonly node: ExecutorChatNode;
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  readonly selectedAccountIds: readonly string[];
  readonly turns: readonly ExecutorTurnView[];
}

/**
 * One Node → one ChatRow. This is the only place a Node's lifecycle events become
 * a row, so the fold model and the NodeKind renderers always agree on what a Node
 * says.
 *
 * A Node merges its whole lifecycle (`step/start`+`step/end`, `reconcile/started`
 * … `reconcile/failed`, every `account/snapshot`), so the row must come from the
 * **last** event that still yields a row. Taking the first one showed a finished
 * step as running and a failed reconcile as "in progress".
 */
export function chatRowOfNode(options: ChatRowOfNodeOptions): ChatRow | undefined {
  const { node, view, t, selectedAccountIds, turns } = options;
  if (node.projection?.kind === 'session') {
    return unkeyedRows(view, t, selectedAccountIds).find((row) => row.id === 'session-status');
  }
  if (node.projection?.kind === 'approval') {
    const actionId = node.projection.approval.actionId;
    return unkeyedRows(view, t, selectedAccountIds).find((row) => row.kind === 'approval' && row.actionId === actionId);
  }
  // 账户投影是账本卡，不是对话行；它们只喂 KPI/持仓页。
  if (node.projection?.kind === 'account') return undefined;
  if (node.events.length === 0) return undefined;

  const built = buildChatRows(view, t, selectedAccountIds, node.events);
  const candidate = node.kind === 'turn-process'
    ? built.find((row) => row.kind === 'turn')
    : node.kind === 'clock-tick'
      ? built.find((row) => row.kind === 'system')
      : lastOf(built.filter((row) => row.kind !== 'approval' && row.kind !== 'turn' && row.id !== 'session-status'));
  if (candidate === undefined) return undefined;

  let row: ChatRow = { ...candidate, ...(node.turn === undefined ? {} : { turnKey: String(node.turn) }) };
  if (node.kind === 'clock-tick') {
    const turn = turns.find((entry) => entry.anchorSeq === node.anchorSeq);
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
  return row;
}

function lastOf(rows: readonly ChatRow[]): ChatRow | undefined {
  return rows.length === 0 ? undefined : rows[rows.length - 1];
}

/** Rows owned by the session projection rather than by one activity Node. */
function unkeyedRows(
  view: ExecutorSessionView,
  t: Translate,
  selectedAccountIds: readonly string[],
): readonly ChatRow[] {
  return buildChatRows(view, t, selectedAccountIds, [])
    .filter((row) => row.kind === 'approval' || row.id === 'session-status');
}

export function buildConversationRowSet(options: {
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  readonly selectedAccountIds: readonly string[];
  readonly activity: readonly ActivityEventView[];
  readonly conversation: ExecutorConversationSnapshot;
}): { readonly rows: readonly ChatRow[]; readonly nodeRows: Map<string, ChatRow>; readonly rowNodeKey: Map<string, string> } {
  const { view, t, selectedAccountIds, conversation } = options;
  const nodeRows = new Map<string, ChatRow>();
  const rowNodeKey = new Map<string, string>();
  const rows: ChatRow[] = [];
  for (const node of conversation.nodes.values()) {
    const row = chatRowOfNode({ node, view, t, selectedAccountIds, turns: conversation.turns });
    if (row === undefined) continue;
    nodeRows.set(node.key, row);
    rowNodeKey.set(row.id, node.key);
    rows.push(row);
  }
  // 没有 Node owner 的行只有 session 状态与审批；有 Node 的同一份事实不再重复画。
  const covered = new Set(nodeRows.keys());
  const hasSession = [...covered].some((key) => key.startsWith('session:'));
  for (const row of unkeyedRows(view, t, selectedAccountIds)) {
    if (row.id === 'session-status' && hasSession) continue;
    if (row.actionId !== undefined && covered.has(`approval:${row.actionId}`)) continue;
    rows.push(row);
  }
  rows.sort((left, right) => left.time - right.time || left.id.localeCompare(right.id));
  return { rows, nodeRows, rowNodeKey };
}
