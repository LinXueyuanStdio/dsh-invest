import { pineFetch } from './pine-futures.mjs';

// 只由 run.mjs 在隔离 DSH 的子进程中预载，宿主退出即释放。
globalThis.fetch = pineFetch;
