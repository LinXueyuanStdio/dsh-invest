/**
 * 交易所前缀的唯一解析表：只认 `/sources` 投影的 `id` / `aliases`。
 *
 * 两个入口共用这一份映射：TradingView 文件的前缀（`BINANCE:BTCUSDT`）与手动输入的
 * `venue:ticker`。客户端不再内置任何交易所缺省表 —— 缺省表会让「宿主没有这个源」与
 * 「宿主有这个源」在界面上表现成同一件事，而前者只会在表里留下一行永远空白的价格。
 *
 * 拿不到 `/sources` 时调用方必须给出可断言的空态/错误，不能靠猜。本模块只回答
 * 「给定的前缀能不能解析」，把「源还没回来」交给调用方判断。
 *
 * @module dsh-invest-watchlist/client/source-prefix
 */

/** `/sources` 里解析前缀需要的字段。 */
export interface SourceVenue {
  /** 宿主 venue / 源 id。 */
  readonly id: string;
  /** 旧 provider 段或交易所前缀；与 `id` 一起参与前缀匹配。 */
  readonly aliases?: readonly string[];
}

/**
 * 把 `/sources` 投影折成「大写前缀 → venue id」。
 *
 * 分两遍：先登记所有 `id`，再登记 `aliases`。同一条源里 id 是规范名；跨源时
 * 精确 id 也比别人的旧别名更有资格认领这个前缀。空串一律跳过。
 * @param venues - 当前源的 id/aliases。
 * @returns 前缀映射。
 */
export function venueMapOf(venues: readonly SourceVenue[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  const add = (prefix: string, id: string): void => {
    const key = prefix.trim().toUpperCase();
    if (key !== '' && !map.has(key)) map.set(key, id);
  };
  for (const venue of venues) {
    const id = venue.id.trim();
    if (id !== '') add(id, id);
  }
  for (const venue of venues) {
    const id = venue.id.trim();
    if (id === '') continue;
    for (const alias of venue.aliases ?? []) add(alias, id);
  }
  return map;
}

/**
 * 解析一个交易所前缀。
 * @param map - {@link venueMapOf} 的结果。
 * @param prefix - 文件/输入里的前缀（大小写不敏感）。
 * @returns 源 id；没有声明过这个前缀时 undefined。
 */
export function resolveVenuePrefix(map: ReadonlyMap<string, string>, prefix: string): string | undefined {
  return map.get(prefix.trim().toUpperCase());
}
