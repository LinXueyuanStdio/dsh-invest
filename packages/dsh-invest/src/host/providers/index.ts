/**
 * 数据源层(host 半)。
 *
 * 契约在先:provider 的运行期面({@link ./types.ts})、CSV 解析({@link ./csv.ts})、
 * 以及第一种载体 `user-file`({@link ./user-file.ts})。
 * 公开端点源(B 类)需要 HTTP 端口的实现与限速/缓存策略,排在它之后 ——
 * 顺序刻意如此:**文件源能端到端验证而不碰网络**,于是"provider 契约对不对"
 * 这件事可以先在没有外部依赖的情况下钉死。
 * @module dsh-invest/host/providers
 */

export * from './types.ts';
export * from './csv.ts';
export * from './user-file.ts';
