import type { AggSpec } from "./AggSpec.js";
import type { ColumnType } from "./ColumnType.js";
import type { GroupRollupMode } from "./GroupRollupMode.js";
import type { SplitRollupMode } from "./SplitRollupMode.js";
import type { WindowAggSpec } from "./WindowAggSpec.js";
/**
 * Describes the capabilities supported by a virtual server handler.
 *
 * This struct is returned by
 * [`VirtualServerHandler::get_features`](super::VirtualServerHandler::get_features)
 * to inform clients about which operations are available.
 */
export type Features = {
    /**
     * Whether group-by aggregation is supported.
     */
    group_by?: boolean;
    /**
     * Which `group_by_rollup_mode` options are supported
     */
    group_rollup_mode?: Array<GroupRollupMode>;
    /**
     * Whether split-by (pivot) operations are supported.
     */
    split_by?: boolean;
    /**
     * Which `split_rollup_mode` options are supported. Empty (the default)
     * means `["flat"]` - a server must opt in to `"rollup"` explicitly, as
     * it requires emitting subtotal and grand-total column groups.
     */
    split_rollup_mode?: Array<SplitRollupMode>;
    /**
     * Available filter operators per column type.
     */
    filter_ops?: {
        [key in ColumnType]?: Array<string>;
    };
    /**
     * Available aggregate functions per column type.
     */
    aggregates?: {
        [key in ColumnType]?: Array<AggSpec>;
    };
    /**
     * Whether sorting is supported.
     */
    sort?: boolean;
    /**
     * Whether computed expressions are supported.
     */
    expressions?: boolean;
    /**
     * Available window aggregates per column type.
     */
    window_aggregates?: {
        [key in ColumnType]?: Array<WindowAggSpec>;
    };
    /**
     * Whether update callbacks are supported.
     */
    on_update?: boolean;
    /**
     * The data store has no reliable natural row order
     */
    unordered?: boolean;
    /**
     * Whether a `Table` can be derived from a `View`, which requires
     * [`VirtualServerHandler::view_make_table`](super::VirtualServerHandler::view_make_table).
     */
    view_derivations?: boolean;
};
