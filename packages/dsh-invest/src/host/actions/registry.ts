/**
 * 宿主侧的动作注册表 —— 工厂已移到 `src/shared/actions/registry.ts`(浏览器半
 * 也要注册动作)。这里保留原路径,历史 import 不需要改。
 * @module dsh-invest/host/actions/registry
 */

export {
  createActionRegistry,
  type ActionRegistry,
} from '../../shared/actions/registry.ts';
