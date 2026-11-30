/**
 * 「运行详情」的双半契约：宿主采样一次，浏览器只负责格式化与排版。
 *
 * 字节数一律给原始值，不在 host 侧做人类可读换算 —— 同一个数在中文/英文界面里
 * 要用不同的单位写法，格式化属于展示层。
 *
 * @module dsh-invest/shared/runtime
 */

/** 进程 CPU 时间与整机负载。 */
export interface RuntimeCpu {
  /** 用户态 CPU 时间(毫秒)。 */
  readonly userMs: number;
  /** 内核态 CPU 时间(毫秒)。 */
  readonly systemMs: number;
  /** 两者之和。 */
  readonly totalMs: number;
  /** 进程生命周期内的平均占用(0–100)。 */
  readonly percent: number;
  /** 逻辑核数。 */
  readonly cores: number;
  /** 1/5/15 分钟系统负载。 */
  readonly load: readonly number[];
}

/** 进程内存(字节)。 */
export interface RuntimeMemory {
  readonly rss: number;
  readonly heapUsed: number;
  readonly heapTotal: number;
  readonly external: number;
  readonly arrayBuffers: number;
}

/** 宿主进程。 */
export interface RuntimeProcess {
  readonly pid: number;
  readonly cpu: RuntimeCpu;
  readonly memory: RuntimeMemory;
  readonly uptimeMs: number;
  /** 进程启动时刻(ISO 8601)。 */
  readonly startedAt: string;
  /** `process.version`，例如 `v25.2.1`。 */
  readonly node: string;
  readonly platform: string;
  readonly arch: string;
}

/** 插件数据所在卷的容量(字节)。 */
export interface RuntimeDisk {
  readonly path: string;
  readonly totalBytes: number;
  readonly freeBytes: number;
}

/** 插件代码体积：宿主半 + 浏览器半。 */
export interface RuntimeCode {
  readonly hostBytes: number;
  readonly clientBytes: number;
  readonly totalBytes: number;
}

/** 插件数据体积：当前工作区 + 全局。 */
export interface RuntimeData {
  readonly workspaceBytes: number;
  readonly globalBytes: number;
  readonly totalBytes: number;
}

/** 插件注册面规模。 */
export interface RuntimeCounts {
  readonly routes: number;
  readonly actions: number;
  readonly venues: number;
}

/** 插件自身。 */
export interface RuntimePlugin {
  readonly version: string;
  readonly build: string;
  readonly code: RuntimeCode;
  readonly data: RuntimeData;
  readonly counts: RuntimeCounts;
}

/** `GET /dsh-invest/runtime` 的响应。 */
export interface RuntimeSnapshot {
  readonly ok: true;
  /** 采样时刻(ISO 8601)。 */
  readonly sampledAt: string;
  readonly process: RuntimeProcess;
  /** 读不到工作区所在卷时为 null。 */
  readonly disk: RuntimeDisk | null;
  readonly plugin: RuntimePlugin;
}
