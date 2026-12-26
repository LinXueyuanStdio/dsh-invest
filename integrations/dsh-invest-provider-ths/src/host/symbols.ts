export function stockCode(raw: string): string | undefined {
  const match = /^(\d{6})(?:\.(SH|SZ|BJ))?$/u.exec(raw.trim().toUpperCase());
  if (!match) return undefined;
  const code = match[1]!;
  const exchange = /^(?:4|8|92)/u.test(code) ? 'BJ' : /^6/u.test(code) ? 'SH' : /^[03]/u.test(code) ? 'SZ' : undefined;
  if (!exchange || (match[2] && exchange !== match[2])) return undefined;
  return code + '.' + exchange;
}

export function indexCode(raw: string): string | undefined {
  const value = raw.trim().toUpperCase();
  if (/^\d{6}\.(?:TI|SH|SZ|BJ)$/u.test(value)) return value;
  // The existing index detail scene supplies a bare SH/SZ index ticker.
  if (/^0\d{5}$/u.test(value)) return value + '.SH';
  if (/^399\d{3}$/u.test(value)) return value + '.SZ';
  return undefined;
}
