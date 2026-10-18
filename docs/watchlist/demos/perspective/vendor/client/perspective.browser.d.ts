export type * from "../../dist/wasm/perspective-js.d.ts";
import type * as psp from "../../dist/wasm/perspective-js.d.ts";
export type * from "./virtual_server.ts";
import * as psp_virtual from "./virtual_server.ts";
import { host_supports_memory64 } from "./wasm/features.ts";
export { host_supports_memory64 } from "./wasm/features.ts";
export { GenericSQLVirtualServerModel, VirtualDataSlice, VirtualServer, } from "../../dist/wasm/perspective-js.js";
/**
 * A single Perspective engine binary, in any form `init_server` accepts.
 * Thunk sources are only invoked if selected — register both bitnesses as
 * `() => fetch(...)` and only the winning binary is ever downloaded.
 */
export type ServerWasmSource = Uint8Array | ArrayBuffer | Response | WebAssembly.Module | Promise<ArrayBuffer | Response | WebAssembly.Module> | (() => Promise<ArrayBuffer | Response | WebAssembly.Module>);
/**
 * Engine binaries by bitness. Registering `wasm64` is the opt-in for the
 * Memory64 engine (4GB heap ceiling raised to 16GB, at some engine
 * performance cost) — it is selected whenever the host supports Memory64.
 */
export interface ServerWasmRegistration {
    wasm32?: ServerWasmSource;
    wasm64?: ServerWasmSource;
}
export interface InitServerOptions {
    disable_stage_0?: boolean;
}
export declare function createMessageHandler(handler: psp_virtual.VirtualServerHandler): Promise<MessagePort>;
/**
 * Register the Perspective engine ("server") WebAssembly binary that backs
 * `worker()`.
 *
 * The single-argument form registers one binary of either bitness. The
 * object form registers a wasm32 and/or wasm64 (Memory64) binary; the wasm64
 * binary is preferred whenever the host supports Memory64, raising the
 * engine's heap ceiling from 4GB to 16GB (at some engine performance cost —
 * register only `wasm32` to opt out). Sources registered as thunks are only
 * invoked if selected, so the losing binary is never downloaded; if the
 * selected wasm64 source fails to load and a wasm32 source is also
 * registered, selection falls back to wasm32 with a console warning.
 *
 * Selection and download are deferred to the first `worker()` call.
 *
 * # Examples
 *
 * ```javascript
 * perspective.init_server(
 *     fetch("perspective-server.wasm"),
 * );
 *
 * perspective.init_server({
 *     wasm32: () => fetch("perspective-server.wasm"),
 *     wasm64: () => fetch("perspective-server.memory64.wasm"),
 * });
 * ```
 */
export declare function init_server(wasm: ServerWasmSource | ServerWasmRegistration, options?: boolean | InitServerOptions): void;
export type PerspectiveWasm = ArrayBuffer | Response | typeof psp | Promise<ArrayBuffer | Response | Object>;
export declare function init_client(wasm: PerspectiveWasm, disable_stage_0?: boolean): void;
/**
 * Returns the compiled `WebAssembly.Module` for the perspective-js client
 * runtime. The module is structured-cloneable, so it can be sent via
 * `postMessage` to a Worker which can instantiate its own `Client` without
 * re-fetching or re-compiling the wasm binary.
 *
 * Requires that the client wasm has been initialized — typically by a prior
 * call to `init_client(...)`, or implicitly by mounting a `<perspective-viewer>`
 * element. Throws otherwise.
 *
 * # Examples
 *
 * ```javascript
 * const mod = await perspective.getCompiledClientWasm();
 * worker.postMessage({ kind: "init", clientWasm: mod }, [port]);
 * ```
 */
export declare function getCompiledClientWasm(): Promise<WebAssembly.Module>;
export declare function websocket(url: string | URL): Promise<psp.Client>;
export declare function worker(worker?: Promise<SharedWorker | Worker | MessagePort>): Promise<psp.Client>;
declare const _default: {
    websocket: typeof websocket;
    worker: typeof worker;
    init_client: typeof init_client;
    init_server: typeof init_server;
    host_supports_memory64: typeof host_supports_memory64;
    createMessageHandler: typeof createMessageHandler;
    getCompiledClientWasm: typeof getCompiledClientWasm;
    GenericSQLVirtualServerModel: typeof psp.GenericSQLVirtualServerModel;
    VirtualDataSlice: typeof psp.VirtualDataSlice;
    VirtualServer: typeof psp.VirtualServer;
};
export default _default;
