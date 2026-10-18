import type { Aggregate } from "./Aggregate.js";
import type { Expressions } from "./Expressions.js";
import type { Filter } from "./Filter.js";
import type { FilterReducer } from "./FilterReducer.js";
import type { GroupRollupMode } from "./GroupRollupMode.js";
import type { Sort } from "./Sort.js";
import type { SplitRollupMode } from "./SplitRollupMode.js";
import type { Windows } from "./Windows.js";
export type ViewConfig = {
    group_by: Array<string>;
    split_by: Array<string>;
    sort: Array<Sort>;
    filter: Array<Filter>;
    group_rollup_mode: GroupRollupMode;
    split_rollup_mode: SplitRollupMode;
    filter_op?: FilterReducer;
    expressions: Expressions;
    windows?: Windows;
    columns: Array<string | null>;
    aggregates: {
        [key in string]?: Aggregate;
    };
    group_by_depth?: number | null;
};
