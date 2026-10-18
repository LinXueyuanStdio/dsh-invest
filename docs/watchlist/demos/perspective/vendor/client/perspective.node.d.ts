export type * from "../../dist/wasm/perspective-js.d.ts";
export type * from "./virtual_server.ts";
import { WebSocketServer as HttpWebSocketServer } from "ws";
import http from "node:http";
import * as perspective_client from "../../dist/wasm/perspective-js.js";
import { host_supports_memory64 } from "./wasm/features.ts";
import * as engine from "./wasm/engine.ts";
export { host_supports_memory64 } from "./wasm/features.ts";
import * as virtual_server from "./virtual_server.ts";
export { GenericSQLVirtualServerModel, VirtualDataSlice, VirtualServer, } from "../../dist/wasm/perspective-js.js";
export declare class PerspectiveServer extends engine.PerspectiveServer {
    constructor(options?: engine.PerspectiveServerOptions);
}
export declare const make_session: (send_response: (buffer: Uint8Array) => Promise<void>) => Promise<engine.PerspectiveSession>;
export declare function make_client(send_request: (buffer: Uint8Array) => Promise<void>, close?: Function): perspective_client.Client;
/**
 * Host a Perspective server that hosts data, code files, etc.
 * Strip version numbers from the URL so we can handle CDN-like requests
 * of the form @[^~]major.minor.patch when testing local versions of
 * Perspective against Voila.
 */
export declare function cwd_static_file_handler(request: http.IncomingMessage, response: http.ServerResponse<http.IncomingMessage>, assets?: string[], { debug }?: {
    debug?: boolean | undefined;
}): Promise<void>;
/**
 * A simple Node `http`-based WebSocket adapter that exposes a
 * `PerspectiveServer` over the wire.
 *
 * @remarks
 *
 * **Security.** `WebSocketServer` is a reference integration with no
 * authentication, authorization, origin enforcement, or rate limiting, and
 * is not safe to expose to untrusted networks — see
 * [`SECURITY.md`](https://github.com/perspective-dev/perspective/blob/master/SECURITY.md)
 * for the full threat model.
 */
export declare class WebSocketServer {
    _server: http.Server | any;
    _wss: HttpWebSocketServer;
    constructor({ port, assets, server }?: {
        port?: number | undefined;
        assets?: string[] | undefined;
        server?: undefined;
    });
    close(): Promise<void>;
}
export declare function get_hosted_table_names(): Promise<string[]>;
export declare function on_hosted_tables_update(cb: () => void): Promise<number>;
export declare function remove_hosted_tables_update(id: number): Promise<void>;
export declare function system_info(): Promise<perspective_client.SystemInfo>;
export declare function on_error(callback: Function): Promise<number>;
/**
 * Create a read-only table from a JOIN of two source tables.
 * @param left - The left source table (a Table instance or a table name string).
 * @param right - The right source table (a Table instance or a table name string).
 * @param on
 * @param options - Optional join configuration: { join_type?: "inner"|"left"|"outer", name?: string }
 * @returns
 */
export declare function join(left: perspective_client.Table | string, right: perspective_client.Table | string, on: string, options?: perspective_client.JoinOptions): Promise<perspective_client.Table>;
/**
 * Create a table from the global Perspective instance.
 * @param init_data
 * @param options
 * @returns
 */
export declare function table(init_data: string | ArrayBuffer | Record<string, any> | Record<string, unknown>[], options?: perspective_client.TableInitOptions): Promise<perspective_client.Table>;
/**
 * Create a new client connected via WebSocket to a server implemnting the
 * Perspective Protocol.
 * @param module
 * @param url
 * @returns
 */
export declare function websocket(url: string): Promise<perspective_client.Client>;
export declare function worker(worker: Promise<MessagePort>): Promise<perspective_client.Client>;
export declare function createMessageHandler(handler: virtual_server.VirtualServerHandler): MessagePort;
/**
 * The initialized WASM module. Use this when you need to pass the module
 * to components that require it, such as `DuckDBHandler`.
 */
export { perspective_client as wasmModule };
declare const _default: {
    table: typeof table;
    join: typeof join;
    websocket: typeof websocket;
    worker: typeof worker;
    host_supports_memory64: typeof host_supports_memory64;
    get_hosted_table_names: typeof get_hosted_table_names;
    on_hosted_tables_update: typeof on_hosted_tables_update;
    remove_hosted_tables_update: typeof remove_hosted_tables_update;
    on_error: typeof on_error;
    system_info: typeof system_info;
    WebSocketServer: typeof WebSocketServer;
    GenericSQLVirtualServerModel: typeof perspective_client.GenericSQLVirtualServerModel;
    VirtualDataSlice: typeof perspective_client.VirtualDataSlice;
    VirtualServer: typeof perspective_client.VirtualServer;
};
export default _default;
