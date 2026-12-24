import { describe, expect, it } from 'vitest';
import { COINGLASS_SCENE_BINDINGS } from '../src/host/bindings.ts';
import { MARKET_SCENES } from '../../../packages/dsh-invest-market/src/shared/scenes.ts';

/**
 * 跨包 join 契约：绑定声明的 sceneVersion 必须等于 market 场景声明的 version。
 * 市场升级场景版本而 provider 未跟随时，这条会先把绑定静默失效挡在本地。
 */
describe('CoinGlass 场景绑定与 market 声明的 join', () => {
  it('每个绑定的场景都已声明，sceneVersion 与声明一致', () => {
    for (const binding of COINGLASS_SCENE_BINDINGS) {
      const scene = MARKET_SCENES.find((one) => one.id === binding.scene);
      expect(scene, binding.scene).toBeDefined();
      expect(scene?.version, binding.scene).toBe(binding.sceneVersion);
    }
  });

  it('market 侧每个加密衍生品场景都由 CoinGlass 绑定', () => {
    const bound = new Set(COINGLASS_SCENE_BINDINGS.map((one) => one.scene));
    for (const scene of MARKET_SCENES) {
      if (scene.id.startsWith('market:crypto-') && scene.id !== 'market:crypto-top' && scene.id !== 'market:crypto-global') {
        expect(bound.has(scene.id), scene.id).toBe(true);
      }
    }
  });
});
