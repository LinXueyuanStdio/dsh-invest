import { ShfeError } from './parse.ts';

// 官方合并周报的三个库存列依次为上周、本周、增减。铜铝锌的小计列与期货列交错。
// 银只披露期货仓单，金只披露已注册标准仓单。两者均不能当作全社会库存。
const products = { 铜: 'cu', 铝: 'al', 锌: 'zn', 黄金: 'au', 白银: 'ag' } as const;

export function weeklyStock(html: string, date: string) {
  const tables = html.match(/<table\b[^>]*>[\s\S]*?<\/table>/gi) ?? [];
  const caption = tables[0]?.replace(/<[^>]+>/g, ' ').trim();
  if (!caption?.startsWith(date + ' ')) throw new ShfeError('upstream-error', '上期所库存周报日期不符');
  const rows = [];
  for (const table of tables.slice(1)) {
    const text = table.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const match = / (铜|铝|锌|黄金|白银) 单位：[： ]*(吨|千克) /.exec(text);
    if (!match) continue;
    const product = products[match[1] as keyof typeof products];
    const warrants = product === 'au' || product === 'ag';
    if (match[2] !== (warrants ? '千克' : '吨')) continue;
    if (product === 'ag' ? !text.includes('上周期货 本周期货 增减') : !text.includes('上周库存 本周库存 库存增减')) continue;
    const tail = text.split(product === 'au' ? '单位：千克 ' : ' 总计 ').at(-1)!;
    if (!/^-?\d+( -?\d+)*$/.test(tail)) continue;
    const values = tail.split(' ').map(Number);
    if (values.length !== (product === 'au' ? 3 : product === 'ag' ? 6 : 9)) continue;
    const stride = warrants ? 1 : 2;
    const previous = values[0]!, current = values[stride]!, change = values[2 * stride]!;
    if (previous < 0 || current < 0 || current - previous !== change) continue;
    rows.push({ product, previous, current, change, unit: warrants ? 'kg' : 't', warrants });
  }
  if (!rows.length) throw new ShfeError('upstream-error', '上期所库存周报缺少有效汇总');
  return { date, rows };
}
