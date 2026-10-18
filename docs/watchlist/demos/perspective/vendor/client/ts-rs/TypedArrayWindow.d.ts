/**
 * Options for `with_typed_arrays`, extending `ViewWindow` with
 * typed-array-specific options.
 */
export type TypedArrayWindow = {
    /**
     * When `true`, Float64/Date32/Timestamp columns are output as
     * `Float32Array` instead of `Float64Array`.
     */
    float32: boolean;
    start_row?: number;
    start_col?: number;
    end_row?: number;
    end_col?: number;
    id?: boolean;
    index?: boolean;
    /**
     * Only impacts [`View::to_csv`]
     */
    formatted?: boolean;
    /**
     * Arrow IPC body compression for [`View::to_arrow`], `"lz4"` or `"zstd"`
     * (uncompressed when omitted).
     */
    compression?: "lz4" | "zstd";
    /**
     * When `true`, [`View::to_arrow`] names `group_by` key columns
     * `__ROW_PATH_N__` and never qualifies an aggregate, instead of the
     * human-readable names a key column and its aggregate would otherwise
     * take.
     */
    machine_column_names?: boolean;
};
