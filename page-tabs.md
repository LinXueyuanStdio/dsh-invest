---
title: 工作台页面与页签
description: 在投资工作台注册一级导航页面，为首页或标的详情添加页签。参考世界应用处理页面返回、语言切换、工作区参数和插件卸载时的订阅清理。
---

需要包含构建、导航注册和数据订阅的完整包时，先用[应用模板](/starters#app)创建市场情绪页面。下面的片段适合在已有插件中单独接入导航。

## 选择入口

| 用户从哪里进入 | 使用的接口 |
| --- | --- |
| 与图表、自选并列的常用页面 | `invest.nav.register` |
| 从列表进入详情，返回时保留原页面 | `invest.pages.register` |
| [<img class="package-icon" src="/blume-assets/content/_/2fb0d1006e44c444.svg" alt="" width="20" height="20" />首页](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-home)的页签或发现卡片 | `dsh-invest-home.tabs` 或 `dsh-invest-home.cards` 插槽 |
| [<img class="package-icon" src="/blume-assets/content/_/8e05016c0de38df9.svg" alt="" width="20" height="20" />自选](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-watchlist)标的详情里的页签 | `invest.watchlist.registerDetailTab` |

可以从 [<img class="package-icon" src="/blume-assets/content/_/3633a941cb3b5c20.svg" alt="" width="20" height="20" />世界应用](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-world)的 [`src/client/index.tsx`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-app-world/src/client/index.tsx) 开始读。它把世界地图放进一级导航，把某个国家的详情放进页面栈。两处都使用工作台传入的工作区和语言。

## 注册一个最小页面

下面的浏览器入口用当前工作区路径演示页面参数。`invest` 服务可能稍后才可用，因此在注入回调中注册。将类型引用指向 `dsh-invest/client/service`，仓库内的解析方式见世界应用的 `tsconfig.json`。

```ts
import type { ClientCtx, InvestWorkbenchServiceLike } from 'dsh-invest/client/service';

export function apply(ctx: ClientCtx): void {
  ctx.inject?.(['invest'], injected => {
    const invest = injected.get('invest') as InvestWorkbenchServiceLike | undefined;
    if (!invest?.features?.includes('nav') || !invest.nav?.register) return;
    return invest.nav.register({
      id: 'workspaceinfo',
      order: 50,
      title: 'Workspace',
      component: ({ workspace }) => workspace ?? '—',
    });
  });
}
```

`id` 同时用于页面导航和恢复，保持小写、稳定且唯一。`order` 只决定初始排序。实际插件的 `title` 和 `description` 可以用函数返回当前语言的文案。页面要读取会话或工作区时，使用传入的 `sessionId` 和 `workspace`，两者都可能缺省。

## 处理返回和卸载

二级页面用稳定的 `kind` 注册，在组件里读取 `pageProps.params`，返回时调用 `pageProps.back`。如果同时注册导航、二级页和数据订阅，收集每一步返回的清理函数，在卸载时依次调用。中途注册失败也要清理已经成功的部分。

默认切走页面会卸载组件。开启 `keepAlive` 后，隐藏时要主动暂停计时器和数据订阅。需要连续行情时，参见[数据读取与订阅](/data-flow)。

## 验证

```bash
pnpm --filter dsh-invest exec vitest run tests/client/invest-nav.spec.tsx
```

这组用例检查核心导航的注册、偏好合并和布局。自己的插件还需验证服务晚到、切换工作区、卸载和再次启用。刷新后没有入口时，先看页面是否被隐藏，再检查注册是否因 ID 冲突被拒绝。

**查看界面示例 · 工作台的一级导航**

![工作台的一级导航](/blume-assets/content/content/_screenshots/15-page-tabs.png)
