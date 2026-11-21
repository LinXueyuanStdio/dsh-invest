import type { ExecutorEvent } from './envelope.ts';
import {
  assertActionCall,
  assertActionResult,
  assertFillEvent,
  assertLinkAgent,
  assertOrderEvent,
  assertReconcileResolved,
} from './payloads.ts';
import {
  assertClockCoalesced,
  assertClockStarted,
  assertClockStopped,
  assertClockTick,
} from './payloads-clock.ts';
import {
  assertAccountSnapshot,
  assertErrorEvent,
  assertMarketBar,
  assertPositionSnapshot,
  assertRiskAssess,
  assertTitleEvent,
  assertVenueCall,
} from './payloads-market.ts';

/** 只对 schema 有专属形状的事件做 payload 校验；其余交给 envelope。 */
export function assertExecutorEventData(event: ExecutorEvent): void {
  const type = event.type;
  if (type === 'action/call') return assertActionCall(event.data);
  if (type === 'action/result') return assertActionResult(event.data);
  if (type.startsWith('order/')) return assertOrderEvent(event.data);
  if (type === 'link/agent') return assertLinkAgent(event.data);
  if (type === 'fill/fill') return assertFillEvent(event.data);
  if (type === 'reconcile/resolved') return assertReconcileResolved(event.data);
  if (type === 'clock/started') return assertClockStarted(event.data);
  if (type === 'clock/tick') return assertClockTick(event.data);
  if (type === 'clock/coalesced') return assertClockCoalesced(event.data);
  if (type === 'clock/stopped') return assertClockStopped(event.data);
  if (type === 'market/bar') return assertMarketBar(event.data);
  if (type === 'venue/call') return assertVenueCall(event.data);
  if (type === 'risk/assess') return assertRiskAssess(event.data);
  if (type === 'error/error') return assertErrorEvent(event.data);
  if (type === 'title/title') return assertTitleEvent(event.data);
  if (type === 'position/snapshot') return assertPositionSnapshot(event.data);
  if (type === 'account/snapshot') return assertAccountSnapshot(event.data);
}
