# `src/host/`：提供数据的样例

这个文件夹里的文件**默认不参与构建**（`scripts/build.mjs` 只打 `src/index.ts`），但会过
typecheck。它们是四个独立片段的样例，按需接进 `src/index.ts`，不用的删掉。

| 文件 | 演示什么 | 接进哪里 |
|---|---|---|
| `quote.ts` | `manifest.facets.quote`：批量报价、`missing`、暂时性失败码 | `src/shared/manifest.ts` 的 `facets` 里加 `quote: quoteOf()` |
| `dataset.ts` | `provideDataset`：命名 + 参数 + `read(ctx)` | `src/index.ts` 里 `ctx.invest.provideDataset(hotListDataset(pacedFetch))` |
| `scene-binding.ts` | `provideSceneBinding` 按已支持的版本自荐 | `ctx.effect` 托管绑定，允许应用声明晚到 |
| `home-card.ts` | 首页卡片元数据（宿主半，另一半在 `src/client/home-card.tsx`） | `src/index.ts` 里 `ctx.inject(['investHomeCards'], …)` |

`src/index.ts` 默认只注册 venue。接入榜单先实现本包共享的 `pacedFetch`，签名见 `dataset.ts`。
它负责主动限流、排队取消和冷却。应用侧声明 `__slug__:hot-stocks` 第 1 版并校验 `{ market, rows }`。
以下示例省略原有 manifest 导入。

```ts
import type { InvestHostCtx } from 'dsh-invest';
import { hotListDataset } from './host/dataset.ts';
import { pacedFetch } from './host/pacing.ts'; // 按本包上游配额实现
import { bindScene } from './host/scene-binding.ts';

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(slugManifests()), '__slug__:venues');

  // dataset 与 venue 分开注册：一块坏了另一块还在
  ctx.effect(() => ctx.invest.provideDataset(hotListDataset(pacedFetch)), '__slug__:dataset');

  ctx.effect(() => bindScene(ctx.invest, {
    scene: '__slug__:hot-stocks',
    sceneVersion: 1,
    source: '__slug__:hot-list',
    plugin: 'dsh-invest-provider-__slug__',
  }), '__slug__:scene');
}
```

**首页卡片是例外**：`investHomeCards` 是首页插件提供的服务，不在 `InvestSeam` 上，
所以要走 `ctx.inject(['investHomeCards'], …)`。`InvestHostCtx` 上没有 `inject`，
把 `apply` 的 ctx 类型换成一个更宽的本地 `HostCtx`（含 `inject`），或在需要它的地方做形状再证。

四条纪律：

1. **不用的样例删掉**：留着的死代码会在下一次改契约时悄悄过期。
2. **别把 secret 写进代码**：样例里的端点与参数都是占位。
3. **注册放 `ctx.effect`**：HMR / 卸载时它替你撤销。
4. **`plugin` 字段要写**：`/provider-status` 与插件页按它归属；漏了会显示「未注册」，不报错。

规则见 https://docs.dsh-invest.com/provider-catalog-history 、
https://docs.dsh-invest.com/provider-streams 与 https://docs.dsh-invest.com/page-tabs 。
