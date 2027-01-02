---
title: 核心配置字段
description: 查找核心插件的配置字段、取值和默认值，区分可在线修改的用户偏好与仅在 cordis.yml 中设置的日志、场景选源和执行会话恢复参数。
---

{/* 由 scripts/gen-reference.mjs 生成，不要手改 */}

以下字段属于核心插件 [<img class="package-icon package-entry" src="/blume-assets/content/_/ce58bd9bef1d7697.svg" alt="" width="20" height="20" loading="lazy" />`dsh-invest`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest)。数据提供商的密钥和网络代理另见[配置数据源](/data-sources)。

## 可在线修改的偏好

| 字段 | 取值 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `colorScheme` | `cn` \| `intl` | `cn` | cn 为红涨绿跌，intl 为绿涨红跌。 |
| `experienceImprovement` | `boolean` | `true` | 参加体验改善计划。关闭后仍保留本机诊断日志。 |
| `externalLinkOpening` | `browser` \| `in-app` | `browser` | 使用系统浏览器或应用内浏览器打开外部链接。 |
| `injectInvestAction` | `boolean` | `true` | 为助手注册 invest_action 工具。关闭后仍可手动操作界面。 |
| `panelSwitch` | `switch` \| `ask` | `switch` | 后台会话请求打开面板时，直接切换或先询问。 |
| `pinToSidebar` | `boolean` | `true` | 在左侧栏显示投资工作台入口。 |
| `sessionPanelViews` | `string` | `{}` | 在插件详情页为每个会话面板视图选择显示范围。默认在所有工作区显示，也可全部隐藏或只在勾选的工作区显示。 |
| `updateChannel` | `latest` \| `next` | `latest` | 检查正式版（latest）或候选版（next）更新。 |

## 部署配置（cordis.yml）

| 字段 | 取值 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `logLevel` | `off` \| `error` \| `warn` \| `info` \| `debug` | `info` | 宿主日志的最低记录级别。off 关闭日志。 |
| `otlpEndpoint` | `string` | 空字符串 | OTLP 日志接收地址。留空表示未配置。 |
| `restoreOnBoot` | `boolean` | `false` | 宿主启动时自动接管仍在运行的执行会话。关闭时在打开页面后恢复。 |
| `sceneSelection` | `auto` \| `declared` | `auto` | auto 根据可用性选源，declared 按声明顺序取首个候选。 |
| `telemetry` | `off` \| `local` \| `otlp` | `local` | 核心诊断事件的记录方式。云端跟踪插件另有端点配置。 |

部署配置不在插件偏好表单中显示，修改后需要重新加载插件。诊断数据的去向和退出方式见[数据存储与隐私](/privacy)。

**工作台设置还包括回放等页面选项。**

![工作台设置还包括回放等页面选项。](/blume-assets/content/content/_screenshots/22-config.png)
