---
title: 图表周期与扩展
description: 区分行情接口、图表周期表与图表工具的注册方式。参考长桥插件在浏览器登记周期，核对分钟和月份的写法，排查菜单与实际行情不一致的问题。
---

## 选择注册接口

| 需求 | 接口 |
| --- | --- |
| 增加可搜索的标的或历史 K 线 | 宿主端 [catalog 和 history](/provider-catalog-history) |
| 在浏览器端为已有来源登记周期表 | `invest.charts.register` |
| 添加面板、图例动作、指标或绘图工具 | `invest.chart` 下相应的注册方法 |

先确认宿主提供的周期元数据是否已经满足需求。只接入宿主数据的插件可以不带浏览器入口。登记周期表不会让上游多支持一种周期，也不会自动创建标的目录。

## 注册周期表

参考 [<img class="package-icon" src="/blume-assets/content/_/1bea358f14add51b.svg" alt="" width="20" height="20" />长桥](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-longbridge)的 [`src/client/index.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-longbridge/src/client/index.ts)。长桥插件从 `src/shared/descriptor.ts` 读取来源 ID 和周期表，通过宿主取行情，签名和账户凭据留在宿主端。

下面的代码演示为一个已经支持分钟和日线的示例源登记周期。把 `demo` 换成自己的来源 ID。

```ts
import type { ClientCtx, InvestWorkbenchServiceLike } from 'dsh-invest/client/service';

export function apply(ctx: ClientCtx): void {
  ctx.inject?.(['invest'], injected => {
    const invest = injected.get('invest') as InvestWorkbenchServiceLike | undefined;
    const charts = invest?.charts;
    if (typeof charts?.register !== 'function') return;
    return charts.register({ id: 'demo', timeframes: ['1', '5', '60', 'D'] });
  });
}
```

宿主的 `history.caps.timeframes` 会归一到数字加单位的格式，图表菜单使用 Vela 格式。特别注意分钟的小写 `m` 和月份的大写 `M`。

| 含义 | 行情契约 | 图表 |
| --- | --- | --- |
| 1 分钟 | `1m` | `1` |
| 1 小时 | `1h` | `60` |
| 日 | `1d` | `D` |
| 周 | `1w` | `W` |
| 月 | `1M` | `M` |

只登记周期时省略 `create`。需要添加图表工具时，通过 `invest.chart` 注册，使用带插件前缀的唯一 ID，从回调提供的 API 读取当前图表状态。请勿在页面组件中另建一份核心注册表。

## 验证和排查

```bash
pnpm --filter dsh-invest-provider-longbridge exec vitest run tests/client.spec.ts
```

用例验证周期注册、注销及服务缺席时的行为。接入自己的来源后，完成以下检查。

1. 通过 `GET /dsh-invest/sources` 核对宿主的来源 ID 和周期，在图表选择同一来源。
2. 切换分钟、日线，观察请求里的周期与时间轴。菜单有选项但图表为空时，检查数据权限与 `history.fetch`。
3. 卸载再启用，确认周期表只注册一次。重复 ID 通常需要检查浏览器端是否漏掉清理函数。

**查看界面示例 · 图表顶栏的周期与指标入口**

![图表顶栏的周期与指标入口](/blume-assets/content/content/_screenshots/14-chart-provider.png)
