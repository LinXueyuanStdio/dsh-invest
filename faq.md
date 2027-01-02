---
title: 常见问题
description: 排查安装后找不到投资入口、工作台页面消失、有报价却没有 K 线等问题，了解哪些操作需要模型、如何找回工作区数据以及怎样检查更新。
search:
  keywords: [找不到投资, 安装失败, 检查更新]
---

## 安装与页面入口

**安装后找不到「投资」**

1. 在当前 DSH 的插件页找到 [<img class="package-icon" src="/blume-assets/content/_/618cb9d67442be76.svg" alt="" width="20" height="20" />`dsh-invest-workbench`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-workbench)，展开组件，确认核心 [<img class="package-icon" src="/blume-assets/content/_/ce58bd9bef1d7697.svg" alt="" width="20" height="20" />`dsh-invest`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest) 已启用。通过本地路径安装时要指向具体的包目录。
2. 核对安装环境。桌面应用和 Web 版分别管理插件，Web 版还要核对启动时的配置名。参见[安装步骤](/)。
3. 重启运行插件的 DSH，再刷新页面。先看右侧栏，左侧入口可以单独取消固定。

![插件详情里的组件列表](/blume-assets/content/content/_screenshots/06-faq.png)

在插件页检查组合包及其组件的启用状态。

**有「投资」，但没有自选或行情**

长按导航栏，检查页面是否被隐藏。如果自定义列表里也没有，检查对应组件。比如自选由 [<img class="package-icon" src="/blume-assets/content/_/8e05016c0de38df9.svg" alt="" width="20" height="20" />`dsh-invest-watchlist`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-watchlist) 提供。只装 [<img class="package-icon" src="/blume-assets/content/_/ce58bd9bef1d7697.svg" alt="" width="20" height="20" />`dsh-invest`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest) 时，组合包里的其他页面需要单独安装。

## 行情、模型与账户

**图表空白，自选却有价格**

自选可以用报价，图表还需要对应周期的历史 K 线。先核对两处的来源、市场和代码，再切到日线。如果只有实时更新中断，保留历史图，检查最后更新时间。参见[按现象排查行情](/data-sources#troubleshoot)。

**不能选模型，还能看盘吗？**

可以。搜索标的、手动维护自选、查看 K 线和画线都可以直接操作。用自然语言创建动态分组、刷新 AI 列或让模型判断公告时，才需要为相应任务提供可用模型。

**模拟盘为什么找不到交易账户？**

本地模拟盘的账户随执行会话创建。从 **策略** 打开原会话，在交易详情里查资金和持仓。新建会话会得到独立的模拟账户。参见[回测与交易](/trading#paper)。

## 工作区与版本

**换工作区后，自选和图表去哪了？**

先切回原工作区，再核对自选是全局还是工作区范围。工作区图表不会自动复制到新项目。迁移前请查看[存储位置和备份注意事项](/privacy#backup)。

**如何检查更新？**

打开 **设置 → 关于**，核对发布通道，再手动检查更新。`latest` 对应正式版，`next` 对应候选版。同一台机器切换通道后，检查结果可能不同。

## 仍然无法解决

在[项目问题区](https://github.com/LinXueyuanStdio/dsh-invest/issues)反馈时，附上 DSH 和插件版本、桌面或 Web 环境、复现步骤和错误提示。行情问题再附上可公开的示例代码、周期和发生时间。请先遮住账户、余额、密钥和带登录参数的网址。
