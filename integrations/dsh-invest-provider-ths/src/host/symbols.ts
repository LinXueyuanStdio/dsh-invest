export function stockCode(raw: string): string | undefined {
  const match = /^(\d{6})(?:\.(SH|SZ|BJ))?$/u.exec(raw.trim().toUpperCase());
  if (!match) return undefined;
  const code = match[1]!;
  const exchange = /^(?:4|8|92)/u.test(code) ? 'BJ' : /^6/u.test(code) ? 'SH' : /^[03]/u.test(code) ? 'SZ' : undefined;
  if (!exchange || (match[2] && exchange !== match[2])) return undefined;
  return code + '.' + exchange;
}
