import { screenDefinition } from '../shared/screener.ts';
import type { CatalogLike } from './dynamic.ts';

/** SQL 只由已注册的目录槽位、枚举和有限数构成。刷新时也复核来源，缺源不清空分组。 */
export function executeScreen(catalog: CatalogLike, raw: unknown) {
  const def = screenDefinition(raw);
  if (!def) throw new Error('筛选条件无效');
  const slot = catalog.slots().find((one) => one.id === def.slot);
  if (!slot || slot.rows < 1 || slot.stale) throw new Error('所选市场暂无可用目录快照');
  const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const where = [
    `venue = ${literal(slot.venue)}`,
    `market = ${literal(slot.market)}`,
    "(status IS NULL OR status <> 'delisted')",
    ...def.rules.map(({ field, operator, value }) => `${field} ${operator} ${value}`),
  ];
  if (def.sort !== 'ticker') where.push(`${def.sort} IS NOT NULL`);
  const sort = `${def.sort} ${def.order.toUpperCase()}${def.sort === 'ticker' ? '' : ', ticker ASC'}`;
  const sql = `SELECT * FROM screen_instrument WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT ${def.limit}`;
  return { ...catalog.screen(sql, def.limit), sql };
}
