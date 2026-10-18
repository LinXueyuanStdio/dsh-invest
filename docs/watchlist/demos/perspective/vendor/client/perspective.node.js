var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/ts/perspective.node.ts
import WebSocket, { WebSocketServer as HttpWebSocketServer } from "ws";
import stoppable from "stoppable";
import { promises as fs } from "node:fs";
import {
  openSync,
  readSync,
  writeSync,
  closeSync,
  mkdirSync,
  unlinkSync,
  rmSync
} from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { webcrypto } from "node:crypto";
import * as url from "node:url";
import { createRequire } from "node:module";

// dist/wasm/perspective-js.js
var perspective_js_exports = {};
__export(perspective_js_exports, {
  Client: () => Client,
  GenericSQLVirtualServerModel: () => GenericSQLVirtualServerModel,
  ProxySession: () => ProxySession,
  Table: () => Table,
  View: () => View,
  VirtualDataSlice: () => VirtualDataSlice,
  VirtualServer: () => VirtualServer,
  default: () => __wbg_init,
  init: () => init,
  initSync: () => initSync
});
var Client = class _Client {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(_Client.prototype);
    obj.__wbg_ptr = ptr;
    ClientFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    ClientFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_client_free(ptr, 0);
  }
  /**
   * @returns {string}
   */
  __getClassname() {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.client___getClassname(retptr, this.__wbg_ptr);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var v1 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v1;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Unsafely gets a [`View`] by raw ID, useful for JavaScript multi-threaded
   * (via Web Worker) context where a standard `View` cannot otherwise be
   * shared because its wrapper is not serializable.
   *
   * # Safety
   *
   * This method is unsafe because the lifetime of a [`View`] is bound to
   * the [`Client`] which created it.
   *
   * The caller must guarantee that `entity_id` corresponds to a live
   * [`crate::View`] on the connected server (obtained from another
   * [`Client`]'s [`crate::View::get_name`] and forwarded across the
   * serialization boundary).
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const view = client.__unsafe_open_view(name_from_main_thread);
   * const cols = await view.to_columns();
   * ```
   * @param {string} entity_id
   * @returns {View}
   */
  __unsafe_open_view(entity_id) {
    const ptr0 = passStringToWasm0(entity_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.client___unsafe_open_view(this.__wbg_ptr, ptr0, len0);
    return View.__wrap(ret);
  }
  /**
   * Retrieves the names of all tables that this client has access to.
   *
   * `name` is a string identifier unique to the [`Table`] (per [`Client`]),
   * which can be used in conjunction with [`Client::open_table`] to get
   * a [`Table`] instance without the use of [`Client::table`]
   * constructor directly (e.g., one created by another [`Client`]).
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const tables = await client.get_hosted_table_names();
   * ```
   * @returns {Promise<string[]>}
   */
  get_hosted_table_names() {
    const ret = wasm.client_get_hosted_table_names(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * @param {string} error
   * @param {Function | null} [reconnect]
   * @returns {Promise<void>}
   */
  handle_error(error, reconnect) {
    const ptr0 = passStringToWasm0(error, wasm.__wbindgen_export, wasm.__wbindgen_export2);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.client_handle_error(this.__wbg_ptr, ptr0, len0, isLikeNone(reconnect) ? 0 : addHeapObject(reconnect));
    return takeObject(ret);
  }
  /**
   * @param {any} value
   * @returns {Promise<void>}
   */
  handle_response(value) {
    const ret = wasm.client_handle_response(this.__wbg_ptr, addHeapObject(value));
    return takeObject(ret);
  }
  /**
   * Creates a new read-only [`Table`] by performing an INNER JOIN on two
   * source tables. The resulting table is reactive: when either source
   * table is updated, the join is automatically recomputed.
   *
   * # Arguments
   *
   * - `left` - The left source table (a [`Table`] instance or a table name
   *   string).
   * - `right` - The right source table (a [`Table`] instance or a table name
   *   string).
   * - `on` - The column name to join on. Must exist in both tables with the
   *   same type.
   * - `options` - Optional join configuration: `{ join_type?: "inner" |
   *   "left" | "outer", name?: string }`.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const joined = await client.join(orders_table, products_table, "Product ID", { join_type: "left" });
   * const joined = await client.join("orders", "products", "Product ID", { join_type: "left" });
   * ```
   * @param {any} left
   * @param {any} right
   * @param {string} on
   * @param {JoinOptions | null} [options]
   * @returns {Promise<Table>}
   */
  join(left, right, on, options) {
    const ptr0 = passStringToWasm0(on, wasm.__wbindgen_export, wasm.__wbindgen_export2);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.client_join(this.__wbg_ptr, addHeapObject(left), addHeapObject(right), ptr0, len0, isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * @param {Function} send_request
   * @param {Function | null} [close]
   */
  constructor(send_request, close) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.client_new(retptr, addHeapObject(send_request), isLikeNone(close) ? 0 : addHeapObject(close));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      if (r2) {
        throw takeObject(r1);
      }
      this.__wbg_ptr = r0 >>> 0;
      ClientFinalization.register(this, this.__wbg_ptr, this);
      return this;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {Function} on_response
   * @returns {ProxySession}
   */
  new_proxy_session(on_response) {
    try {
      const ret = wasm.client_new_proxy_session(this.__wbg_ptr, addBorrowedObject(on_response));
      return ProxySession.__wrap(ret);
    } finally {
      heap[stack_pointer++] = void 0;
    }
  }
  /**
   * @param {Function} callback
   * @returns {Promise<number>}
   */
  on_error(callback) {
    const ret = wasm.client_on_error(this.__wbg_ptr, addHeapObject(callback));
    return takeObject(ret);
  }
  /**
   * Register a callback which is invoked whenever [`Client::table`] (on this
   * [`Client`]) or [`Table::delete`] (on a [`Table`] belinging to this
   * [`Client`]) are called.
   * @param {Function} on_update_js
   * @returns {Promise<number>}
   */
  on_hosted_tables_update(on_update_js) {
    const ret = wasm.client_on_hosted_tables_update(this.__wbg_ptr, addHeapObject(on_update_js));
    return takeObject(ret);
  }
  /**
   * Opens a [`Table`] that is hosted on the `perspective_server::Server`
   * that is connected to this [`Client`].
   *
   * The `name` property of [`TableInitOptions`] is used to identify each
   * [`Table`]. [`Table`] `name`s can be looked up for each [`Client`]
   * via [`Client::get_hosted_table_names`].
   *
   * # JavaScript Examples
   *
   * Get a virtual [`Table`] named "table_one" from this [`Client`]
   *
   * ```javascript
   * const tables = await client.open_table("table_one");
   * ```
   * @param {string} entity_id
   * @returns {Promise<Table>}
   */
  open_table(entity_id) {
    const ptr0 = passStringToWasm0(entity_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.client_open_table(this.__wbg_ptr, ptr0, len0);
    return takeObject(ret);
  }
  /**
   * Remove a callback previously registered via
   * `Client::on_hosted_tables_update`.
   * @param {number} update_id
   * @returns {Promise<void>}
   */
  remove_hosted_tables_update(update_id) {
    const ret = wasm.client_remove_hosted_tables_update(this.__wbg_ptr, update_id);
    return takeObject(ret);
  }
  /**
   * Provides the [`SystemInfo`] struct, implementation-specific metadata
   * about the [`perspective_server::Server`] runtime such as Memory and
   * CPU usage.
   *
   * For WebAssembly servers, this method includes the WebAssembly heap size.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const info = await client.system_info();
   * ```
   * @returns {Promise<SystemInfo>}
   */
  system_info() {
    const ret = wasm.client_system_info(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Creates a new [`Table`] from either a _schema_ or _data_.
   *
   * The [`Client::table`] factory function can be initialized with either a
   * _schema_ (see [`Table::schema`]), or data in one of these formats:
   *
   * - Apache Arrow
   * - CSV
   * - JSON row-oriented
   * - JSON column-oriented
   * - NDJSON
   *
   * When instantiated with _data_, the schema is inferred from this data.
   * While this is convenient, inferrence is sometimes imperfect e.g.
   * when the input is empty, null or ambiguous. For these cases,
   * [`Client::table`] can first be instantiated with a explicit schema.
   *
   * When instantiated with a _schema_, the resulting [`Table`] is empty but
   * with known column names and column types. When subsqeuently
   * populated with [`Table::update`], these columns will be _coerced_ to
   * the schema's type. This behavior can be useful when
   * [`Client::table`]'s column type inferences doesn't work.
   *
   * The resulting [`Table`] is _virtual_, and invoking its methods
   * dispatches events to the `perspective_server::Server` this
   * [`Client`] connects to, where the data is stored and all calculation
   * occurs.
   *
   * # Arguments
   *
   * - `arg` - Either _schema_ or initialization _data_.
   * - `options` - Optional configuration which provides one of:
   *     - `limit` - The max number of rows the resulting [`Table`] can
   *       store.
   *     - `index` - The column name to use as an _index_ column. If this
   *       `Table` is being instantiated by _data_, this column name must be
   *       present in the data.
   *     - `name` - The name of the table. This will be generated if it is
   *       not provided.
   *     - `format` - The explicit format of the input data, can be one of
   *       `"json"`, `"columns"`, `"csv"` or `"arrow"`. This overrides
   *       language-specific type dispatch behavior, which allows stringified
   *       and byte array alternative inputs.
   *
   * # JavaScript Examples
   *
   * Load a CSV from a `string`:
   *
   * ```javascript
   * const table = await client.table("x,y\n1,2\n3,4");
   * ```
   *
   * Load an Arrow from an `ArrayBuffer`:
   *
   * ```javascript
   * import * as fs from "node:fs/promises";
   * const table2 = await client.table(await fs.readFile("superstore.arrow"));
   * ```
   *
   * Load a CSV from a `UInt8Array` (the default for this type is Arrow)
   * using a format override:
   *
   * ```javascript
   * const enc = new TextEncoder();
   * const table = await client.table(enc.encode("x,y\n1,2\n3,4"), {
   *     format: "csv",
   * });
   * ```
   *
   * Create a table with an `index`:
   *
   * ```javascript
   * const table = await client.table(data, { index: "Row ID" });
   * ```
   * @param {string | ArrayBuffer | Record<string, unknown[]> | Record<string, unknown>[] | Record<string, ColumnType>} value
   * @param {TableInitOptions | null} [options]
   * @returns {Promise<Table>}
   */
  table(value, options) {
    const ret = wasm.client_table(this.__wbg_ptr, addHeapObject(value), isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * Terminates this [`Client`], cleaning up any [`crate::View`] handles the
   * [`Client`] has open as well as its callbacks.
   * @returns {any}
   */
  terminate() {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.client_terminate(retptr, this.__wbg_ptr);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      if (r2) {
        throw takeObject(r1);
      }
      return takeObject(r0);
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
};
if (Symbol.dispose) Client.prototype[Symbol.dispose] = Client.prototype.free;
var GenericSQLVirtualServerModel = class {
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    GenericSQLVirtualServerModelFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_genericsqlvirtualservermodel_free(ptr, 0);
  }
  /**
   * Returns the SQL query that plans ONE expression against a table - for
   * attributing a failed `expressionsDescribe` to the expressions at fault.
   * @param {string} table_id
   * @param {string} expression
   * @returns {string}
   */
  expressionDescribe(table_id, expression) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      const ptr1 = passStringToWasm0(expression, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_expressionDescribe(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v3 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v3;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query that plans every expression of `config` at once
   * against a table, one result column per expression alias, or `undefined`
   * when the config has no expressions.
   * @param {string} table_id
   * @param {any} config
   * @returns {string}
   */
  expressionsDescribe(table_id, config) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_expressionsDescribe(retptr, this.__wbg_ptr, ptr0, len0, addHeapObject(config));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to list all hosted tables.
   * @returns {string}
   */
  getHostedTables() {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.genericsqlvirtualservermodel_getHostedTables(retptr, this.__wbg_ptr);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v1 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v1;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Creates a new `JsDuckDBSqlBuilder` instance.
   * @param {any | null} [args]
   */
  constructor(args) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.genericsqlvirtualservermodel_new(retptr, isLikeNone(args) ? 0 : addHeapObject(args));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      if (r2) {
        throw takeObject(r1);
      }
      this.__wbg_ptr = r0 >>> 0;
      GenericSQLVirtualServerModelFinalization.register(this, this.__wbg_ptr, this);
      return this;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query that plans the view `config` would build and
   * reports its result columns without materializing it (`split_by` folded
   * into `group_by`, no `PIVOT`), or `undefined` when the config selects no
   * columns.
   * @param {string} table_id
   * @param {any} config
   * @param {any} schema
   * @returns {string}
   */
  tableDescribe(table_id, config, schema) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_tableDescribe(retptr, this.__wbg_ptr, ptr0, len0, addHeapObject(config), addHeapObject(schema));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to create a view from a table with the given
   * configuration.
   * @param {string} table_id
   * @param {string} view_id
   * @param {any} config
   * @param {any} schema
   * @returns {string}
   */
  tableMakeView(table_id, view_id, config, schema) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      const ptr1 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_tableMakeView(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1, addHeapObject(config), addHeapObject(schema));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v3 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v3;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to describe a table's schema.
   * @param {string} table_id
   * @returns {string}
   */
  tableSchema(table_id) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_tableSchema(retptr, this.__wbg_ptr, ptr0, len0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to get the row count of a table.
   * @param {string} table_id
   * @returns {string}
   */
  tableSize(table_id) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_tableSize(retptr, this.__wbg_ptr, ptr0, len0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to get the column count of a view.
   * @param {string} view_id
   * @returns {string}
   */
  viewColumnSize(view_id) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewColumnSize(retptr, this.__wbg_ptr, ptr0, len0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to delete a view.
   * @param {string} view_id
   * @returns {string}
   */
  viewDelete(view_id) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewDelete(retptr, this.__wbg_ptr, ptr0, len0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to fetch data from a view with the given viewport.
   * @param {string} view_id
   * @param {any} config
   * @param {any} viewport
   * @param {any} schema
   * @returns {string}
   */
  viewGetData(view_id, config, viewport, schema) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewGetData(retptr, this.__wbg_ptr, ptr0, len0, addHeapObject(config), addHeapObject(viewport), addHeapObject(schema));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to get the min and max values of a column.
   * @param {string} view_id
   * @param {string} column_name
   * @param {any} config
   * @returns {string}
   */
  viewGetMinMax(view_id, column_name, config) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      const ptr1 = passStringToWasm0(column_name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewGetMinMax(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1, addHeapObject(config));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v3 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v3;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to create a table from a view.
   * @param {string} view_id
   * @param {string} table_id
   * @param {any} config
   * @param {any} view_schema
   * @param {any} schema
   * @returns {string}
   */
  viewMakeTable(view_id, table_id, config, view_schema, schema) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      const ptr1 = passStringToWasm0(table_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewMakeTable(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1, addHeapObject(config), addHeapObject(view_schema), addHeapObject(schema));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v3 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v3;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to describe a view's schema.
   * @param {string} view_id
   * @returns {string}
   */
  viewSchema(view_id) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewSchema(retptr, this.__wbg_ptr, ptr0, len0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Returns the SQL query to get the row count of a view.
   * @param {string} view_id
   * @returns {string}
   */
  viewSize(view_id) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(view_id, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.genericsqlvirtualservermodel_viewSize(retptr, this.__wbg_ptr, ptr0, len0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      var r3 = getDataViewMemory0().getInt32(retptr + 4 * 3, true);
      if (r3) {
        throw takeObject(r2);
      }
      var v2 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v2;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
};
if (Symbol.dispose) GenericSQLVirtualServerModel.prototype[Symbol.dispose] = GenericSQLVirtualServerModel.prototype.free;
var ProxySession = class _ProxySession {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(_ProxySession.prototype);
    obj.__wbg_ptr = ptr;
    ProxySessionFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    ProxySessionFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_proxysession_free(ptr, 0);
  }
  /**
   * @returns {Promise<void>}
   */
  close() {
    const ptr = this.__destroy_into_raw();
    const ret = wasm.proxysession_close(ptr);
    return takeObject(ret);
  }
  /**
   * @param {any} value
   * @returns {Promise<void>}
   */
  handle_request(value) {
    const ret = wasm.proxysession_handle_request(this.__wbg_ptr, addHeapObject(value));
    return takeObject(ret);
  }
  /**
   * @param {Client} client
   * @param {Function} on_response
   */
  constructor(client, on_response) {
    try {
      _assertClass(client, Client);
      const ret = wasm.proxysession_new(client.__wbg_ptr, addBorrowedObject(on_response));
      this.__wbg_ptr = ret >>> 0;
      ProxySessionFinalization.register(this, this.__wbg_ptr, this);
      return this;
    } finally {
      heap[stack_pointer++] = void 0;
    }
  }
};
if (Symbol.dispose) ProxySession.prototype[Symbol.dispose] = ProxySession.prototype.free;
var Table = class _Table {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(_Table.prototype);
    obj.__wbg_ptr = ptr;
    TableFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    TableFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_table_free(ptr, 0);
  }
  /**
   * @returns {string}
   */
  __getClassname() {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.table___getClassname(retptr, this.__wbg_ptr);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var v1 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v1;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Removes all the rows in the [`Table`], but preserves everything else
   * including the schema, index, and any callbacks or registered
   * [`View`] instances.
   *
   * Calling [`Table::clear`], like [`Table::update`] and [`Table::remove`],
   * will trigger an update event to any registered listeners via
   * [`View::on_update`].
   * @returns {Promise<void>}
   */
  clear() {
    const ret = wasm.table_clear(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Returns the column names of this [`Table`] in "natural" order (the
   * ordering implied by the input format).
   *
   *  # JavaScript Examples
   *
   *  ```javascript
   *  const columns = await table.columns();
   *  ```
   * @returns {Promise<any>}
   */
  columns() {
    const ret = wasm.table_columns(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Delete this [`Table`] and cleans up associated resources.
   *
   * [`Table`]s do not stop consuming resources or processing updates when
   * they are garbage collected in their host language - you must call
   * this method to reclaim these.
   *
   * # Arguments
   *
   * - `options` An options dictionary.
   *     - `lazy` Whether to delete this [`Table`] _lazily_. When false (the
   *       default), the delete will occur immediately, assuming it has no
   *       [`View`] instances registered to it (which must be deleted first,
   *       otherwise this method will throw an error). When true, the
   *       [`Table`] will only be marked for deltion once its [`View`]
   *       dependency count reaches 0.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const table = await client.table("x,y\n1,2\n3,4");
   *
   * // ...
   *
   * await table.delete({ lazy: true });
   * ```
   * @param {DeleteOptions | null} [options]
   * @returns {Promise<void>}
   */
  delete(options) {
    const ptr = this.__destroy_into_raw();
    const ret = wasm.table_delete(ptr, isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * Validate a complete view config against this table and report the
   * schema a [`View`] built from it would have, WITHOUT creating one.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const verdict = await table.describe({
   *     columns: ["Sales", "margin"],
   *     group_by: ["Region"],
   *     expressions: { margin: '"Profit" / "Sales"' },
   * });
   *
   * if ("view_schema" in verdict) {
   *     const view = await table.view(config);
   * }
   * ```
   * @param {ViewConfigUpdate | null} [config]
   * @returns {Promise<any>}
   */
  describe(config) {
    const ret = wasm.table_describe(this.__wbg_ptr, isLikeNone(config) ? 0 : addHeapObject(config));
    return takeObject(ret);
  }
  /**
   * Get a copy of the [`Client`] this [`Table`] came from.
   * @returns {Promise<Client>}
   */
  get_client() {
    const ret = wasm.table_get_client(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Returns the name of the index column for the table.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const table = await client.table("x,y\n1,2\n3,4", { index: "x" });
   * const index = table.get_index(); // "x"
   * ```
   * @returns {Promise<string>}
   */
  get_index() {
    const ret = wasm.table_get_index(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Returns the user-specified row limit for this table.
   * @returns {Promise<number | undefined>}
   */
  get_limit() {
    const ret = wasm.table_get_limit(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Returns the user-specified name for this table, or the auto-generated
   * name if a name was not specified when the table was created.
   * @returns {Promise<string>}
   */
  get_name() {
    const ret = wasm.table_get_name(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Create a unique channel ID on this [`Table`], which allows
   * `View::on_update` callback calls to be associated with the
   * `Table::update` which caused them.
   * @returns {Promise<number>}
   */
  make_port() {
    const ret = wasm.table_make_port(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Register a callback which is called exactly once, when this [`Table`] is
   * deleted with the [`Table::delete`] method.
   *
   * [`Table::on_delete`] resolves when the subscription message is sent, not
   * when the _delete_ event occurs.
   * @param {Function} on_delete
   * @returns {Promise<any>}
   */
  on_delete(on_delete) {
    const ret = wasm.table_on_delete(this.__wbg_ptr, addHeapObject(on_delete));
    return takeObject(ret);
  }
  /**
   * Removes rows from this [`Table`] with the `index` column values
   * supplied.
   *
   * # Arguments
   *
   * - `indices` - A list of `index` column values for rows that should be
   *   removed.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * await table.remove([1, 2, 3]);
   * ```
   * @param {any} value
   * @param {UpdateOptions | null} [options]
   * @returns {Promise<void>}
   */
  remove(value, options) {
    const ret = wasm.table_remove(this.__wbg_ptr, addHeapObject(value), isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * Removes a listener with a given ID, as returned by a previous call to
   * [`Table::on_delete`].
   * @param {number} callback_id
   * @returns {Promise<any>}
   */
  remove_delete(callback_id) {
    const ret = wasm.table_remove_delete(this.__wbg_ptr, callback_id);
    return takeObject(ret);
  }
  /**
   * Replace all rows in this [`Table`] with the input data, coerced to this
   * [`Table`]'s existing [`perspective_client::Schema`], notifying any
   * derived [`View`] and [`View::on_update`] callbacks.
   *
   * Calling [`Table::replace`] is an easy way to replace _all_ the data in a
   * [`Table`] without losing any derived [`View`] instances or
   * [`View::on_update`] callbacks. [`Table::replace`] does _not_ infer
   * data types like [`Client::table`] does, rather it _coerces_ input
   * data to the `Schema` like [`Table::update`]. If you need a [`Table`]
   * with a different `Schema`, you must create a new one.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * await table.replace("x,y\n1,2");
   * ```
   * @param {any} input
   * @param {UpdateOptions | null} [options]
   * @returns {Promise<void>}
   */
  replace(input, options) {
    const ret = wasm.table_replace(this.__wbg_ptr, addHeapObject(input), isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * Returns a table's [`Schema`], a mapping of column names to column types.
   *
   * The mapping of a [`Table`]'s column names to data types is referred to
   * as a [`Schema`]. Each column has a unique name and a data type, one
   * of:
   *
   * - `"boolean"` - A boolean type
   * - `"date"` - A timesonze-agnostic date type (month/day/year)
   * - `"datetime"` - A millisecond-precision datetime type in the UTC
   *   timezone
   * - `"float"` - A 64 bit float
   * - `"integer"` - A signed 32 bit integer (the integer type supported by
   *   JavaScript)
   * - `"string"` - A [`String`] data type (encoded internally as a
   *   _dictionary_)
   *
   * Note that all [`Table`] columns are _nullable_, regardless of the data
   * type.
   * @returns {Record<string, ColumnType>}
   */
  schema() {
    const ret = wasm.table_schema(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Returns the number of rows in a [`Table`].
   * @returns {Promise<number>}
   */
  size() {
    const ret = wasm.table_size(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Updates the rows of this table and any derived [`View`] instances.
   *
   * Calling [`Table::update`] will trigger the [`View::on_update`] callbacks
   * register to derived [`View`], and the call itself will not resolve until
   * _all_ derived [`View`]'s are notified.
   *
   * When updating a [`Table`] with an `index`, [`Table::update`] supports
   * partial updates, by omitting columns from the update data.
   *
   * # Arguments
   *
   * - `input` - The input data for this [`Table`]. The schema of a [`Table`]
   *   is immutable after creation, so this method cannot be called with a
   *   schema.
   * - `options` - Options for this update step - see [`UpdateOptions`].
   *
   * # JavaScript Examples
   *
   * ```javascript
   * await table.update("x,y\n1,2");
   * ```
   * @param {string | ArrayBuffer | Record<string, unknown[]> | Record<string, unknown>[] | Record<string, ColumnType>} input
   * @param {UpdateOptions | null} [options]
   * @returns {Promise<any>}
   */
  update(input, options) {
    const ret = wasm.table_update(this.__wbg_ptr, addHeapObject(input), isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * Validates the given expressions.
   * @param {any} exprs
   * @returns {Promise<any>}
   */
  validate_expressions(exprs) {
    const ret = wasm.table_validate_expressions(this.__wbg_ptr, addHeapObject(exprs));
    return takeObject(ret);
  }
  /**
   * Create a new [`View`] from this table with a specified
   * [`ViewConfigUpdate`].
   *
   * See [`View`] struct.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const view = await table.view({
   *     columns: ["Sales"],
   *     aggregates: { Sales: "sum" },
   *     group_by: ["Region", "Country"],
   *     filter: [["Category", "in", ["Furniture", "Technology"]]],
   * });
   * ```
   * @param {ViewConfigUpdate | null} [config]
   * @returns {Promise<View>}
   */
  view(config) {
    const ret = wasm.table_view(this.__wbg_ptr, isLikeNone(config) ? 0 : addHeapObject(config));
    return takeObject(ret);
  }
};
if (Symbol.dispose) Table.prototype[Symbol.dispose] = Table.prototype.free;
var View = class _View {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(_View.prototype);
    obj.__wbg_ptr = ptr;
    ViewFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }
  static __unwrap(jsValue) {
    if (!(jsValue instanceof _View)) {
      return 0;
    }
    return jsValue.__destroy_into_raw();
  }
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    ViewFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_view_free(ptr, 0);
  }
  /**
   * @returns {View}
   */
  __get_model() {
    const ret = wasm.view___get_model(this.__wbg_ptr);
    return _View.__wrap(ret);
  }
  /**
   * @returns {string}
   */
  __unsafe_get_name() {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.view___unsafe_get_name(retptr, this.__wbg_ptr);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var v1 = getCachedStringFromWasm0(r0, r1);
      if (r0 !== 0) {
        wasm.__wbindgen_export4(r0, r1, 1);
      }
      return v1;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * Collapses the `group_by` row at `row_index`.
   * @param {number} row_index
   * @returns {Promise<number>}
   */
  collapse(row_index) {
    const ret = wasm.view_collapse(this.__wbg_ptr, row_index);
    return takeObject(ret);
  }
  /**
   * Returns this [`View`]'s column header area for `window`, transposed as
   * `area[level][column]`.
   *
   * A column path shows the columns that a given cell belongs to after
   * pivots are applied. The area is rectangular with one level per
   * `split_by` plus one: a column's split values occupy the leading levels
   * and its name always occupies the last, so a subtotal or grand total
   * under `split_rollup_mode: "rollup"` reads `null` at the levels it does
   * not pivot on. Values keep their column's type - a `datetime` split value
   * is epoch milliseconds, not text - so formatting them is the caller's
   * choice.
   *
   * `window` slices the *column* axis; the number of levels does not depend
   * on it.
   * @param {ColumnWindow | null} [window]
   * @returns {(string | number | boolean | null)[][]}
   */
  column_paths(window2) {
    const ret = wasm.view_column_paths(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Delete this [`View`] and clean up all resources associated with it.
   * [`View`] objects do not stop consuming resources or processing
   * updates when they are garbage collected - you must call this method
   * to reclaim these.
   * @returns {Promise<void>}
   */
  delete() {
    const ptr = this.__destroy_into_raw();
    const ret = wasm.view_delete(ptr);
    return takeObject(ret);
  }
  /**
   * Returns this [`View`]'s _dimensions_, row and column count, as well as
   * those of the [`crate::Table`] from which it was derived.
   *
   * - `num_table_rows` - The number of rows in the underlying
   *   [`crate::Table`].
   * - `num_table_columns` - The number of columns in the underlying
   *   [`crate::Table`] (including the `index` column if this
   *   [`crate::Table`] was constructed with one).
   * - `num_view_rows` - The number of rows in this [`View`]. If this
   *   [`View`] has a `group_by` clause, `num_view_rows` will also include
   *   aggregated rows.
   * - `num_view_columns` - The number of columns in this [`View`]. If this
   *   [`View`] has a `split_by` clause, `num_view_columns` will include all
   *   _column paths_, e.g. the number of `columns` clause times the number
   *   of `split_by` groups.
   * @returns {Promise<any>}
   */
  dimensions() {
    const ret = wasm.view_dimensions(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Expand the `group_by` row at `row_index`.
   * @param {number} row_index
   * @returns {Promise<number>}
   */
  expand(row_index) {
    const ret = wasm.view_expand(this.__wbg_ptr, row_index);
    return takeObject(ret);
  }
  /**
   * The expression schema of this [`View`], which contains only the
   * expressions created on this [`View`]. See [`View::schema`] for
   * details.
   * @returns {Promise<any>}
   */
  expression_schema() {
    const ret = wasm.view_expression_schema(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * A copy of the config object passed to the [`Table::view`] method which
   * created this [`View`].
   * @returns {Promise<any>}
   */
  get_config() {
    const ret = wasm.view_get_config(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Calculates the [min, max] of the leaf nodes of a column `column_name`.
   *
   * # Returns
   *
   * A tuple of [min, max], whose types are column and aggregate dependent.
   * @param {string} name
   * @returns {Promise<Array<any>>}
   */
  get_min_max(name) {
    const ptr0 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.view_get_min_max(this.__wbg_ptr, ptr0, len0);
    return takeObject(ret);
  }
  /**
   * The number of aggregated columns in this [`View`]. This is affected by
   * the "split_by" configuration parameter supplied to this view's
   * contructor.
   *
   * # Returns
   *
   * The number of aggregated columns.
   * @returns {Promise<number>}
   */
  num_columns() {
    const ret = wasm.view_num_columns(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * The number of aggregated rows in this [`View`]. This is affected by the
   * "group_by" configuration parameter supplied to this view's contructor.
   *
   * # Returns
   *
   * The number of aggregated rows.
   * @returns {Promise<number>}
   */
  num_rows() {
    const ret = wasm.view_num_rows(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Register a callback with this [`View`]. Whenever the [`View`] is
   * deleted, this callback will be invoked.
   * @param {Function} on_delete
   * @returns {Promise<any>}
   */
  on_delete(on_delete) {
    const ret = wasm.view_on_delete(this.__wbg_ptr, addHeapObject(on_delete));
    return takeObject(ret);
  }
  /**
   * Register a callback which is invoked whenever rows are removed from
   * this [`View`]'s [`Table`] by [`Table::remove`], with an object
   * containing `port_id` and `indices`, the removed `index` column
   * values as an Arrow of one column named after the index.
   *
   * [`Table::replace`] reports the keys it does not re-supply and
   * [`Table::clear`] reports every key. `on_remove` never fires for a
   * [`Table`] without an `index`.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const id = await view.on_remove(({ indices, port_id }) => {
   *     replica.remove(indices);
   * });
   * ```
   * @param {(data: OnRemoveData) => void} on_remove_js
   * @returns {Promise<any>}
   */
  on_remove(on_remove_js) {
    const ret = wasm.view_on_remove(this.__wbg_ptr, addHeapObject(on_remove_js));
    return takeObject(ret);
  }
  /**
   * Register a callback with this [`View`]. Whenever the view's underlying
   * table emits an update, this callback will be invoked with an object
   * containing `port_id`, indicating which port the update fired on, and
   * optionally `delta`, which is the new data that was updated for each
   * cell or each row (as an Arrow).
   *
   * # Arguments
   *
   * - `on_update` - A callback function invoked on update, which receives an
   *   object with two keys: `port_id`, indicating which port the update was
   *   triggered on, and `delta`, whose value is dependent on the mode
   *   parameter.
   * - `options` - If this is provided as `{mode: "row"}`, then `delta` is an
   *   Arrow of the updated rows. Otherwise `delta` will be `null`.
   *
   * # JavaScript Examples
   *
   * ```javascript
   * view.on_update((updated) => console.log(updated.port_id));
   * ```
   *
   * ```javascript
   * view.on_update((updated) => console.log(updated.delta), { mode: "row" });
   * ```
   * @param {(data: OnUpdateData) => void} on_update_js
   * @param {OnUpdateOptions | null} [options]
   * @returns {Promise<any>}
   */
  on_update(on_update_js, options) {
    const ret = wasm.view_on_update(this.__wbg_ptr, addHeapObject(on_update_js), isLikeNone(options) ? 0 : addHeapObject(options));
    return takeObject(ret);
  }
  /**
   * Unregister a previously registered [`View::on_delete`] callback.
   * @param {number} callback_id
   * @returns {Promise<any>}
   */
  remove_delete(callback_id) {
    const ret = wasm.view_remove_delete(this.__wbg_ptr, callback_id);
    return takeObject(ret);
  }
  /**
   * Unregister a previously registered [`View::on_remove`] callback.
   *
   * # Arguments
   *
   * - `id` - A callback `id` as returned by a reciprocal call to
   *   [`View::on_remove`].
   * @param {number} callback_id
   * @returns {Promise<void>}
   */
  remove_remove(callback_id) {
    const ret = wasm.view_remove_remove(this.__wbg_ptr, callback_id);
    return takeObject(ret);
  }
  /**
   * Unregister a previously registered update callback with this [`View`].
   *
   * # Arguments
   *
   * - `id` - A callback `id` as returned by a recipricol call to
   *   [`View::on_update`].
   * @param {number} callback_id
   * @returns {Promise<void>}
   */
  remove_update(callback_id) {
    const ret = wasm.view_remove_update(this.__wbg_ptr, callback_id);
    return takeObject(ret);
  }
  /**
   * The schema of this [`View`].
   *
   * The [`View`] schema differs from the `schema` returned by
   * [`Table::schema`]; it may have different column names due to
   * `expressions` or `columns` configs, or it maye have _different
   * column types_ due to the application og `group_by` and `aggregates`
   * config. You can think of [`Table::schema`] as the _input_ schema and
   * [`View::schema`] as the _output_ schema of a Perspective pipeline.
   * @returns {Promise<any>}
   */
  schema() {
    const ret = wasm.view_schema(this.__wbg_ptr);
    return takeObject(ret);
  }
  /**
   * Set expansion `depth` of the `group_by` tree.
   * @param {number} depth
   * @returns {Promise<void>}
   */
  set_depth(depth) {
    const ret = wasm.view_set_depth(this.__wbg_ptr, depth);
    return takeObject(ret);
  }
  /**
   * Serializes a [`View`] to the Apache Arrow data format.
   *
   * # Arguments
   *
   * - `window` - a [`ViewWindow`]; its `compression` key selects Arrow IPC
   *   body compression, `"lz4"` or `"zstd"` (uncompressed when omitted).
   *
   * # JavaScript Examples
   *
   * ```javascript
   * const arrow = await view.to_arrow({ compression: "zstd" });
   * ```
   * @param {ViewWindow | null} [window]
   * @returns {Promise<ArrayBuffer>}
   */
  to_arrow(window2) {
    const ret = wasm.view_to_arrow(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Serializes this [`View`] to JavaScript objects in a column-oriented
   * format.
   * @param {ViewWindow | null} [window]
   * @returns {Promise<object>}
   */
  to_columns(window2) {
    const ret = wasm.view_to_columns(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Serializes this [`View`] to a string of JSON data. Useful if you want to
   * save additional round trip serialize/deserialize cycles.
   * @param {ViewWindow | null} [window]
   * @returns {Promise<string>}
   */
  to_columns_string(window2) {
    const ret = wasm.view_to_columns_string(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Serializes this [`View`] to CSV data in a standard format.
   * @param {ViewWindow | null} [window]
   * @returns {Promise<string>}
   */
  to_csv(window2) {
    const ret = wasm.view_to_csv(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Serializes this [`View`] to JavaScript objects in a row-oriented
   * format.
   * @param {ViewWindow | null} [window]
   * @returns {Promise<Array<any>>}
   */
  to_json(window2) {
    const ret = wasm.view_to_json(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Render this `View` as a JSON string.
   * @param {ViewWindow | null} [window]
   * @returns {Promise<string>}
   */
  to_json_string(window2) {
    const ret = wasm.view_to_json_string(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Renders this [`View`] as an [NDJSON](https://github.com/ndjson/ndjson-spec)
   * formatted [`String`].
   * @param {ViewWindow | null} [window]
   * @returns {Promise<string>}
   */
  to_ndjson(window2) {
    const ret = wasm.view_to_ndjson(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2));
    return takeObject(ret);
  }
  /**
   * Fetches columns from the [`View`] in Arrow format, decodes them, and
   * passes typed array views to `callback`. All arrays are only valid for
   * the duration of the callback — if `callback` returns a `Promise`, it
   * is awaited before the backing Arrow buffer is released, so async
   * callbacks may use the views for the full duration of the awaited
   * work (e.g. across an `await requestAnimationFrame`-backed promise).
   *
   * # Arguments
   *
   * - `window` - Optional [`TypedArrayWindow`] controlling row/column
   *   windowing and output options (e.g., `float32` mode).
   * - `callback` - A JS function called with `(names: string[], values:
   *   TypedArray[], validities: (Uint8Array|null)[], dictionaries:
   *   (string[]|null)[]) => void | Promise<void>`.
   * @param {TypedArrayWindow | null | undefined} window
   * @param {Function} callback
   * @returns {Promise<void>}
   */
  with_typed_arrays(window2, callback) {
    const ret = wasm.view_with_typed_arrays(this.__wbg_ptr, isLikeNone(window2) ? 0 : addHeapObject(window2), addHeapObject(callback));
    return takeObject(ret);
  }
};
if (Symbol.dispose) View.prototype[Symbol.dispose] = View.prototype.free;
var VirtualDataSlice = class _VirtualDataSlice {
  static __wrap(ptr) {
    ptr = ptr >>> 0;
    const obj = Object.create(_VirtualDataSlice.prototype);
    obj.__wbg_ptr = ptr;
    VirtualDataSliceFinalization.register(obj, obj.__wbg_ptr, obj);
    return obj;
  }
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    VirtualDataSliceFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_virtualdataslice_free(ptr, 0);
  }
  /**
   * @param {Uint8Array} ipc
   */
  fromArrowIpc(ipc) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.virtualdataslice_fromArrowIpc(retptr, this.__wbg_ptr, addHeapObject(ipc));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {ViewConfigUpdate} config
   */
  constructor(config) {
    const ret = wasm.virtualdataslice_new(addHeapObject(config));
    this.__wbg_ptr = ret >>> 0;
    VirtualDataSliceFinalization.register(this, this.__wbg_ptr, this);
    return this;
  }
  /**
   * @param {string} name
   * @param {number} index
   * @param {any} val
   * @param {number | null} [group_by_index]
   */
  setBooleanCol(name, index, val, group_by_index) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.virtualdataslice_setBooleanCol(retptr, this.__wbg_ptr, ptr0, len0, index, addHeapObject(val), isLikeNone(group_by_index) ? 4294967297 : group_by_index >>> 0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {string} dtype
   * @param {string} name
   * @param {number} index
   * @param {any} val
   * @param {number | null} [group_by_index]
   */
  setCol(dtype, name, index, val, group_by_index) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(dtype, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      const ptr1 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      wasm.virtualdataslice_setCol(retptr, this.__wbg_ptr, ptr0, len0, ptr1, len1, index, addHeapObject(val), isLikeNone(group_by_index) ? 4294967297 : group_by_index >>> 0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {string} name
   * @param {number} index
   * @param {any} val
   * @param {number | null} [group_by_index]
   */
  setDatetimeCol(name, index, val, group_by_index) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.virtualdataslice_setDatetimeCol(retptr, this.__wbg_ptr, ptr0, len0, index, addHeapObject(val), isLikeNone(group_by_index) ? 4294967297 : group_by_index >>> 0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {string} name
   * @param {number} index
   * @param {any} val
   * @param {number | null} [group_by_index]
   */
  setFloatCol(name, index, val, group_by_index) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.virtualdataslice_setFloatCol(retptr, this.__wbg_ptr, ptr0, len0, index, addHeapObject(val), isLikeNone(group_by_index) ? 4294967297 : group_by_index >>> 0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {string} name
   * @param {number} index
   * @param {any} val
   * @param {number | null} [group_by_index]
   */
  setIntegerCol(name, index, val, group_by_index) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.virtualdataslice_setIntegerCol(retptr, this.__wbg_ptr, ptr0, len0, index, addHeapObject(val), isLikeNone(group_by_index) ? 4294967297 : group_by_index >>> 0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
  /**
   * @param {string} name
   * @param {number} index
   * @param {any} val
   * @param {number | null} [group_by_index]
   */
  setStringCol(name, index, val, group_by_index) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      const ptr0 = passStringToWasm0(name, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len0 = WASM_VECTOR_LEN;
      wasm.virtualdataslice_setStringCol(retptr, this.__wbg_ptr, ptr0, len0, index, addHeapObject(val), isLikeNone(group_by_index) ? 4294967297 : group_by_index >>> 0);
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      if (r1) {
        throw takeObject(r0);
      }
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
};
if (Symbol.dispose) VirtualDataSlice.prototype[Symbol.dispose] = VirtualDataSlice.prototype.free;
var VirtualServer = class {
  __destroy_into_raw() {
    const ptr = this.__wbg_ptr;
    this.__wbg_ptr = 0;
    VirtualServerFinalization.unregister(this);
    return ptr;
  }
  free() {
    const ptr = this.__destroy_into_raw();
    wasm.__wbg_virtualserver_free(ptr, 0);
  }
  /**
   * @param {Uint8Array} bytes
   * @returns {Promise<any>}
   */
  handleRequest(bytes) {
    const ptr0 = passArray8ToWasm0(bytes, wasm.__wbindgen_export);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.virtualserver_handleRequest(this.__wbg_ptr, ptr0, len0);
    return takeObject(ret);
  }
  /**
   * @param {VirtualServerHandler} handler
   */
  constructor(handler) {
    try {
      const retptr = wasm.__wbindgen_add_to_stack_pointer(-16);
      wasm.virtualserver_new(retptr, addHeapObject(handler));
      var r0 = getDataViewMemory0().getInt32(retptr + 4 * 0, true);
      var r1 = getDataViewMemory0().getInt32(retptr + 4 * 1, true);
      var r2 = getDataViewMemory0().getInt32(retptr + 4 * 2, true);
      if (r2) {
        throw takeObject(r1);
      }
      this.__wbg_ptr = r0 >>> 0;
      VirtualServerFinalization.register(this, this.__wbg_ptr, this);
      return this;
    } finally {
      wasm.__wbindgen_add_to_stack_pointer(16);
    }
  }
};
if (Symbol.dispose) VirtualServer.prototype[Symbol.dispose] = VirtualServer.prototype.free;
function init() {
  wasm.init();
}
function __wbg_get_imports() {
  const import0 = {
    __proto__: null,
    __wbg_Error_8c4e43fe74559d73: function(arg0, arg1) {
      var v0 = getCachedStringFromWasm0(arg0, arg1);
      const ret = Error(v0);
      return addHeapObject(ret);
    },
    __wbg_Number_04624de7d0e8332d: function(arg0) {
      const ret = Number(getObject(arg0));
      return ret;
    },
    __wbg_String_8f0eb39a4a4c2f66: function(arg0, arg1) {
      const ret = String(getObject(arg1));
      const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
      getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
    },
    __wbg___wbindgen_bigint_get_as_i64_8fcf4ce7f1ca72a2: function(arg0, arg1) {
      const v = getObject(arg1);
      const ret = typeof v === "bigint" ? v : void 0;
      getDataViewMemory0().setBigInt64(arg0 + 8 * 1, isLikeNone(ret) ? BigInt(0) : ret, true);
      getDataViewMemory0().setInt32(arg0 + 4 * 0, !isLikeNone(ret), true);
    },
    __wbg___wbindgen_boolean_get_bbbb1c18aa2f5e25: function(arg0) {
      const v = getObject(arg0);
      const ret = typeof v === "boolean" ? v : void 0;
      return isLikeNone(ret) ? 16777215 : ret ? 1 : 0;
    },
    __wbg___wbindgen_debug_string_0bc8482c6e3508ae: function(arg0, arg1) {
      const ret = debugString(getObject(arg1));
      const ptr1 = passStringToWasm0(ret, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      const len1 = WASM_VECTOR_LEN;
      getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
      getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
    },
    __wbg___wbindgen_in_47fa6863be6f2f25: function(arg0, arg1) {
      const ret = getObject(arg0) in getObject(arg1);
      return ret;
    },
    __wbg___wbindgen_is_bigint_31b12575b56f32fc: function(arg0) {
      const ret = typeof getObject(arg0) === "bigint";
      return ret;
    },
    __wbg___wbindgen_is_function_0095a73b8b156f76: function(arg0) {
      const ret = typeof getObject(arg0) === "function";
      return ret;
    },
    __wbg___wbindgen_is_null_ac34f5003991759a: function(arg0) {
      const ret = getObject(arg0) === null;
      return ret;
    },
    __wbg___wbindgen_is_object_5ae8e5880f2c1fbd: function(arg0) {
      const val = getObject(arg0);
      const ret = typeof val === "object" && val !== null;
      return ret;
    },
    __wbg___wbindgen_is_string_cd444516edc5b180: function(arg0) {
      const ret = typeof getObject(arg0) === "string";
      return ret;
    },
    __wbg___wbindgen_is_undefined_9e4d92534c42d778: function(arg0) {
      const ret = getObject(arg0) === void 0;
      return ret;
    },
    __wbg___wbindgen_jsval_eq_11888390b0186270: function(arg0, arg1) {
      const ret = getObject(arg0) === getObject(arg1);
      return ret;
    },
    __wbg___wbindgen_jsval_loose_eq_9dd77d8cd6671811: function(arg0, arg1) {
      const ret = getObject(arg0) == getObject(arg1);
      return ret;
    },
    __wbg___wbindgen_number_get_8ff4255516ccad3e: function(arg0, arg1) {
      const obj = getObject(arg1);
      const ret = typeof obj === "number" ? obj : void 0;
      getDataViewMemory0().setFloat64(arg0 + 8 * 1, isLikeNone(ret) ? 0 : ret, true);
      getDataViewMemory0().setInt32(arg0 + 4 * 0, !isLikeNone(ret), true);
    },
    __wbg___wbindgen_string_get_72fb696202c56729: function(arg0, arg1) {
      const obj = getObject(arg1);
      const ret = typeof obj === "string" ? obj : void 0;
      var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_export, wasm.__wbindgen_export2);
      var len1 = WASM_VECTOR_LEN;
      getDataViewMemory0().setInt32(arg0 + 4 * 1, len1, true);
      getDataViewMemory0().setInt32(arg0 + 4 * 0, ptr1, true);
    },
    __wbg___wbindgen_throw_be289d5034ed271b: function(arg0, arg1) {
      var v0 = getCachedStringFromWasm0(arg0, arg1);
      throw new Error(v0);
    },
    __wbg__wbg_cb_unref_d9b87ff7982e3b21: function(arg0) {
      getObject(arg0)._wbg_cb_unref();
    },
    __wbg_apply_ada2ee1a60ac7b3c: function() {
      return handleError(function(arg0, arg1, arg2) {
        const ret = getObject(arg0).apply(getObject(arg1), getObject(arg2));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_at_dfc235641cc0e40c: function(arg0, arg1) {
      const ret = getObject(arg0).at(arg1);
      return addHeapObject(ret);
    },
    __wbg_buffer_26d0910f3a5bc899: function(arg0) {
      const ret = getObject(arg0).buffer;
      return addHeapObject(ret);
    },
    __wbg_call_389efe28435a9388: function() {
      return handleError(function(arg0, arg1) {
        const ret = getObject(arg0).call(getObject(arg1));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_call_41bedb84c3e5c0c9: function() {
      return handleError(function(arg0, arg1, arg2, arg3, arg4, arg5) {
        const ret = getObject(arg0).call(getObject(arg1), getObject(arg2), getObject(arg3), getObject(arg4), getObject(arg5));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_call_4708e0c13bdc8e95: function() {
      return handleError(function(arg0, arg1, arg2) {
        const ret = getObject(arg0).call(getObject(arg1), getObject(arg2));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_call_812d25f1510c13c8: function() {
      return handleError(function(arg0, arg1, arg2, arg3) {
        const ret = getObject(arg0).call(getObject(arg1), getObject(arg2), getObject(arg3));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_client_new: function(arg0) {
      const ret = Client.__wrap(arg0);
      return addHeapObject(ret);
    },
    __wbg_debug_46a93995fc6f8820: function(arg0, arg1, arg2, arg3) {
      console.debug(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
    },
    __wbg_debug_a4099fa12db6cd61: function(arg0) {
      console.debug(getObject(arg0));
    },
    __wbg_done_57b39ecd9addfe81: function(arg0) {
      const ret = getObject(arg0).done;
      return ret;
    },
    __wbg_entries_58c7934c745daac7: function(arg0) {
      const ret = Object.entries(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_error_794d0ffc9d00d5c3: function(arg0, arg1, arg2, arg3) {
      console.error(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
    },
    __wbg_error_9a7fe3f932034cde: function(arg0) {
      console.error(getObject(arg0));
    },
    __wbg_error_f852e41c69b0bd84: function(arg0, arg1) {
      console.error(getObject(arg0), getObject(arg1));
    },
    __wbg_from_bddd64e7d5ff6941: function(arg0) {
      const ret = Array.from(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_getEntriesByName_02488cff0bc7581c: function(arg0, arg1, arg2, arg3, arg4) {
      var v0 = getCachedStringFromWasm0(arg1, arg2);
      var v1 = getCachedStringFromWasm0(arg3, arg4);
      const ret = getObject(arg0).getEntriesByName(v0, v1);
      return addHeapObject(ret);
    },
    __wbg_getRandomValues_1c61fac11405ffdc: function() {
      return handleError(function(arg0, arg1) {
        globalThis.crypto.getRandomValues(getArrayU8FromWasm0(arg0, arg1));
      }, arguments);
    },
    __wbg_getTime_1e3cd1391c5c3995: function(arg0) {
      const ret = getObject(arg0).getTime();
      return ret;
    },
    __wbg_get_76e04509d1922a04: function(arg0, arg1, arg2) {
      var v0 = getCachedStringFromWasm0(arg1, arg2);
      const ret = getObject(arg0)[v0];
      return isLikeNone(ret) ? 0 : addHeapObject(ret);
    },
    __wbg_get_9b94d73e6221f75c: function(arg0, arg1) {
      const ret = getObject(arg0)[arg1 >>> 0];
      return addHeapObject(ret);
    },
    __wbg_get_b3ed3ad4be2bc8ac: function() {
      return handleError(function(arg0, arg1) {
        const ret = Reflect.get(getObject(arg0), getObject(arg1));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_get_with_ref_key_1dc361bd10053bfe: function(arg0, arg1) {
      const ret = getObject(arg0)[getObject(arg1)];
      return addHeapObject(ret);
    },
    __wbg_has_d4e53238966c12b6: function() {
      return handleError(function(arg0, arg1) {
        const ret = Reflect.has(getObject(arg0), getObject(arg1));
        return ret;
      }, arguments);
    },
    __wbg_info_148d043840582012: function(arg0) {
      console.info(getObject(arg0));
    },
    __wbg_info_9e602cf10c5c690b: function(arg0, arg1, arg2, arg3) {
      console.info(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
    },
    __wbg_instanceof_ArrayBuffer_c367199e2fa2aa04: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof ArrayBuffer;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Array_d9eac779cd191cbc: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Array;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Date_1b9f15b87f10aa4c: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Date;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Error_8573fe0b0b480f46: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Error;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Map_53af74335dec57f4: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Map;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Object_1c6af87502b733ed: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Object;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Promise_0094681e3519d6ec: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Promise;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Uint8Array_9b9075935c74707c: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Uint8Array;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_instanceof_Window_ed49b2db8df90359: function(arg0) {
      let result;
      try {
        result = getObject(arg0) instanceof Window;
      } catch (_) {
        result = false;
      }
      const ret = result;
      return ret;
    },
    __wbg_isArray_d314bb98fcf08331: function(arg0) {
      const ret = Array.isArray(getObject(arg0));
      return ret;
    },
    __wbg_isSafeInteger_bfbc7332a9768d2a: function(arg0) {
      const ret = Number.isSafeInteger(getObject(arg0));
      return ret;
    },
    __wbg_iterator_6ff6560ca1568e55: function() {
      const ret = Symbol.iterator;
      return addHeapObject(ret);
    },
    __wbg_keys_b50a709a76add04e: function(arg0) {
      const ret = Object.keys(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_length_32ed9a279acd054c: function(arg0) {
      const ret = getObject(arg0).length;
      return ret;
    },
    __wbg_length_35a7bace40f36eac: function(arg0) {
      const ret = getObject(arg0).length;
      return ret;
    },
    __wbg_mark_3b530a64b09ba08a: function() {
      return handleError(function(arg0, arg1, arg2) {
        var v0 = getCachedStringFromWasm0(arg1, arg2);
        getObject(arg0).mark(v0);
      }, arguments);
    },
    __wbg_measure_288b48c082eae0fe: function() {
      return handleError(function(arg0, arg1, arg2, arg3, arg4) {
        var v0 = getCachedStringFromWasm0(arg1, arg2);
        var v1 = getCachedStringFromWasm0(arg3, arg4);
        getObject(arg0).measure(v0, v1);
      }, arguments);
    },
    __wbg_message_9ddc4b9a62a7c379: function(arg0) {
      const ret = getObject(arg0).message;
      return addHeapObject(ret);
    },
    __wbg_new_361308b2356cecd0: function() {
      const ret = new Object();
      return addHeapObject(ret);
    },
    __wbg_new_3eb36ae241fe6f44: function() {
      const ret = new Array();
      return addHeapObject(ret);
    },
    __wbg_new_72b49615380db768: function(arg0, arg1) {
      var v0 = getCachedStringFromWasm0(arg0, arg1);
      const ret = new Error(v0);
      return addHeapObject(ret);
    },
    __wbg_new_b5d9e2fb389fef91: function(arg0, arg1) {
      try {
        var state0 = { a: arg0, b: arg1 };
        var cb0 = (arg02, arg12) => {
          const a = state0.a;
          state0.a = 0;
          try {
            return __wasm_bindgen_func_elem_13017(a, state0.b, arg02, arg12);
          } finally {
            state0.a = a;
          }
        };
        const ret = new Promise(cb0);
        return addHeapObject(ret);
      } finally {
        state0.a = state0.b = 0;
      }
    },
    __wbg_new_dca287b076112a51: function() {
      const ret = /* @__PURE__ */ new Map();
      return addHeapObject(ret);
    },
    __wbg_new_dd2b680c8bf6ae29: function(arg0) {
      const ret = new Uint8Array(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_new_from_slice_a3d2629dc1826784: function(arg0, arg1) {
      const ret = new Uint8Array(getArrayU8FromWasm0(arg0, arg1));
      return addHeapObject(ret);
    },
    __wbg_new_no_args_1c7c842f08d00ebb: function(arg0, arg1) {
      var v0 = getCachedStringFromWasm0(arg0, arg1);
      const ret = new Function(v0);
      return addHeapObject(ret);
    },
    __wbg_new_with_length_1763c527b2923202: function(arg0) {
      const ret = new Array(arg0 >>> 0);
      return addHeapObject(ret);
    },
    __wbg_next_3482f54c49e8af19: function() {
      return handleError(function(arg0) {
        const ret = getObject(arg0).next();
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_next_418f80d8f5303233: function(arg0) {
      const ret = getObject(arg0).next;
      return addHeapObject(ret);
    },
    __wbg_now_ebffdf7e580f210d: function(arg0) {
      const ret = getObject(arg0).now();
      return ret;
    },
    __wbg_parse_708461a1feddfb38: function() {
      return handleError(function(arg0, arg1) {
        var v0 = getCachedStringFromWasm0(arg0, arg1);
        const ret = JSON.parse(v0);
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_performance_06f12ba62483475d: function(arg0) {
      const ret = getObject(arg0).performance;
      return isLikeNone(ret) ? 0 : addHeapObject(ret);
    },
    __wbg_prototypesetcall_bdcdcc5842e4d77d: function(arg0, arg1, arg2) {
      Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), getObject(arg2));
    },
    __wbg_push_8ffdcb2063340ba5: function(arg0, arg1) {
      const ret = getObject(arg0).push(getObject(arg1));
      return ret;
    },
    __wbg_queueMicrotask_0aa0a927f78f5d98: function(arg0) {
      const ret = getObject(arg0).queueMicrotask;
      return addHeapObject(ret);
    },
    __wbg_queueMicrotask_5bb536982f78a56f: function(arg0) {
      queueMicrotask(getObject(arg0));
    },
    __wbg_reject_a2176de7f1212be5: function(arg0) {
      const ret = Promise.reject(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_resolve_002c4b7d9d8f6b64: function(arg0) {
      const ret = Promise.resolve(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_run_56500aec144102b2: function() {
      return handleError(function(arg0, arg1) {
        const ret = getObject(arg0).run(getObject(arg1));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_set_1eb0999cf5d27fc8: function(arg0, arg1, arg2) {
      const ret = getObject(arg0).set(getObject(arg1), getObject(arg2));
      return addHeapObject(ret);
    },
    __wbg_set_3f1d0b984ed272ed: function(arg0, arg1, arg2) {
      getObject(arg0)[takeObject(arg1)] = takeObject(arg2);
    },
    __wbg_set_6cb8631f80447a67: function() {
      return handleError(function(arg0, arg1, arg2) {
        const ret = Reflect.set(getObject(arg0), getObject(arg1), getObject(arg2));
        return ret;
      }, arguments);
    },
    __wbg_set_f43e577aea94465b: function(arg0, arg1, arg2) {
      getObject(arg0)[arg1 >>> 0] = takeObject(arg2);
    },
    __wbg_startTime_248495bfbcb427d3: function(arg0) {
      const ret = getObject(arg0).startTime;
      return ret;
    },
    __wbg_static_accessor_GLOBAL_12837167ad935116: function() {
      const ret = typeof global === "undefined" ? null : global;
      return isLikeNone(ret) ? 0 : addHeapObject(ret);
    },
    __wbg_static_accessor_GLOBAL_THIS_e628e89ab3b1c95f: function() {
      const ret = typeof globalThis === "undefined" ? null : globalThis;
      return isLikeNone(ret) ? 0 : addHeapObject(ret);
    },
    __wbg_static_accessor_SELF_a621d3dfbb60d0ce: function() {
      const ret = typeof self === "undefined" ? null : self;
      return isLikeNone(ret) ? 0 : addHeapObject(ret);
    },
    __wbg_static_accessor_WINDOW_f8727f0cf888e0bd: function() {
      const ret = typeof window === "undefined" ? null : window;
      return isLikeNone(ret) ? 0 : addHeapObject(ret);
    },
    __wbg_stringify_8d1cc6ff383e8bae: function() {
      return handleError(function(arg0) {
        const ret = JSON.stringify(getObject(arg0));
        return addHeapObject(ret);
      }, arguments);
    },
    __wbg_table_new: function(arg0) {
      const ret = Table.__wrap(arg0);
      return addHeapObject(ret);
    },
    __wbg_then_0d9fe2c7b1857d32: function(arg0, arg1, arg2) {
      const ret = getObject(arg0).then(getObject(arg1), getObject(arg2));
      return addHeapObject(ret);
    },
    __wbg_then_b9e7b3b5f1a9e1b5: function(arg0, arg1) {
      const ret = getObject(arg0).then(getObject(arg1));
      return addHeapObject(ret);
    },
    __wbg_toString_964ff7fe6eca8362: function(arg0) {
      const ret = getObject(arg0).toString();
      return addHeapObject(ret);
    },
    __wbg_trace_9007714a6fbee374: function(arg0) {
      console.trace(getObject(arg0));
    },
    __wbg_trace_bd16b570941b54fb: function(arg0, arg1, arg2, arg3) {
      console.trace(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
    },
    __wbg_value_0546255b415e96c1: function(arg0) {
      const ret = getObject(arg0).value;
      return addHeapObject(ret);
    },
    __wbg_values_5da93bc719d272cf: function(arg0) {
      const ret = Object.values(getObject(arg0));
      return addHeapObject(ret);
    },
    __wbg_view_new: function(arg0) {
      const ret = View.__wrap(arg0);
      return addHeapObject(ret);
    },
    __wbg_view_unwrap: function(arg0) {
      const ret = View.__unwrap(getObject(arg0));
      return ret;
    },
    __wbg_virtualdataslice_new: function(arg0) {
      const ret = VirtualDataSlice.__wrap(arg0);
      return addHeapObject(ret);
    },
    __wbg_warn_a40b971467b219c7: function(arg0, arg1, arg2, arg3) {
      console.warn(getObject(arg0), getObject(arg1), getObject(arg2), getObject(arg3));
    },
    __wbg_warn_f7ae1b2e66ccb930: function(arg0) {
      console.warn(getObject(arg0));
    },
    __wbindgen_cast_0000000000000001: function(arg0, arg1) {
      const ret = makeClosure(arg0, arg1, wasm.__wasm_bindgen_func_elem_1688, __wasm_bindgen_func_elem_2057);
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000002: function(arg0, arg1) {
      const ret = makeClosure(arg0, arg1, wasm.__wasm_bindgen_func_elem_1688, __wasm_bindgen_func_elem_2058);
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000003: function(arg0, arg1) {
      const ret = makeMutClosure(arg0, arg1, wasm.__wasm_bindgen_func_elem_4639, __wasm_bindgen_func_elem_4641);
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000004: function(arg0) {
      const ret = arg0;
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000005: function(arg0) {
      const ret = arg0;
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000006: function(arg0, arg1) {
      var v0 = getCachedStringFromWasm0(arg0, arg1);
      const ret = v0;
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000007: function(arg0, arg1) {
      const ret = getArrayF32FromWasm0(arg0, arg1);
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000008: function(arg0, arg1) {
      const ret = getArrayF64FromWasm0(arg0, arg1);
      return addHeapObject(ret);
    },
    __wbindgen_cast_0000000000000009: function(arg0, arg1) {
      const ret = getArrayI32FromWasm0(arg0, arg1);
      return addHeapObject(ret);
    },
    __wbindgen_cast_000000000000000a: function(arg0, arg1) {
      const ret = getArrayU32FromWasm0(arg0, arg1);
      return addHeapObject(ret);
    },
    __wbindgen_cast_000000000000000b: function(arg0, arg1) {
      const ret = getArrayU8FromWasm0(arg0, arg1);
      return addHeapObject(ret);
    },
    __wbindgen_cast_000000000000000c: function(arg0) {
      const ret = BigInt.asUintN(64, arg0);
      return addHeapObject(ret);
    },
    __wbindgen_cast_000000000000000d: function(arg0, arg1) {
      var v0 = getArrayJsValueFromWasm0(arg0, arg1).slice();
      wasm.__wbindgen_export4(arg0, arg1 * 4, 4);
      const ret = v0;
      return addHeapObject(ret);
    },
    __wbindgen_cast_000000000000000e: function(arg0, arg1) {
      var v0 = getArrayU8FromWasm0(arg0, arg1).slice();
      wasm.__wbindgen_export4(arg0, arg1 * 1, 1);
      const ret = v0;
      return addHeapObject(ret);
    },
    __wbindgen_object_clone_ref: function(arg0) {
      const ret = getObject(arg0);
      return addHeapObject(ret);
    },
    __wbindgen_object_drop_ref: function(arg0) {
      takeObject(arg0);
    }
  };
  return {
    __proto__: null,
    "./perspective-js.wasm_bg.js": import0
  };
}
function __wasm_bindgen_func_elem_2058(arg0, arg1) {
  wasm.__wasm_bindgen_func_elem_2058(arg0, arg1);
}
function __wasm_bindgen_func_elem_2057(arg0, arg1) {
  const ret = wasm.__wasm_bindgen_func_elem_2057(arg0, arg1);
  return takeObject(ret);
}
function __wasm_bindgen_func_elem_4641(arg0, arg1, arg2) {
  wasm.__wasm_bindgen_func_elem_4641(arg0, arg1, addHeapObject(arg2));
}
function __wasm_bindgen_func_elem_13017(arg0, arg1, arg2, arg3) {
  wasm.__wasm_bindgen_func_elem_13017(arg0, arg1, addHeapObject(arg2), addHeapObject(arg3));
}
var ClientFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_client_free(ptr >>> 0, 1));
var GenericSQLVirtualServerModelFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_genericsqlvirtualservermodel_free(ptr >>> 0, 1));
var ProxySessionFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_proxysession_free(ptr >>> 0, 1));
var TableFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_table_free(ptr >>> 0, 1));
var ViewFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_view_free(ptr >>> 0, 1));
var VirtualDataSliceFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_virtualdataslice_free(ptr >>> 0, 1));
var VirtualServerFinalization = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((ptr) => wasm.__wbg_virtualserver_free(ptr >>> 0, 1));
function addHeapObject(obj) {
  if (heap_next === heap.length) heap.push(heap.length + 1);
  const idx = heap_next;
  heap_next = heap[idx];
  heap[idx] = obj;
  return idx;
}
function _assertClass(instance, klass) {
  if (!(instance instanceof klass)) {
    throw new Error(`expected instance of ${klass.name}`);
  }
}
function addBorrowedObject(obj) {
  if (stack_pointer == 1) throw new Error("out of js stack");
  heap[--stack_pointer] = obj;
  return stack_pointer;
}
var CLOSURE_DTORS = typeof FinalizationRegistry === "undefined" ? { register: () => {
}, unregister: () => {
} } : new FinalizationRegistry((state) => state.dtor(state.a, state.b));
function debugString(val) {
  const type = typeof val;
  if (type == "number" || type == "boolean" || val == null) {
    return `${val}`;
  }
  if (type == "string") {
    return `"${val}"`;
  }
  if (type == "symbol") {
    const description = val.description;
    if (description == null) {
      return "Symbol";
    } else {
      return `Symbol(${description})`;
    }
  }
  if (type == "function") {
    const name = val.name;
    if (typeof name == "string" && name.length > 0) {
      return `Function(${name})`;
    } else {
      return "Function";
    }
  }
  if (Array.isArray(val)) {
    const length = val.length;
    let debug = "[";
    if (length > 0) {
      debug += debugString(val[0]);
    }
    for (let i = 1; i < length; i++) {
      debug += ", " + debugString(val[i]);
    }
    debug += "]";
    return debug;
  }
  const builtInMatches = /\[object ([^\]]+)\]/.exec(toString.call(val));
  let className;
  if (builtInMatches && builtInMatches.length > 1) {
    className = builtInMatches[1];
  } else {
    return toString.call(val);
  }
  if (className == "Object") {
    try {
      return "Object(" + JSON.stringify(val) + ")";
    } catch (_) {
      return "Object";
    }
  }
  if (val instanceof Error) {
    return `${val.name}: ${val.message}
${val.stack}`;
  }
  return className;
}
function dropObject(idx) {
  if (idx < 132) return;
  heap[idx] = heap_next;
  heap_next = idx;
}
function getArrayF32FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}
function getArrayF64FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}
function getArrayI32FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getInt32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}
function getArrayJsValueFromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  const mem = getDataViewMemory0();
  const result = [];
  for (let i = ptr; i < ptr + 4 * len; i += 4) {
    result.push(takeObject(mem.getUint32(i, true)));
  }
  return result;
}
function getArrayU32FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}
function getArrayU8FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}
function getCachedStringFromWasm0(ptr, len) {
  if (ptr === 0) {
    return getObject(len);
  } else {
    return getStringFromWasm0(ptr, len);
  }
}
var cachedDataViewMemory0 = null;
function getDataViewMemory0() {
  if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || cachedDataViewMemory0.buffer.detached === void 0 && cachedDataViewMemory0.buffer !== wasm.memory.buffer) {
    cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
  }
  return cachedDataViewMemory0;
}
var cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
  if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
    cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
  }
  return cachedFloat32ArrayMemory0;
}
var cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
  if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
    cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
  }
  return cachedFloat64ArrayMemory0;
}
var cachedInt32ArrayMemory0 = null;
function getInt32ArrayMemory0() {
  if (cachedInt32ArrayMemory0 === null || cachedInt32ArrayMemory0.byteLength === 0) {
    cachedInt32ArrayMemory0 = new Int32Array(wasm.memory.buffer);
  }
  return cachedInt32ArrayMemory0;
}
function getStringFromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return decodeText(ptr, len);
}
var cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
  if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
    cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
  }
  return cachedUint32ArrayMemory0;
}
var cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
  if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
    cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
  }
  return cachedUint8ArrayMemory0;
}
function getObject(idx) {
  return heap[idx];
}
function handleError(f, args) {
  try {
    return f.apply(this, args);
  } catch (e) {
    wasm.__wbindgen_export3(addHeapObject(e));
  }
}
var heap = new Array(128).fill(void 0);
heap.push(void 0, null, true, false);
var heap_next = heap.length;
function isLikeNone(x) {
  return x === void 0 || x === null;
}
function makeClosure(arg0, arg1, dtor, f) {
  const state = { a: arg0, b: arg1, cnt: 1, dtor };
  const real = (...args) => {
    state.cnt++;
    try {
      return f(state.a, state.b, ...args);
    } finally {
      real._wbg_cb_unref();
    }
  };
  real._wbg_cb_unref = () => {
    if (--state.cnt === 0) {
      state.dtor(state.a, state.b);
      state.a = 0;
      CLOSURE_DTORS.unregister(state);
    }
  };
  CLOSURE_DTORS.register(real, state, state);
  return real;
}
function makeMutClosure(arg0, arg1, dtor, f) {
  const state = { a: arg0, b: arg1, cnt: 1, dtor };
  const real = (...args) => {
    state.cnt++;
    const a = state.a;
    state.a = 0;
    try {
      return f(a, state.b, ...args);
    } finally {
      state.a = a;
      real._wbg_cb_unref();
    }
  };
  real._wbg_cb_unref = () => {
    if (--state.cnt === 0) {
      state.dtor(state.a, state.b);
      state.a = 0;
      CLOSURE_DTORS.unregister(state);
    }
  };
  CLOSURE_DTORS.register(real, state, state);
  return real;
}
function passArray8ToWasm0(arg, malloc) {
  const ptr = malloc(arg.length * 1, 1) >>> 0;
  getUint8ArrayMemory0().set(arg, ptr / 1);
  WASM_VECTOR_LEN = arg.length;
  return ptr;
}
function passStringToWasm0(arg, malloc, realloc) {
  if (realloc === void 0) {
    const buf = cachedTextEncoder.encode(arg);
    const ptr2 = malloc(buf.length, 1) >>> 0;
    getUint8ArrayMemory0().subarray(ptr2, ptr2 + buf.length).set(buf);
    WASM_VECTOR_LEN = buf.length;
    return ptr2;
  }
  let len = arg.length;
  let ptr = malloc(len, 1) >>> 0;
  const mem = getUint8ArrayMemory0();
  let offset = 0;
  for (; offset < len; offset++) {
    const code = arg.charCodeAt(offset);
    if (code > 127) break;
    mem[ptr + offset] = code;
  }
  if (offset !== len) {
    if (offset !== 0) {
      arg = arg.slice(offset);
    }
    ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
    const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
    const ret = cachedTextEncoder.encodeInto(arg, view);
    offset += ret.written;
    ptr = realloc(ptr, len, offset, 1) >>> 0;
  }
  WASM_VECTOR_LEN = offset;
  return ptr;
}
var stack_pointer = 128;
function takeObject(idx) {
  const ret = getObject(idx);
  dropObject(idx);
  return ret;
}
var cachedTextDecoder = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });
cachedTextDecoder.decode();
var MAX_SAFARI_DECODE_BYTES = 2146435072;
var numBytesDecoded = 0;
function decodeText(ptr, len) {
  numBytesDecoded += len;
  if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
    cachedTextDecoder = new TextDecoder("utf-8", { ignoreBOM: true, fatal: true });
    cachedTextDecoder.decode();
    numBytesDecoded = len;
  }
  return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}
var cachedTextEncoder = new TextEncoder();
var WASM_VECTOR_LEN = 0;
var wasmModule;
var wasm;
function __wbg_finalize_init(instance, module) {
  wasm = instance.exports;
  wasmModule = module;
  cachedDataViewMemory0 = null;
  cachedFloat32ArrayMemory0 = null;
  cachedFloat64ArrayMemory0 = null;
  cachedInt32ArrayMemory0 = null;
  cachedUint32ArrayMemory0 = null;
  cachedUint8ArrayMemory0 = null;
  return wasm;
}
async function __wbg_load(module, imports) {
  if (typeof Response === "function" && module instanceof Response) {
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        return await WebAssembly.instantiateStreaming(module, imports);
      } catch (e) {
        const validResponse = module.ok && expectedResponseType(module.type);
        if (validResponse && module.headers.get("Content-Type") !== "application/wasm") {
          console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);
        } else {
          throw e;
        }
      }
    }
    const bytes = await module.arrayBuffer();
    return await WebAssembly.instantiate(bytes, imports);
  } else {
    const instance = await WebAssembly.instantiate(module, imports);
    if (instance instanceof WebAssembly.Instance) {
      return { instance, module };
    } else {
      return instance;
    }
  }
  function expectedResponseType(type) {
    switch (type) {
      case "basic":
      case "cors":
      case "default":
        return true;
    }
    return false;
  }
}
function initSync(module) {
  if (wasm !== void 0) return wasm;
  if (module !== void 0) {
    if (Object.getPrototypeOf(module) === Object.prototype) {
      ({ module } = module);
    } else {
      console.warn("using deprecated parameters for `initSync()`; pass a single object instead");
    }
  }
  const imports = __wbg_get_imports();
  if (!(module instanceof WebAssembly.Module)) {
    module = new WebAssembly.Module(module);
  }
  const instance = new WebAssembly.Instance(module, imports);
  return __wbg_finalize_init(instance, module);
}
async function __wbg_init(module_or_path) {
  if (wasm !== void 0) return wasm;
  if (module_or_path !== void 0) {
    if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
      ({ module_or_path } = module_or_path);
    } else {
      console.warn("using deprecated parameters for the initialization function; pass a single object instead");
    }
  }
  const imports = __wbg_get_imports();
  if (typeof module_or_path === "string" || typeof Request === "function" && module_or_path instanceof Request || typeof URL === "function" && module_or_path instanceof URL) {
    module_or_path = fetch(module_or_path);
  }
  const { instance, module } = await __wbg_load(await module_or_path, imports);
  return __wbg_finalize_init(instance, module);
}

// src/ts/wasm/decompress.ts
import { extract } from "pro_self_extracting_wasm";
if (typeof WebAssembly === "undefined") {
  throw new Error("WebAssembly not supported.");
}
async function load_wasm_stage_0(wasm2) {
  if (wasm2 instanceof Function) {
    wasm2 = await wasm2();
  }
  try {
    return await extract(wasm2);
  } catch (e) {
    console.warn("Stage 0 wasm loading failed, skipping");
    return new Uint8Array(wasm2);
  }
}

// src/ts/wasm/features.ts
var MEMORY64_PROBE = new Uint8Array([
  0,
  97,
  115,
  109,
  1,
  0,
  0,
  0,
  5,
  3,
  1,
  4,
  1
]);
var MEMORY64_SUPPORTED;
function host_supports_memory64() {
  if (MEMORY64_SUPPORTED === void 0) {
    MEMORY64_SUPPORTED = WebAssembly.validate(MEMORY64_PROBE);
  }
  return MEMORY64_SUPPORTED;
}

// src/ts/wasm/engine.ts
var AsyncLock = class {
  tail = Promise.resolve();
  run(fn) {
    const result = this.tail.then(fn, fn);
    this.tail = result.then(
      () => void 0,
      () => void 0
    );
    return result;
  }
};
async function residency_safepoint(mod, lock, server) {
  const safepoint = mod.psp_residency_safepoint;
  if (safepoint) {
    await lock.run(() => safepoint(server));
  }
}
var PerspectiveServer = class {
  clients;
  server;
  module;
  on_poll_request;
  lock;
  constructor(module, options) {
    this.clients = /* @__PURE__ */ new Map();
    this.module = module;
    this.on_poll_request = options?.on_poll_request;
    this.lock = new AsyncLock();
    this.server = module._psp_new_server(
      !!options?.on_poll_request ? 1 : 0
    );
  }
  /**
   * Helper function to create server emitter/receiver pairs
   */
  make_session(callback) {
    const client_id = this.module._psp_new_session(this.server);
    this.clients.set(client_id, callback);
    return new PerspectiveSession(
      this.module,
      this.server,
      client_id,
      this.clients,
      this.lock,
      this.on_poll_request && (() => this.on_poll_request(this))
    );
  }
  async poll() {
    const polled = await this.lock.run(
      () => this.module._psp_poll(this.server)
    );
    await decode_api_responses(
      this.module,
      polled,
      async (msg) => {
        await this.clients.get(msg.client_id)(msg.data);
      }
    );
    await residency_safepoint(this.module, this.lock, this.server);
  }
  delete() {
    this.module._psp_delete_server(this.server);
  }
};
var PerspectiveSession = class {
  constructor(mod, server, client_id, client_map, lock, on_poll_request) {
    this.mod = mod;
    this.server = server;
    this.client_id = client_id;
    this.client_map = client_map;
    this.lock = lock;
    this.on_poll_request = on_poll_request;
  }
  async handle_request(view) {
    const ptr = await convert_typed_array_to_pointer(
      this.mod,
      view,
      async (viewPtr) => {
        const len = this.mod._psp_is_memory64() ? BigInt(view.byteLength) : view.byteLength;
        return this.lock.run(
          () => this.mod._psp_handle_request(
            this.server,
            this.client_id,
            viewPtr,
            len
          )
        );
      }
    );
    await decode_api_responses(this.mod, ptr, async (msg) => {
      await this.client_map.get(msg.client_id)(msg.data);
    });
    if (this.on_poll_request) {
      await this.on_poll_request();
    } else {
      await this.poll();
    }
    await residency_safepoint(this.mod, this.lock, this.server);
  }
  async poll() {
    const polled = await this.lock.run(
      () => this.mod._psp_poll(this.server)
    );
    await decode_api_responses(
      this.mod,
      polled,
      async (msg) => {
        if (msg.client_id === 0) {
          await this.client_map.get(this.client_id)(msg.data);
        } else {
          await this.client_map.get(msg.client_id)(msg.data);
        }
      }
    );
  }
  close() {
    this.mod._psp_close_session(this.server, this.client_id);
  }
};
async function convert_typed_array_to_pointer(core, array, callback) {
  const is_64 = core._psp_is_memory64();
  const ptr = core._psp_alloc(
    is_64 ? BigInt(array.byteLength) : array.byteLength
  );
  const addr = is_64 ? Number(ptr) : Number(ptr) >>> 0;
  core.HEAPU8.set(array, addr);
  const msg = await callback(ptr);
  core._psp_free(ptr);
  return msg;
}
async function decode_api_responses(core, ptr, callback) {
  const is_64 = core._psp_is_memory64();
  const response_ptr = is_64 ? Number(ptr) : Number(ptr) >>> 0;
  const response = new DataView(
    core.HEAPU8.buffer,
    response_ptr,
    is_64 ? 12 : 8
  );
  const num_msgs = response.getUint32(0, true);
  const msgs_ptr = Number(
    is_64 ? response.getBigInt64(4, true) : response.getUint32(4, true)
  );
  const messages = new DataView(
    core.HEAPU8.buffer,
    msgs_ptr,
    num_msgs * (is_64 ? 16 : 12)
  );
  const free = (x) => core._psp_free(is_64 ? BigInt(x) : x);
  const descriptors = [];
  for (let i = 0; i < num_msgs; i++) {
    descriptors.push(
      is_64 ? [
        Number(messages.getBigInt64(i * 16, true)),
        messages.getInt32(i * 16 + 8, true),
        messages.getInt32(i * 16 + 12, true)
      ] : [
        messages.getUint32(i * 12, true),
        messages.getUint32(i * 12 + 4, true),
        messages.getInt32(i * 12 + 8, true)
      ]
    );
  }
  try {
    for (const [data_ptr, data_len, client_id] of descriptors) {
      const data = new Uint8Array(core.HEAPU8.buffer, data_ptr, data_len);
      await callback({ client_id, data });
    }
  } finally {
    for (const [data_ptr] of descriptors) {
      free(data_ptr);
    }
    free(msgs_ptr);
    free(response_ptr);
  }
}

// src/ts/wasm/perspective-server.poly.ts
var out = console.log.bind(console);
var err = console.error.bind(console);
var UTF8Decoder = new TextDecoder("utf8");
var printCharBuffers = [null, [], []];
function UTF8ArrayToString(heapOrArray, idx = 0, maxBytesToRead = NaN) {
  var endIdx = idx + maxBytesToRead;
  var endPtr = idx;
  while (heapOrArray[endPtr] && !(endPtr >= endIdx)) ++endPtr;
  return UTF8Decoder.decode(
    heapOrArray instanceof Uint8Array ? heapOrArray.subarray(idx, endPtr) : new Uint8Array(heapOrArray.slice(idx, endPtr))
  );
}
function printChar(stream, curr) {
  var buffer = printCharBuffers[stream];
  if (curr === 0 || curr === 10) {
    (stream === 1 ? out : err)(UTF8ArrayToString(buffer, 0));
    buffer.length = 0;
  } else {
    buffer.push(curr);
  }
}
async function perspective_server_poly_default(obj) {
  let psp_module;
  let is_memory64 = false;
  let wasm_memory;
  const heap2 = () => new Uint8Array(wasm_memory.buffer);
  const toAddr = (p) => is_memory64 ? Number(p) : p >>> 0;
  function readCString(p) {
    const addr = toAddr(p);
    const h = heap2();
    let end = addr;
    while (h[end]) ++end;
    return UTF8Decoder.decode(h.subarray(addr, end));
  }
  const disk_helpers = { heap: heap2, toAddr, readCString };
  const environ_entries = Object.entries(obj.env ?? {}).filter(([, value]) => typeof value === "string").map(([key, value]) => new TextEncoder().encode(`${key}=${value}\0`));
  function makeOpfsBridge() {
    async function opfsOpenFile(name, create) {
      const parts = name.split("/").filter((s) => s.length > 0);
      let dir = await navigator.storage.getDirectory();
      for (let i = 0; i < parts.length - 1; i++) {
        dir = await dir.getDirectoryHandle(parts[i], { create });
      }
      return await dir.getFileHandle(parts[parts.length - 1], { create });
    }
    const handles = /* @__PURE__ */ new Map();
    return {
      async ensureOpen(name) {
        if (handles.has(name)) {
          return;
        }
        const fh = await opfsOpenFile(name, true);
        const ah = await fh.createSyncAccessHandle();
        handles.set(name, ah);
      },
      store(namePtr, dataPtr, len) {
        try {
          const ah = handles.get(readCString(namePtr));
          if (!ah) {
            return -1;
          }
          ah.truncate(len);
          if (len > 0) {
            const addr = toAddr(dataPtr);
            ah.write(heap2().subarray(addr, addr + len), { at: 0 });
          }
          ah.flush();
          return len;
        } catch (e) {
          err("psp_opfs_store failed", e);
          return -1;
        }
      },
      load(namePtr, dataPtr, len) {
        try {
          if (len <= 0) {
            return 0;
          }
          const ah = handles.get(readCString(namePtr));
          if (!ah) {
            return 0;
          }
          const addr = toAddr(dataPtr);
          return ah.read(heap2().subarray(addr, addr + len), {
            at: 0
          });
        } catch (e) {
          return 0;
        }
      },
      remove(namePtr) {
        try {
          const name = readCString(namePtr);
          const ah = handles.get(name);
          if (ah) {
            try {
              ah.close();
            } catch (e) {
            }
            handles.delete(name);
          }
          void (async () => {
            try {
              const parts = name.split("/").filter((s) => s.length > 0);
              let dir = await navigator.storage.getDirectory();
              for (let i = 0; i < parts.length - 1; i++) {
                dir = await dir.getDirectoryHandle(parts[i], {
                  create: false
                });
              }
              await dir.removeEntry(parts[parts.length - 1]);
            } catch (e) {
            }
          })();
        } catch (e) {
        }
      }
    };
  }
  const disk = obj.make_disk_bridge ? obj.make_disk_bridge(disk_helpers) : makeOpfsBridge();
  const opfs_imports = {
    psp_opfs_store: disk.store,
    psp_opfs_load: disk.load,
    psp_opfs_remove: disk.remove
  };
  const module = {
    HaveOffsetConverter() {
      console.error("HaveOffsetConverter");
    },
    __syscall_ftruncate64(...args) {
      console.error("__syscall_frtuncate64", args);
    },
    __syscall_getdents64(...args) {
      console.error("__syscall_frtuncate64", args);
    },
    __syscall_unlinkat(...args) {
      console.error("__syscall_frtuncate64", args);
    },
    __throw_exception_with_stack_trace(ex) {
      const e = new WebAssembly.Exception(
        psp_module.__cpp_exception,
        [ex],
        {
          traceStack: true
        }
      );
      e.message = "Unexpected internal error";
      throw e;
    },
    clock_time_get(clk_id, ignored_precision, ptime) {
      if (is_memory64) {
        ptime = ptime;
        ptime = Number(ptime);
        if (!(clk_id == 0 || clk_id == 1 || clk_id == 2 || clk_id == 3)) {
          return 28;
        }
        var now;
        if (clk_id === 0) {
          now = Date.now();
        } else {
          now = performance.now();
        }
        const nsec2 = Math.round(now * 1e3 * 1e3);
        const HEAP64 = new BigInt64Array(wasm_memory.buffer);
        HEAP64[ptime / 8] = BigInt(nsec2);
        return 0;
      } else {
        ptime = ptime;
        ptime >>>= 0;
        if (!(clk_id == 0 || clk_id == 1 || clk_id == 2 || clk_id == 3)) {
          return 28;
        }
        var now;
        if (clk_id === 0) {
          now = Date.now();
        } else {
          now = performance.now();
        }
        var nsec = Math.round(now * 1e6);
        const HEAP64 = new BigInt64Array(wasm_memory.buffer);
        HEAP64[ptime >>> 3] = BigInt(nsec);
        return 0;
      }
    },
    emscripten_asm_const_int(...args) {
      return 0;
    },
    emscripten_notify_memory_growth(memoryIndex) {
      if (is_memory64) {
        memoryIndex = Number(memoryIndex);
      } else {
        memoryIndex = memoryIndex;
        memoryIndex >>>= 0;
      }
      if (memoryIndex != 0) {
        console.error("abort");
      }
    },
    environ_get(environ, environ_buf) {
      const view = new DataView(wasm_memory.buffer);
      let entry = toAddr(environ);
      let cursor = toAddr(environ_buf);
      for (const bytes of environ_entries) {
        if (is_memory64) {
          view.setBigUint64(entry, BigInt(cursor), true);
          entry += 8;
        } else {
          view.setUint32(entry, cursor, true);
          entry += 4;
        }
        heap2().set(bytes, cursor);
        cursor += bytes.length;
      }
      return 0;
    },
    environ_sizes_get(environ_count, environ_buf_size) {
      const view = new DataView(wasm_memory.buffer);
      const total = environ_entries.reduce((n, x2) => n + x2.length, 0);
      if (is_memory64) {
        view.setBigUint64(
          toAddr(environ_count),
          BigInt(environ_entries.length),
          true
        );
        view.setBigUint64(
          toAddr(environ_buf_size),
          BigInt(total),
          true
        );
      } else {
        view.setUint32(
          toAddr(environ_count),
          environ_entries.length,
          true
        );
        view.setUint32(toAddr(environ_buf_size), total, true);
      }
      return 0;
    },
    fd_close(...args) {
      console.error("fd_close", args);
      return 0;
    },
    fd_read(...args) {
      console.error("fd_read", args);
      return 0;
    },
    fd_seek(...args) {
      console.error("fs_seek", args);
      return 0;
    },
    fd_write(fd, iov, iovcnt, pnum) {
      const HEAPU8 = new Uint8Array(wasm_memory.buffer);
      if (!is_memory64) {
        iov = iov;
        iovcnt = iovcnt;
        pnum = pnum;
        iov >>>= 0;
        iovcnt >>>= 0;
        pnum >>>= 0;
        let num = 0;
        const HEAPU32 = new Uint32Array(wasm_memory.buffer);
        for (let i = 0; i < iovcnt; i++) {
          let ptr = HEAPU32[iov >>> 2 >>> 0];
          let len = HEAPU32[iov + 4 >>> 2 >>> 0];
          iov += 8;
          for (let j = 0; j < len; j++) {
            printChar(fd, HEAPU8[ptr + j >>> 0]);
          }
          num += len;
        }
        HEAPU32[pnum >>> 2 >>> 0] = num;
        return 0;
      } else {
        iov = Number(iov);
        iovcnt = Number(iovcnt);
        pnum = Number(pnum);
        let num = 0;
        const HEAPU64 = new BigUint64Array(wasm_memory.buffer);
        for (let i = 0; i < iovcnt; i++) {
          let ptr = Number(HEAPU64[iov / 8]);
          let len = Number(HEAPU64[(iov + 8) / 8]);
          iov += 16;
          for (let j = 0; j < len; j++) {
            printChar(fd, HEAPU8[ptr + j]);
          }
          num += len;
        }
        HEAPU64[pnum / 8] = BigInt(num);
        return 0;
      }
    },
    proc_exit(e) {
      console.error("proc_exit", e);
      return 0;
    },
    ...opfs_imports
  };
  const x = await obj.instantiateWasm(
    { env: module, wasi_snapshot_preview1: module },
    (instance) => {
      psp_module = instance.exports;
      is_memory64 = !!psp_module.psp_is_memory64();
      wasm_memory = instance.exports.memory;
      psp_module._initialize();
    }
  );
  const extensions = {};
  for (const [name, func] of Object.entries(x)) {
    extensions[`_${name}`] = func;
  }
  const psp_residency_safepoint = async (server) => {
    const mod = psp_module;
    if (!mod.psp_residency_prepare) {
      return;
    }
    const n = Number(mod.psp_residency_prepare(server));
    for (let i = 0; i < n; i++) {
      const index = is_memory64 ? BigInt(i) : i;
      const fname = readCString(
        mod.psp_residency_victim_fname(server, index)
      );
      if (fname) {
        await disk.ensureOpen(fname);
      }
    }
    mod.psp_residency_commit(server);
  };
  return {
    ...x,
    ...extensions,
    psp_residency_safepoint,
    get HEAPU8() {
      return new Uint8Array(wasm_memory.buffer);
    }
  };
}

// src/ts/wasm/emscripten_api.ts
async function compile_perspective(wasmBinary, opts) {
  const module = await perspective_server_poly_default({
    locateFile(x) {
      return x;
    },
    make_disk_bridge: opts?.make_disk_bridge,
    env: opts?.env,
    instantiateWasm: async (imports, receive) => {
      imports["env"] = {
        ...imports["env"],
        psp_stack_trace() {
          const str = Error().stack || "";
          const textEncoder = new TextEncoder();
          const bytes = textEncoder.encode(str);
          const ptr = module._psp_alloc(
            module._psp_is_memory64() ? BigInt(bytes.byteLength + 1) : bytes.byteLength + 1
          );
          module.HEAPU8.set(bytes, Number(ptr));
          module.HEAPU8[Number(ptr) + bytes.byteLength] = 0;
          return ptr;
        },
        psp_heap_size() {
          if (module._psp_is_memory64()) {
            return BigInt(module.HEAPU8.buffer.byteLength);
          } else {
            return module.HEAPU8.buffer.byteLength;
          }
        }
      };
      const webasm = await WebAssembly.instantiate(wasmBinary, imports);
      receive(webasm.instance);
      return webasm.instance.exports;
    }
  });
  return module;
}

// src/ts/websocket.ts
function invert_promise() {
  let sender = void 0, reject = void 0;
  let receiver = new Promise((x, u) => {
    sender = x;
    reject = u;
  });
  return [sender, receiver, reject];
}
async function websocket(WebSocket2, Client2, url2, options) {
  let client, ws;
  async function connect() {
    if (ws?.readyState === WebSocket2.CONNECTING || ws?.readyState === WebSocket2.OPEN) {
      console.warn(`Already connected ${ws.readyState}`);
      return;
    }
    let [sender, receiver, reject] = invert_promise();
    ws = new WebSocket2(url2, options);
    ws.onopen = sender;
    ws.binaryType = "arraybuffer";
    ws.onerror = (event) => {
      const msg = event.message || "Generic Websocket Error";
      client.handle_error(msg, connect);
      reject(msg);
    };
    ws.onclose = (event) => {
      const msg = `WebSocket closed ${event.code}`;
      client.handle_error(msg, connect);
      reject(msg);
    };
    ws.onmessage = (event) => {
      client.handle_response(event.data);
    };
    await receiver;
  }
  async function send_message(proto) {
    if (ws.readyState === WebSocket2.CLOSING || ws.readyState === WebSocket2.CLOSED) {
      const msg = `WebSocket transport error (${ws.readyState})`;
      client.handle_error(msg, connect);
      throw new Error(msg);
    } else if (ws.readyState === WebSocket2.CONNECTING) {
      const msg = `WebSocket message dropped (${ws.readyState})`;
      throw new Error(msg);
    } else {
      const buffer = proto.slice().buffer;
      ws.send(buffer);
    }
  }
  async function on_close() {
    console.debug("Closing WebSocket");
    ws.close();
  }
  client = new Client2(send_message, on_close);
  await connect();
  return client;
}

// src/ts/virtual_server.ts
function createMessageHandler(mod, handler) {
  let virtualServer;
  async function postMessage(port, msg) {
    if (msg.data.cmd === "init") {
      try {
        virtualServer = new mod.VirtualServer(handler);
        if (msg.data.id !== void 0) {
          port.postMessage({ id: msg.data.id });
        } else {
          port.postMessage(null);
        }
      } catch (error) {
        console.error("Error initializing worker:", error);
        throw error;
      }
    } else {
      try {
        const requestBytes = new Uint8Array(msg.data);
        const responseBytes = await virtualServer.handleRequest(requestBytes);
        const buffer = responseBytes.slice().buffer;
        port.postMessage(buffer, { transfer: [buffer] });
      } catch (error) {
        console.error("Error handling request in worker:", error);
        throw error;
      }
    }
  }
  const channel = new MessageChannel();
  channel.port1.onmessage = (message) => {
    postMessage(channel.port1, message);
  };
  return channel.port2;
}

// src/ts/perspective.node.ts
var __dirname = path.dirname(url.fileURLToPath(import.meta.url));
var { resolve } = createRequire(import.meta.url);
if (!globalThis.crypto) {
  globalThis.crypto = webcrypto;
}
var uncompressed_client_wasm = await fs.readFile(path.join(__dirname, "../../dist/wasm/perspective-js.wasm")).then((buffer) => load_wasm_stage_0(buffer.buffer));
await __wbg_init({ module_or_path: uncompressed_client_wasm });
function make_node_disk_bridge({
  heap: heap2,
  toAddr,
  readCString
}) {
  const root = path.join(os.tmpdir(), `perspective-${process.pid}`);
  const resolve_path = (name) => {
    const p = path.join(root, name);
    if (!p.startsWith(root)) {
      throw new Error(`refusing disk path outside root: ${name}`);
    }
    return p;
  };
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      rmSync(root, { recursive: true, force: true });
    } catch (e) {
    }
  };
  process.on("exit", cleanup);
  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  return {
    // node:fs is synchronous — nothing to pre-open between safepoint phases.
    async ensureOpen(_name) {
    },
    store(namePtr, dataPtr, len) {
      try {
        const p = resolve_path(readCString(namePtr));
        mkdirSync(path.dirname(p), { recursive: true });
        const fd = openSync(p, "w");
        try {
          if (len > 0) {
            const addr = toAddr(dataPtr);
            const view = heap2().subarray(addr, addr + len);
            let off = 0;
            while (off < len) {
              off += writeSync(fd, view, off, len - off, off);
            }
          }
        } finally {
          closeSync(fd);
        }
        return len;
      } catch (e) {
        console.error("node disk store failed", e);
        return -1;
      }
    },
    load(namePtr, dataPtr, len) {
      try {
        if (len <= 0) return 0;
        let fd;
        try {
          fd = openSync(resolve_path(readCString(namePtr)), "r");
        } catch (e) {
          return 0;
        }
        try {
          const addr = toAddr(dataPtr);
          const view = heap2().subarray(addr, addr + len);
          let off = 0;
          let n;
          while (off < len && (n = readSync(fd, view, off, len - off, off)) > 0) {
            off += n;
          }
          return off;
        } finally {
          closeSync(fd);
        }
      } catch (e) {
        return 0;
      }
    },
    remove(namePtr) {
      try {
        unlinkSync(resolve_path(readCString(namePtr)));
      } catch (e) {
      }
    }
  };
}
async function compile_server_module(wasm_path) {
  const buffer = await fs.readFile(wasm_path);
  const bytes = await load_wasm_stage_0(buffer.buffer);
  return await compile_perspective(bytes.buffer, {
    make_disk_bridge: make_node_disk_bridge,
    env: process.env
  });
}
async function load_server_module() {
  if (host_supports_memory64()) {
    let wasm_path;
    try {
      wasm_path = resolve(
        "@perspective-dev/server/dist/wasm/perspective-server.memory64.wasm"
      );
    } catch (e) {
      wasm_path = void 0;
    }
    if (wasm_path !== void 0) {
      try {
        return await compile_server_module(wasm_path);
      } catch (e) {
        console.warn(
          "Memory64 perspective server wasm failed to load, falling back to wasm32",
          e
        );
      }
    }
  }
  return await compile_server_module(
    resolve("@perspective-dev/server/dist/wasm/perspective-server.wasm")
  );
}
var SYNC_MODULE = await load_server_module();
var SYNC_CLIENT;
var SYNC_SERVER = new PerspectiveServer(SYNC_MODULE);
var SYNC_SESSION = SYNC_SERVER.make_session(
  async (resp) => await SYNC_CLIENT.handle_response(resp)
);
SYNC_CLIENT = new Client(async (req) => {
  await SYNC_SESSION.handle_request(req);
});
var PerspectiveServer2 = class extends PerspectiveServer {
  constructor(options) {
    super(SYNC_MODULE, options);
  }
};
var make_session = async (send_response) => SYNC_SERVER.make_session(send_response);
function make_client(send_request, close) {
  return new Client(send_request, close);
}
var CONTENT_TYPES = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".arrow": "arraybuffer",
  ".feather": "arraybuffer",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml"
};
async function cwd_static_file_handler(request, response, assets = ["./"], { debug = false } = {}) {
  let url2 = request.url?.split(/[\?\#]/)[0].replace(/@[\^~]?\d+.[\d\*]*.[\d\*]*/, "") || "/";
  if (url2 === "/") {
    url2 = "/index.html";
  }
  let extname = path.extname(url2);
  let contentType = CONTENT_TYPES[extname] || "text/html";
  try {
    for (const root of assets) {
      let filePath = root + url2;
      try {
        let content = await fs.readFile(filePath);
        if (typeof content !== "undefined") {
          if (debug) {
            console.log(`200 ${url2}`);
          }
          response.writeHead(200, {
            "Content-Type": contentType,
            "Access-Control-Allow-Origin": "*"
          });
          if (extname === ".arrow" || extname === ".feather") {
            response.end(content, "utf8");
          } else {
            response.end(content, "utf8");
          }
          return;
        }
      } catch (e) {
      }
    }
    if (debug) {
      console.error(`404 ${url2}`);
    }
    response.writeHead(404);
    response.end("", "utf-8");
  } catch (error) {
    if (debug) {
      console.error(`500 ${url2} ${error}`);
    }
    response.writeHead(500);
    response.end("", "utf-8");
  }
}
function buffer_to_arraybuffer(buffer) {
  if (typeof buffer === "string") {
    throw new Error("Unknown websocket message: " + buffer);
  } else if (buffer instanceof ArrayBuffer) {
    return new Uint8Array(buffer);
  } else if (buffer instanceof Array) {
    throw new Error("Unknown websocket message: " + buffer);
  } else {
    return new Uint8Array(
      buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.length
      )
    );
  }
}
var WebSocketServer = class {
  _server;
  // stoppable has no type ...
  _wss;
  constructor({ port = 8080, assets = ["./"], server = void 0 } = {}) {
    const perspective_server = typeof server === "undefined" ? SYNC_SERVER : server;
    port = typeof port === "undefined" ? 8080 : port;
    this._server = stoppable(
      http.createServer((x, y) => cwd_static_file_handler(x, y, assets))
    );
    this._wss = new HttpWebSocketServer({
      noServer: true,
      perMessageDeflate: true
    });
    this._wss.on("connection", (ws) => {
      console.log("... Connecting websocket");
      const session = perspective_server.make_session(
        async (proto) => {
          ws.send(buffer_to_arraybuffer(proto));
        }
      );
      ws.on("message", (proto) => {
        session.handle_request(buffer_to_arraybuffer(proto));
      });
      ws.on("close", () => {
        session.close();
      });
    });
    this._server.on(
      "upgrade",
      (request, socket, head) => {
        console.log("200 Websocket upgrade");
        this._wss.handleUpgrade(
          request,
          socket,
          head,
          (sock) => this._wss.emit("connection", sock, request)
        );
      }
    );
    this._server.listen(port, () => {
      console.log(`Listening on ${this._server.address().port}`);
    });
  }
  async close() {
    await new Promise((x) => this._server.stop(x));
  }
};
function get_hosted_table_names() {
  return SYNC_CLIENT.get_hosted_table_names();
}
function on_hosted_tables_update(cb) {
  return SYNC_CLIENT.on_hosted_tables_update(cb);
}
function remove_hosted_tables_update(id) {
  return SYNC_CLIENT.remove_hosted_tables_update(id);
}
function system_info() {
  return SYNC_CLIENT.system_info();
}
function on_error(callback) {
  return SYNC_CLIENT.on_error(callback);
}
function join(left, right, on, options) {
  return SYNC_CLIENT.join(left, right, on, options);
}
function table(init_data, options) {
  return SYNC_CLIENT.table(init_data, options);
}
async function websocket2(url2) {
  return await websocket(
    WebSocket,
    Client,
    url2
  );
}
async function worker(worker2) {
  const port = await worker2;
  const client = new Client(
    async (proto) => {
      const f = proto.slice().buffer;
      port.postMessage(f, { transfer: [f] });
    },
    async () => {
      console.debug("Closing WebWorker");
      port.close();
    }
  );
  const { promise, resolve: resolve2, reject } = Promise.withResolvers();
  port.onmessage = function listener(resp) {
    port.onmessage = null;
    resolve2(null);
  };
  port.onmessageerror = function(...args) {
    port.onmessage = null;
    console.error(...args);
    reject(args);
  };
  port.postMessage({ cmd: "init", args: [] });
  await promise;
  port.addEventListener("message", (json) => {
    client.handle_response(json.data);
  });
  console.log(client);
  return client;
}
function createMessageHandler2(handler) {
  return createMessageHandler(perspective_js_exports, handler);
}
var perspective_node_default = {
  table,
  join,
  websocket: websocket2,
  worker,
  host_supports_memory64,
  get_hosted_table_names,
  on_hosted_tables_update,
  remove_hosted_tables_update,
  on_error,
  system_info,
  WebSocketServer,
  GenericSQLVirtualServerModel,
  VirtualDataSlice,
  VirtualServer
};
export {
  GenericSQLVirtualServerModel,
  PerspectiveServer2 as PerspectiveServer,
  VirtualDataSlice,
  VirtualServer,
  WebSocketServer,
  createMessageHandler2 as createMessageHandler,
  cwd_static_file_handler,
  perspective_node_default as default,
  get_hosted_table_names,
  host_supports_memory64,
  join,
  make_client,
  make_session,
  on_error,
  on_hosted_tables_update,
  remove_hosted_tables_update,
  system_info,
  table,
  perspective_js_exports as wasmModule,
  websocket2 as websocket,
  worker
};
//# sourceMappingURL=perspective.node.js.map
