import type { ColumnType } from "./ColumnType.js";
/**
 * Specification for a window aggregate.
 */
export type WindowAggSpec = {
    name: string;
    /**
     * Frame kinds this aggregate accepts (`rows`, `range`, `cumulative`).
     * Empty means it takes no frame at all.
     */
    frames?: Array<string>;
    /**
     * Takes a row offset, as `lag` / `lead` / `diff` do.
     */
    offset?: boolean;
    /**
     * Takes a smoothing factor, as `ema` does.
     */
    alpha?: boolean;
    /**
     * The output column type. `None` means the source column's type, which
     * is what `min` / `max` / `lag` do.
     */
    result_type?: ColumnType;
};
