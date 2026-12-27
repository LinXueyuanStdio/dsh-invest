/**
 * SQLite 文本排序键。node:sqlite 没有注册 collation 的接口，Intl 也不导出 ICU sort key。
 * 用 SQLite 中的比较树持久化等价的字典序键。相等的词共用键，左子树 < 根 < 右子树。
 * 只在后台写索引时访问，读请求的 ORDER BY 完全走 SQLite。
 */
import type { DatabaseSync } from 'node:sqlite';

const collators = [
  new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }),
  new Intl.Collator(undefined, { numeric: true }),
  new Intl.Collator(),
];

export const COLLATION_ID = JSON.stringify([process.versions.icu, collators[0]!.resolvedOptions().locale]);

interface Pivot {
  value: string;
  key: string;
  left?: Pivot;
  right?: Pivot;
}

/** 节点只追加，事务回滚时丢弃本连接记住的节点。 */
export function createTermKey(db: DatabaseSync): (kind: number, text: string) => string {
  const read = db.prepare('SELECT value FROM symbol_term WHERE path = ?');
  const write = db.prepare('INSERT INTO symbol_term(path, value) VALUES (?, ?)');
  const roots: Pivot[] = [];
  let size = 0;
  function pivot(key: string, text: string): Pivot {
    const value = read.get(key)?.['value'] as string | undefined;
    if (value === undefined) write.run(key, text);
    return { value: value ?? text, key };
  }
  return (kind, text) => {
    const compare = collators[kind]!.compare;
    let node: Pivot = roots[kind] ??= pivot(kind + '1', text);
    for (;;) {
      const order = compare(text, node.value);
      if (order === 0) return node.key;
      const side = order < 0 ? 'left' : 'right';
      let child: Pivot | undefined = node[side];
      if (!child) {
        child = pivot(node.key.slice(0, -1) + (order < 0 ? '01' : '21'), text);
        // 浅层的公共前缀始终保留。只缓存文本比较用的节点，不保存标的行。
        if (child.key.length <= 13 || size < 65_536) {
          node[side] = child;
          size++;
        }
      }
      node = child;
    }
  };
}
