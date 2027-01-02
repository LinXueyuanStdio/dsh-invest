---
title: 选择插件扩展点
description: 为工作台页面、图表工具、数据集和交易执行器选择注册接口。用仓库里的真实插件运行离线测试，了解宿主端和浏览器端分别需要实现什么。
search:
  keywords: [扩展点, 插件开发, 子插件]
---

第一次开发插件，可以[从模板创建插件](/starters)，在工作台看到自己的页面、搜到一个示例标的，或读到一组月度数据。三个模板都可以用仓库内的 AI 编程技能继续修改。

## 给已有插件增加功能

先在[包目录](/packages)查找现有实现。展示已有数据可以直接开发页面。需要提供一种新数据时，再选择宿主端的注册接口。一个插件可以同时包含宿主和浏览器入口。

**[新增工作台页面](/page-tabs)**

从「世界」应用学习导航注册、页面栈和清理。

**[扩展图表](/chart-provider)**

参考长桥插件，为已有行情源添加周期。

**[注册数据源](/provider-manifest)**

从一条离线目录记录开始，实现标的搜索。

**[给卡片提供数据](/data-flow)**

让同一张卡片从多个供应商中选择可用数据。

## 已经有数据源，要加哪种能力？

| 需求 | 接口与示例 |
| --- | --- |
| 搜索后加载图表 | [目录与历史 K 线](/provider-catalog-history) · [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance) |
| 给股票补充公告或简况 | [快照、报价与详情](/provider-snapshot-detail) · [<img class="package-icon" src="/blume-assets/content/_/9d6859a1a213ec40.svg" alt="" width="20" height="20" />巨潮资讯](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-cninfo) |
| 持续接收报价，断线后恢复 | [实时订阅](/provider-streams) · [<img class="package-icon" src="/blume-assets/content/_/e5b16a4641e3cdf0.svg" alt="" width="20" height="20" />Binance](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-binance) |
| 将历史行情下载到本地 | [历史回填](/provider-lake) · [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance) |
| 在本地验证订单撮合和资金变化 | [交易执行器](/provider-execution) · [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯模拟盘](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance) |

## 先跑一个现成示例

在仓库根目录，用 Node.js 24 和根 `package.json` 指定的 pnpm 版本安装依赖。下面的用例只检查插件注册和注销，不需要行情账户。

```bash
pnpm install --frozen-lockfile
pnpm --filter dsh-invest-provider-cninfo exec vitest run tests/index.spec.ts
```

打开 [<img class="package-icon" src="/blume-assets/content/_/9d6859a1a213ec40.svg" alt="" width="20" height="20" />巨潮资讯](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-cninfo)的 [`src/index.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-cninfo/src/index.ts)，对照 `tests/index.spec.ts` 看注册结果。插件启用后应有一个 `cninfo` 来源，撤销注册后列表恢复原状。这种只补充资料的来源无需维护自己的行情目录。

## 确定代码运行的位置

- **宿主端**　在 `src/index.ts` 通过 `ctx.invest` 注册数据源或数据集。请求签名、凭据、协议解析和错误分类留在提供商包内。使用注入的出站接口，使代理和超时配置生效。
- **浏览器端**　在 `src/client/` 动态注入 `invest`，检查所需功能可用后再注册组件。页面关闭时取消订阅，插件卸载时撤销注册。
- **共享定义**　来源 ID、周期和显示名称在包内共用。使用 `import type` 引用核心契约，避免把核心运行时和注册表再次打进插件。

## 接入工作台

用包自己的构建脚本生成产物，再在测试环境的插件页添加**具体包目录**。确认已启用 [<img class="package-icon" src="/blume-assets/content/_/ce58bd9bef1d7697.svg" alt="" width="20" height="20" />`dsh-invest`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest)。宿主端改动需要重启 DSH，浏览器端改动构建后刷新页面。若组合包已启用同名组件，请避免重复加载。

**查看界面示例 · 组合包中的插件组件**

![组合包中的插件组件](/blume-assets/content/content/_screenshots/07-extend.png)

实现完成后，按[测试与验收](/testing)检查行为和安装包。发布前先[区分独立插件与仓库发布流程](/publishing)。
