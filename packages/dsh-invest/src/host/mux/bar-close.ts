/** 读 K 线帧的 bar time；不是 K 线帧就返回 undefined。 */
export function barTimeOf(payload: unknown): number | undefined {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return undefined;
  const time = (payload as { time?: unknown }).time;
  return typeof time === 'number' && Number.isFinite(time) ? time : undefined;
}

/** One slot per downstream subscription. Never filter the shared upstream. */
export interface BarCloseState<Frame> {
  lastTime?: number;
  pending?: { time: number; frame: Frame };
}

/** Emit an explicit close once, or the last snapshot when a polling source advances. */
export function takeClosedBar<Frame>(
  slot: BarCloseState<Frame>, time: number, frame: Frame, closed: boolean,
): Frame | 'coalesced' | undefined {
  if ((slot.lastTime !== undefined && time <= slot.lastTime) ||
      (slot.pending !== undefined && time < slot.pending.time)) return 'coalesced';
  if (closed) {
    slot.lastTime = time;
    slot.pending = undefined;
    return frame;
  }
  const previous = slot.pending;
  slot.pending = { time, frame };
  if (!previous) return undefined;
  if (previous.time === time) return 'coalesced';
  slot.lastTime = previous.time;
  return previous.frame;
}
