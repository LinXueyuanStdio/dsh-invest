# 13 · 布局状态：现状

> **状态（2026-12-02）：只写代码里真实存在的存储与内存状态。**
> 没有 layout store、没有布局落盘；窗口与页面栈 reload 归零。
>
> 本篇回答两件事：哪些"我这次怎么看"的偏好进了浏览器、键与失败行为是什么；
> 哪些状态还只在内存里。窗口模型与席位见 [04](./04-window-manager.md)。

## 1. 浏览器里已有的键

| 键 | 作用域 | 内容 | 失败行为 |
|---|---|---|---|
| `dsh-invest:nav:v1` | 全局一份 | 一级导航的顺序与显隐 | 读不到按注册顺序显示；写不进去时编辑器显示"不可用" |
| `dsh-invest:path:v1:<agent session>` | 按 agent session | 该会话上次停在哪个一级页面（无会话时退回无后缀的 `dsh-invest:path:v1`） | 读不到回到导航第一项；写失败不打断切页 |
| `dsh-invest:dataset:v1:<dataset>` | 按 dataset | 订阅数据的首帧快照；24h TTL、250ms 延迟写、全局最多 120 键 / 单值 256KB / 总量 2M 字符 | 读写静默失败；命中只影响首帧，真实请求随后覆盖 |
| `dsh-invest:watchlist:doc:v1:workspace:<path>` | 按工作区路径 | 自选文档的首帧缓存（`revision` + `source`） | 读写静默失败 |
| `dsh-invest:watchlist:fields:v1` | 全局一份 | 自选字段目录缓存 | 同上 |
| `dsh-invest-watchlist:row-view` | 全局一份 | 自选表的行模式 | 同上 |
| `dsh-invest-watchlist:split:v1` | 全局一份 | 自选页分栏比例 | 同上 |
| `dsh-invest-market:modules:v1` | 全局一份 | 行情页模块的显隐 | 同上 |
| `dsh-invest-market:datasets:v1` | 全局一份 | 行情 dataset 的首帧缓存 | 同上 |
| `dsh-invest-home:rankings:display:v1` | 全局一份 | 首页榜单的显隐 | 同上 |
| `dsh-invest:detail:{tab,last}:…:<agent session>` | 按 agent session | 详情浮层停的 tab / 最后一只标的（无会话时退回无后缀键） | 读写静默失败 |
| `dsh-invest:chart-executor-session:<agent session>␀<workspace>␀<executor>:<account>` | 按 agent session + 工作区 | 图表下单面板复用的手动执行会话 id；执行会话是工作区文件，不能跨工作区复用 | 读写静默失败 |

共同约定：

- 这些键都是"本机这一份界面"的偏好，丢了不致命；不跟账号、不跟备份。
- `localStorage` 的读写一律包 `try/catch`：隐私模式 / 配额满时读可能抛
  `SecurityError`，写可能失败；界面退回默认值，不把失败伪装成保存成功。
- 键名带 `v1`；换 payload 形状时换键，不猜旧 JSON 的版本。

## 2. 只在内存里的状态

| 状态 | 位置 | reload 后 |
|---|---|---|
| 浮窗列表、几何、最小化状态、`nextId` / `nextZ`、活动标的 | `invest/service.ts` 的 `scopes: Map<scopeKey, ScopeState>` | 归零；窗口不恢复 |
| 页面栈（打开的整页、活动席位） | `invest/pages.ts` 的注册表与栈 | 归零；只恢复 `dsh-invest:path:v1:<agent session>` 记的那一个一级页面 |
| 图表页内部的 tab（开着哪些图、当前是哪个） | 工作区文件 `.dsh/invest/charts/index.json` 的 agent session 桶 | 由文件恢复；图库本身仍按工作区共享，tablist 每个 agent session 各一份 |
| 图表文档、画线、指标、Pine 源码 | 工作区文件 `.dsh/invest/charts/<slug>/chart.json` | 由文件恢复 |
| 自选文档、策略文档 | 工作区文件 | 由文件恢复；浏览器缓存只服务首帧 |

因此今天没有"恢复上次的工作台"：窗口不会回来，页面栈里的深层页面也不会；
只有一级页面路径、导航顺序和首帧缓存会保留。

## 3. 与宿主 storage domain 的边界

`host/storage/domains.ts` 仍定义 `INVEST_DOMAIN`（`dsh_invest`、`per-record`），
`src/index.ts` 仍动态注入 `storageDomain`。D-17 的裁定是"用户数据改存工作区文件 + 全局文件，
这条路线退役"，但代码尚未删除；本篇不把退役写成已完成。

浏览器 `localStorage` 与宿主 storage domain 是两层：前者存查看偏好，后者在代码里仍是
自选 / 持仓等用户数据的实现（以文件为准的迁移还没落地）。

## 4. 不存在的东西

以下名字在本仓库里**没有实现**，读到旧文档或旧设计时不要去找：

- `client/invest/layout.ts`、`createLayoutStore`、`ScopeLayout`、`LayoutStore`
- `dsh-invest:layout:v1:<scopeKey>` 键、按工作区的布局分片
- 每分片 200ms 去抖、`flushAll` / `listLayouts` / 计数器播种
- `?dsh-invest-reset` 逃生口、布局版本迁移
- `DockSurface` / pane 树 / tab 容器（`dockkit` 只在 `package.json` 的 peer/dev 里，
  `src/` 无 import）

`dsh-invest:layout` 只作为旧文档里的名字存在；代码里没有这个键。
