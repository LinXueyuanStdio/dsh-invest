/**
 * 宿主侧的引擎注册表 —— 工厂已移到 `src/shared/engines/registry.ts`(浏览器半
 * 也要注册引擎)。这里保留原路径,历史 import 不需要改。
 * @module dsh-invest/host/engines/registry
 */

export {
  createEngineRegistry,
  type EngineRegistry,
} from '../../shared/engines/registry.ts';
