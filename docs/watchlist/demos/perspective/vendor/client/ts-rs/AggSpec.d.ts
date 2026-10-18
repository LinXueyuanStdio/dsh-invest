import type { ColumnType } from "./ColumnType.js";
/**
 * Specification for an aggregate function.
 *
 * Aggregates can either take no additional arguments ([`AggSpec::Single`])
 * or require column type arguments ([`AggSpec::Multiple`]).
 */
export type AggSpec = string | [string, Array<ColumnType>];
