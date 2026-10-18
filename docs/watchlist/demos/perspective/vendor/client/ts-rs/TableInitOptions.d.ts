import type { ColumnType } from "./ColumnType.js";
import type { ListFlatten } from "./ListFlatten.js";
import type { TableReadFormat } from "./TableReadFormat.js";
/**
 * Options which impact the behavior of [`Client::table`], as well as
 * subsequent calls to [`Table::update`].
 */
export type TableInitOptions = {
    name?: string;
    format?: TableReadFormat;
    /**
     * This [`Table`] should use the column named by the `index` parameter as
     * the `index`, which causes [`Table::update`] and [`Client::table`] input
     * to either insert or update existing rows based on `index` column
     * value equality.
     */
    index?: string;
    /**
     * This [`Table`] should be limited to `limit` rows, after which the
     * _earliest_ rows will be overwritten (where _earliest_ is defined as
     * relative to insertion order).
     */
    limit?: number;
    /**
     * Back this [`Table`]'s canonical data with the on-disk storage backend
     * instead of memory. On native targets this is a memory-mapped file; on
     * WASM it is OPFS (Worker only). Defaults to in-memory.
     */
    page_to_disk?: boolean;
    /**
     * How Arrow `LIST` and JSON `Array` columns are ingested. `zip` (the
     * default) and `cartesian` expand a row into one row per list element,
     * and are incompatible with `index`, as the rows of an expansion
     * repeat their index. `stringify` encodes each list as a JSON array in
     * a single string column instead.
     */
    list_flatten?: ListFlatten;
    /**
     * The columns of a [`Table`] made from a [`View`], in place of the ones
     * inferred from it.
     */
    schema?: {
        [key in string]?: ColumnType;
    };
};
