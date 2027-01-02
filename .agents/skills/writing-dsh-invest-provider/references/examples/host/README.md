# 宿主扩展示例

这里保留单个能力的参考片段。先用[仓库模板](../../../../../../templates/README.md)生成可运行的包，验证后只选需要的部分。将示例里的 `acme` 和展示名改成实际值，接入真实服务前确认官方渠道、权限和限流规则。

| 文件 | 演示什么 | 接进哪里 |
|---|---|---|
| [guarded.ts](guarded.ts) | 记录宿主注册失败并隔离单个来源 | 在入口使用 `registerSafely(ctx, () => ctx.invest.provideVenues(manifests))` |
| [quote.ts](quote.ts) | `manifest.facets.quote`：批量报价、`missing`、暂时性失败码 | `src/shared/manifest.ts` 的 `facets` 里加 `quote: quoteOf()` |
| [dataset.ts](dataset.ts) | `provideDataset`：命名 + 参数 + `read(ctx)` | `src/index.ts` 里 `ctx.invest.provideDataset(hotListDataset(pacedFetch))` |
| [scene-binding.ts](scene-binding.ts) | `provideSceneBinding` 按已支持的版本自荐 | `ctx.effect` 托管绑定，允许应用声明晚到 |
| [home-card.ts](home-card.ts) | 首页卡片元数据（宿主半，另一半在 `src/client/home-card.tsx`） | `src/index.ts` 里 `ctx.inject(['investHomeCards'], …)` |

接入榜单先实现本包共享的 `pacedFetch`，签名见 `dataset.ts`。
它负责主动限流、排队取消和冷却。应用侧声明 `acme:hot-stocks` 第 1 版并校验 `{ market, rows }`。
下面演示新增的两处注册。

```ts
import type { InvestHostCtx } from 'dsh-invest';
import { hotListDataset } from './host/dataset.ts';
import { pacedFetch } from './host/pacing.ts'; // 按本包上游配额实现
import { bindScene } from './host/scene-binding.ts';

export function apply(ctx: InvestHostCtx): void {
  // dataset 与 venue 分开注册：一块坏了另一块还在
  ctx.effect(() => ctx.invest.provideDataset(hotListDataset(pacedFetch)), 'acme:dataset');

  ctx.effect(() => bindScene(ctx.invest, {
    scene: 'acme:hot-stocks',
    sceneVersion: 1,
    source: 'acme:hot-list',
    plugin: 'dsh-invest-provider-acme',
  }), 'acme:scene');
}
```

**首页卡片是例外**：`investHomeCards` 是首页插件提供的服务，不在 `InvestSeam` 上，
所以要走 `ctx.inject(['investHomeCards'], …)`。`InvestHostCtx` 上没有 `inject`，
把 `apply` 的 ctx 类型换成一个更宽的本地 `HostCtx`（含 `inject`），或在需要它的地方做形状再证。

四条纪律：

1. **对齐类型**，按当前包的声明验证每个片段。
2. **别把 secret 写进代码**：样例里的端点与参数都是占位。
3. **注册放 `ctx.effect`**：HMR / 卸载时它替你撤销。
4. **`plugin` 字段要写**：`/provider-status` 与插件页按它归属；漏了会显示「未注册」，不报错。

规则见 https://docs.dsh-invest.com/provider-catalog-history 、
https://docs.dsh-invest.com/provider-streams 与 https://docs.dsh-invest.com/page-tabs 。
