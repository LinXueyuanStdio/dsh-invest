---
name: writing-dsh-invest-app
description: 在 dsh-invest 仓库新建、扩展、评审或排查工作台应用插件（apps/dsh-invest-app-*）时使用。覆盖前端一级导航和页面栈、scene 订阅、mux 复用、缓存和行情历史，后端场景选源与聚合、AI 动作，以及 UI、E2E、icon.svg、README 和打包。单独接入外部数据源用 writing-dsh-invest-provider。
---

# 开发 dsh-invest 应用

从一条用户操作开始。写清用户从哪里进入，看到什么数据，切换哪个条件，下一步点哪里。为每块数据确定**语义、参数、单位、时间、允许的旧值、缺数据时还能做什么**。改已有应用时只追这条路径，不顺手重搭包。

先读根 [AGENTS.md](../../../AGENTS.md) 和可用的本地架构文档（`docs/architecture/08-engineering.md` 及相关主题篇）。私有文档未随检出时，以下链接直接指向公开类型、实现和测试。优先核实当前实现，尤其是注释中的旧回退路径。

## 从零创建应用

已有应用直接按下表找入口。新建应用时从仓库根运行[创建命令](../../../templates/README.md)。以下用 `sentiment` 举例，实际使用未占用的 slug。遇到同名目录先检查内容，保留用户改动。

```sh
pnpm create:app sentiment
pnpm install
pnpm --filter dsh-invest-app-sentiment run check:all
```

1. 在 `apps/dsh-invest-app-sentiment/` 里改生成包。核对 `src/index.ts` 的场景声明与绑定、`src/client/index.tsx` 的导航入口。先验证初始场景 `sentiment:sentiment` 能消费工作台自带的 `alternative-me:fear-greed`，再替换成目标数据。改参数或载荷时同步修改校验、订阅和测试。
2. 从仓库根向已启用工作台的同一开发 profile 添加包，例如 `dsh plugin --profile web add ./apps/dsh-invest-app-sentiment`。重启 DSH 并刷新。在「市场情绪」核对最新读数、分类、UTC 日期和来源。切换 7、30、90 日，确认查询范围随选择改变，失败时能重试。离线夹具只能证明相应的本地行为。
3. 定制后按[验证指南](references/verify.md)复测，更新双语展示名、图标和使用说明。脚手架生成私有包，保留在工作台整合包和正式发布计划之外。

## 按任务进入

| 改什么 | 先读 | 完成时能回答 |
|---|---|---|
| 新建独立应用、改清单或商店展示 | [包结构、图标与 README](references/package.md) | 两半是否从同一包加载，用户如何安装、找到和使用它？ |
| 后端选源、增加数据、聚合、动作 | [后端](references/host.md) | 谁声明 scene，哪些 dataset 真能供数，缺源和超时如何处理？ |
| 前端取数、首屏、断线、分时或报价 | [前端数据](references/client-data.md) | 哪个公共接口负责订阅，旧帧如何恢复，什么时候退订？ |
| 导航、详情、布局、移动端和交互 | [前端 UI](references/client-ui.md) | 两个席位、窄屏、切语言、返回和卸载是否正常？ |
| 验证、排障、准备交付 | [定向测试和 E2E](references/verify.md) | 哪条证据证明真实供数、恢复、交互和打包？ |

新应用注册一级导航时，`order` 通常选 **50 左右**，让入口排在「策略」和「我的」之间。选值前核对[已有应用的顺序](references/client-ui.md)。

开发涉及 dataset、scene 或消费页面时，沿用 [全链路接入记录](../writing-dsh-invest-provider/references/02-provide-data/dataset-chain.md) 和 [D1–D9 验收](../writing-dsh-invest-provider/references/10-checklists/06-dataset-and-config.md)。复用已有供数时标明责任包和可复用证据。新增外部协议、凭据或交易所切面交给 [provider 技能](../writing-dsh-invest-provider/SKILL.md)。只加首页卡片或详情 tab 时选[对应扩展面](../writing-dsh-invest-provider/references/03-provide-ui/README.md)，无需新建一级应用。

## 先找能复用的路径

1. 搜页面已用的 scene、声明、绑定和源定义，比较请求范围与真实载荷。语义相同直接订已有 scene，写明它依赖哪个插件。已有 dataset 缺合适场景时，应用 host 声明和绑定。只有需要跨源组合、业务计算或目录查询时才考虑应用自有 dataset。
2. 同名的 `invest` 在两半是两套服务。后端从 `dsh-invest` 导入类型，运行时从注入的 `InvestSeam` 注册。前端从 `dsh-invest/client/service` 导入类型，运行时用 `InvestWorkbenchServiceLike`。两边各管注册与撤销，应用不导入核心私有实现或其他包的源码。
3. **业务数据只订 `invest.data.scene`，单源也一样。** 选源在宿主。行报价、线历史和图表扩展各有专用入口。禁止另开 WebSocket、前端轮询或用 dataset 缓存兜底。先分清订阅和快照，再设计首屏。
4. 用真实工作台走完主操作和失败恢复。按改动范围验证，记录未验证项。遵守根目录的 main、定向测试和只提交自己改动的约定。

## 两条可跟读的路径

- **消费公共数据**。从[世界的场景和绑定](../../../apps/dsh-invest-app-world/src/index.ts)追 `world:snapshot` 到[首屏预热](../../../apps/dsh-invest-app-world/src/client/prewarm.ts)和[订阅 hook](../../../apps/dsh-invest-app-world/src/client/use-dataset.ts)。换年份时关注新旧请求身份。
- **组合多种能力**。从[产业链的装配](../../../apps/dsh-invest-app-industry-chain/src/index.ts)追 `chain:members` 到[成分聚合](../../../apps/dsh-invest-app-industry-chain/src/catalog.ts)，再追 `chain:focus` 到[页面栈](../../../apps/dsh-invest-app-industry-chain/src/client/index.tsx)。新建应用时只借用需要的接线方式，避免带入样例的三维渲染依赖和业务标识。
