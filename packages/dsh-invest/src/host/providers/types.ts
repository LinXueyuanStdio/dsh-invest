/**
 * provider 的运行期契约。
 *
 * ## 为什么 provider 不直接 `fetch` / 读文件
 *
 * 它拿到的是一个 {@link ProviderPorts}:能做哪些 IO 由**核心递进来**,而不是由它
 * 自己 import。这不是洁癖,是三件事的落点:
 *
 * 1. **红线可执行**。[06 子插件契约](../../../../docs/architecture/06-plugin-contract.md)
 *    说不许绕过服务面自己取数(绕过之后缓存/限速/as-of/审计/凭据五个正确性一起失效)。
 *    一个 provider 拿不到 `fetch` 就没法绕过 —— 约束写在类型里,不写在文档里。
 * 2. **可测**。测试递一个假的 ports 就能覆盖全部路径,不需要起 HTTP 服务或造临时文件。
 * 3. **包装得起来**。超时、并发上限、响应体大小上限、路径围栏这些**义务**在核心这一侧
 *    统一实施一次,而不是每个 provider 各写一遍(各写一遍的结果是总有一个忘了)。
 *
 * @module dsh-invest/host/providers/types
 */

import type { DataResult } from '../../shared/market/result.ts';
import type { ProviderDescriptor } from '../../shared/market/coverage.ts';
import type { SeriesRequest, SeriesResult } from '../../shared/market/series.ts';
import type { EpochMs } from '../../shared/market/time.ts';

/**
 * provider 被允许做的 IO。
 *
 * 两种能力刻意分开命名(`readTextFile` / `getJson`)而不是给一个通用的
 * "request":名称即权限,读代码的人一眼能看出这个 provider 会碰什么。
 */
export interface ProviderPorts {
  /**
   * 读一个文本文件。
   * @param path - 绝对路径;核心侧会做路径围栏(词法包含 → 是文件 → realpath)。
   * @returns 文件内容。
   */
  readTextFile(path: string): Promise<string>;
  /**
   * 发一次 GET 并把响应体当 JSON 解析。
   * @param url - 绝对 URL;核心侧会限时、限量、限重定向、只允许 http(s)。
   * @returns 解析后的 JSON。
   */
  getJson(url: string): Promise<unknown>;
  /** 现在(注入而不是读全局时钟:测试要能确定性地驱动)。 */
  now(): EpochMs;
  /** 诊断出口。 */
  warn(message: string): void;
}

/**
 * 一个数据源。
 *
 * 只有一个方法:`series`。横截面(`panel`)与快照(`quote`)暂时**不在这里** ——
 * 它们能由 series 派生(同一时刻的一组 series),而多一个必须实现的方法就多一处
 * 会随契约漂移的表面。等真的出现"只能横截面取、无法逐标的取"的源(例如全市场快照)
 * 再加,那时它会有真实的理由。
 */
export interface MarketDataProvider {
  /** 声明:我是谁、覆盖哪些格子、时效如何、要不要凭据。 */
  readonly descriptor: ProviderDescriptor;
  /**
   * 读一段时序。
   * @param request - 读取请求(`asOf` 必填)。
   * @returns 数据或一条带原因的失败说明。
   */
  series(request: SeriesRequest): Promise<DataResult<SeriesResult>>;
}
