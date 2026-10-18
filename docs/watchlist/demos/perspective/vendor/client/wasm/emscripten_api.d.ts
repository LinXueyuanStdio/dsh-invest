export type * from "../../../dist/wasm/perspective-js.js";
import type * as perspective_server_t from "@perspective-dev/server/dist/wasm/perspective-server.js";
export type PspPtr = BigInt | number;
export type EmscriptenServer = bigint | number;
export interface DiskBridgeHelpers {
    heap: () => Uint8Array;
    toAddr: (p: number | bigint) => number;
    readCString: (p: number | bigint) => string;
}
export interface CompileOptions {
    env?: Record<string, string | undefined>;
    make_disk_bridge?: (helpers: DiskBridgeHelpers) => {
        store(namePtr: number | bigint, dataPtr: number | bigint, len: number): number;
        load(namePtr: number | bigint, dataPtr: number | bigint, len: number): number;
        remove(namePtr: number | bigint): void;
        ensureOpen(name: string): Promise<void>;
    };
}
export declare function compile_perspective(wasmBinary: ArrayBuffer, opts?: CompileOptions): Promise<perspective_server_t.MainModule>;
