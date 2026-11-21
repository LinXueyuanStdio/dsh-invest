import { SessionFormatError } from './errors.ts';
import { assertLosslessJson } from './json.ts';

const CONTROL = /[\u0000-\u001f\u007f]/;

function invalid(label: string, detail: string): never {
  throw new SessionFormatError('invalid-event', `${label} ${detail}`);
}

function plain(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid(label, 'must be a plain object');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) invalid(label, 'must be a plain object');
  return value as Record<string, unknown>;
}

function only(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const extra = Object.keys(value).find((key) => !keys.includes(key));
  if (extra !== undefined) invalid(label, `has unknown key ${extra}`);
}

function text(value: unknown, label: string, max = 200): string {
  if (typeof value !== 'string' || value === '' || value.length > max || CONTROL.test(value)) {
    invalid(label, `must be a non-empty string of at most ${String(max)} characters`);
  }
  return value;
}

function mode(value: unknown, label: string): 'paper' | 'live' {
  if (value !== 'paper' && value !== 'live') invalid(label, 'mode must be paper or live');
  return value;
}

/** market/bar 必须是已收盘、价格为有限正数的 bar。 */
export function assertMarketBar(value: unknown): void {
  const data = plain(value, 'market');
  only(data, ['venue', 'instrument', 'timeframe', 'closeTime', 'price', 'source'], 'market');
  text(data['venue'], 'market.venue');
  text(data['instrument'], 'market.instrument');
  text(data['timeframe'], 'market.timeframe');
  if (typeof data['closeTime'] !== 'number' || !Number.isSafeInteger(data['closeTime']) || data['closeTime'] < 0) {
    invalid('market', 'closeTime must be a non-negative safe integer');
  }
  if (typeof data['price'] !== 'number' || !Number.isFinite(data['price']) || data['price'] <= 0) {
    invalid('market', 'price must be a finite positive number');
  }
  if (data['source'] !== undefined) text(data['source'], 'market.source');
}

/** venue/call 的请求身份；actionId 可选，用于归因。 */
export function assertVenueCall(value: unknown): void {
  const data = plain(value, 'venue');
  only(data, ['requestId', 'actionId', 'executorId', 'accountId', 'mode'], 'venue');
  text(data['requestId'], 'venue.requestId');
  text(data['executorId'], 'venue.executorId');
  text(data['accountId'], 'venue.accountId');
  mode(data['mode'], 'venue');
  if (data['actionId'] !== undefined) text(data['actionId'], 'venue.actionId');
}

/** risk/assess 使用 plan 05 的 approval-fold 形状。 */
export function assertRiskAssess(value: unknown): void {
  const data = plain(value, 'risk');
  only(data, ['actionId', 'verdict', 'reason', 'policy', 'deadline'], 'risk');
  text(data['actionId'], 'risk.actionId');
  text(data['policy'], 'risk.policy');
  if (data['verdict'] !== 'allow' && data['verdict'] !== 'deny' && data['verdict'] !== 'ask') {
    invalid('risk', 'verdict must be allow, deny, or ask');
  }
  if (data['reason'] !== undefined) text(data['reason'], 'risk.reason');
  if (data['deadline'] !== undefined
    && (typeof data['deadline'] !== 'number' || !Number.isFinite(data['deadline']) || data['deadline'] < 0)) {
    invalid('risk', 'deadline must be a finite non-negative epoch ms');
  }
}

/** error/error 的封闭载荷。 */
export function assertErrorEvent(value: unknown): void {
  const data = plain(value, 'error');
  only(data, ['code', 'retryable', 'unknown', 'venue'], 'error');
  text(data['code'], 'error.code');
  if (typeof data['retryable'] !== 'boolean') invalid('error', 'retryable must be boolean');
  if (typeof data['unknown'] !== 'boolean') invalid('error', 'unknown must be boolean');
  if (data['venue'] !== undefined) text(data['venue'], 'error.venue');
}

/** title/title 由两个明确来源产生。 */
export function assertTitleEvent(value: unknown): void {
  const data = plain(value, 'title');
  only(data, ['text', 'source'], 'title');
  text(data['text'], 'title.text');
  if (data['source'] !== 'auto' && data['source'] !== 'manual') invalid('title', 'source must be auto or manual');
}

/** session/* 的共享形状；空对象合法，writer 可以只写 type。 */
export function assertSessionEvent(value: unknown): void {
  const data = plain(value, 'session');
  only(data, ['status', 'reason', 'policy'], 'session');
  if (data['status'] !== undefined) {
    const statuses = ['created', 'running', 'paused', 'stopped', 'interrupted', 'failed'];
    if (typeof data['status'] !== 'string' || !statuses.includes(data['status'])) invalid('session', 'status is invalid');
  }
  if (data['reason'] !== undefined) text(data['reason'], 'session.reason');
  if (data['policy'] !== undefined) assertLosslessJson(data['policy'], 'invalid-event', '$.session.policy');
}

/** link/* 的 agent session/link identity。 */
export function assertLinkEvent(value: unknown): void {
  const data = plain(value, 'link');
  only(data, ['sessionId', 'linkId', 'agentLogSeq'], 'link');
  text(data['sessionId'], 'link.sessionId');
  text(data['linkId'], 'link.linkId');
  if (data['agentLogSeq'] !== undefined
    && (typeof data['agentLogSeq'] !== 'number' || !Number.isSafeInteger(data['agentLogSeq']) || data['agentLogSeq'] < 0)) {
    invalid('link', 'agentLogSeq must be a non-negative safe integer');
  }
}

/** turn/start 只引用 clock tick；cause/bars 一律拒绝。 */
export function assertTurnEvent(value: unknown): void {
  const data = plain(value, 'turn');
  only(data, ['turn', 'trigger', 'reason'], 'turn');
  if (data['turn'] !== undefined
    && (typeof data['turn'] !== 'number' || !Number.isSafeInteger(data['turn']) || data['turn'] < 1)) {
    invalid('turn', 'turn must be a positive safe integer');
  }
  if (data['reason'] !== undefined) text(data['reason'], 'turn.reason');
  if (data['trigger'] !== undefined) {
    const trigger = plain(data['trigger'], 'turn.trigger');
    only(trigger, ['kind', 'tickSeq'], 'turn.trigger');
    if (trigger['kind'] !== 'clock') invalid('turn', 'trigger.kind must be clock');
    if (typeof trigger['tickSeq'] !== 'number' || !Number.isSafeInteger(trigger['tickSeq']) || trigger['tickSeq'] < 1) {
      invalid('turn', 'trigger.tickSeq must be a positive safe integer');
    }
  }
}

/** step/start|end 的可选字段。 */
export function assertStepEvent(value: unknown): void {
  const data = plain(value, 'step');
  only(data, ['turn', 'step', 'marketCall', 'venueCall', 'status', 'result'], 'step');
  if (data['marketCall'] !== undefined && typeof data['marketCall'] !== 'boolean') invalid('step', 'marketCall must be boolean');
  if (data['venueCall'] !== undefined && typeof data['venueCall'] !== 'boolean') invalid('step', 'venueCall must be boolean');
  if (data['status'] !== undefined) {
    if (data['status'] !== 'ok' && data['status'] !== 'denied' && data['status'] !== 'error' && data['status'] !== 'pending') {
      invalid('step', 'status is invalid');
    }
  }
  if (data['result'] !== undefined) assertLosslessJson(data['result'], 'invalid-event', '$.step.result');
}

/** position/snapshot 的 identity 与数值。 */
export function assertPositionSnapshot(value: unknown): void {
  const data = plain(value, 'position');
  only(data, ['executorId', 'accountId', 'instrument', 'mode', 'qty', 'avg'], 'position');
  text(data['executorId'], 'position.executorId');
  text(data['accountId'], 'position.accountId');
  text(data['instrument'], 'position.instrument');
  mode(data['mode'], 'position');
  if (typeof data['qty'] !== 'number' || !Number.isFinite(data['qty'])) invalid('position', 'qty must be finite');
  if (typeof data['avg'] !== 'number' || !Number.isFinite(data['avg'])) invalid('position', 'avg must be finite');
}

/** account/snapshot 的 identity、balances、margin、equity。 */
export function assertAccountSnapshot(value: unknown): void {
  const data = plain(value, 'account');
  only(data, ['executorId', 'accountId', 'mode', 'venue', 'currency', 'balances', 'cash', 'margin', 'equity'], 'account');
  text(data['executorId'], 'account.executorId');
  text(data['accountId'], 'account.accountId');
  text(data['venue'], 'account.venue');
  text(data['currency'], 'account.currency');
  mode(data['mode'], 'account');
  if (data['balances'] === null || typeof data['balances'] !== 'object' || Array.isArray(data['balances'])) {
    invalid('account', 'balances must be an object');
  }
  if (data['margin'] !== undefined) plain(data['margin'], 'account.margin');
  if (typeof data['equity'] !== 'number' || !Number.isFinite(data['equity'])) {
    invalid('account', 'equity must be finite');
  }
  if (data['cash'] !== undefined && (typeof data['cash'] !== 'number' || !Number.isFinite(data['cash']))) {
    invalid('account', 'cash must be finite');
  }
}
