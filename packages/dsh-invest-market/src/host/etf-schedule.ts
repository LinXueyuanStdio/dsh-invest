/** 腾讯份额和前一日净值需要当日行情校时，故在开盘后更新前一交易日。 */
function boundary(now: number, holidays: readonly string[], direction: 1 | -1) {
  const hour = 3600000;
  const day = 24 * hour;
  let at = Math.floor((now + 8 * hour) / day) * day + 2 * hour;
  if (direction === 1 ? at <= now : at > now) at += direction * day;
  for (;;) {
    const date = new Date(at);
    const weekday = date.getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !holidays.includes(date.toISOString().slice(0, 10))) return at;
    at += day * direction;
  }
}

export const nextDisclosure = (now: number, holidays: readonly string[]) => boundary(now, holidays, 1);
export const disclosureAt = (now: number, holidays: readonly string[]) => boundary(now, holidays, -1);
