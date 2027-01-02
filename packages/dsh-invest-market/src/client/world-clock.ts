import type { Hours } from '../shared/global-scenes.ts';

const minute = 60_000;
const day = 1440 * minute;
const formatters = new Map<string, Intl.DateTimeFormat>();

// 把本地日历投影到 UTC 数轴做加减。跨夏令时的下一开盘要用目标日的偏移重新换算。
export function local(now: number, timezone: string) {
  let formatter = formatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    formatters.set(timezone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(now).map(p => [p.type, p.value]));
  return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!);
}

export function marketClock(now: number, timezone: string, hours?: Hours) {
  const wall = local(now, timezone);
  const time = new Date(wall).toISOString().slice(11, 16);
  if (!hours) return { time };
  const start = Math.floor(wall / day) * day;
  for (let offset = 0; offset <= 30; offset++) {
    const date = new Date(start + offset * day);
    if ([0, 6].includes(date.getUTCDay()) || hours.holidays?.includes(date.toISOString().slice(0, 10))) continue;
    for (const [index, session] of hours.sessions.entries()) {
      if (!offset && time >= session.open && time < session.close) {
        const close = Number(session.close.slice(0, 2)) * 60 + Number(session.close.slice(3));
        return { time, open: true, minutes: close - (wall - start) / minute, breakNext: index + 1 < hours.sessions.length };
      }
      if (!offset && time >= session.open) continue;
      const target = date.getTime() + (Number(session.open.slice(0, 2)) * 60 + Number(session.open.slice(3))) * minute;
      const estimate = Math.floor(now / minute) * minute + target - wall;
      const minutes = Math.ceil((estimate + target - local(estimate, timezone) - now) / minute);
      return { time, open: false, minutes, paused: offset === 0 && index > 0 };
    }
  }
  return { time, open: false };
}
