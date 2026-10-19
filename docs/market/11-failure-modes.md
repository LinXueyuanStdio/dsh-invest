# 11 · 失败模式与反模式（新增市场时最容易踩的坑）

> 这些不是假想，是本仓库近几轮实际出现过的故障类型。新增市场时先扫一眼，
> 比事后 debug 便宜。

## 1. 数据/契约

| 反模式 | 症状 | 正确做法 |
|---|---|---|
| 在客户端直接 `fetch` 上游 | 两套缓存/限速，代理/凭据失效，e2e 用 mock 才能过 | 只走 `HostFeed` / `/dsh-invest/data/:venue/bars` |
| 把“缺字段”补 0 | 图上出现 0 价格/0 成交额，看起来像真实数据 | `numberOf` 抛错 → `upstream-error`；缺就 `—` |
| 时间秒/毫秒不统一 | 图跑到 1970 年 / 时间轴错位 | `parse` 内统一 epoch ms |
| 把 `last`/游标当 bar | 多一根假 K 线 | 只取 OHLC 数组；游标单独处理 |
| 未知 symbol 当 500 | 用户以为源挂了，反复重试 | `notCoveredStatus` → 404；HTTP 200+error 要先设计 `classify` |
| 一次请求把上游打死 | 429/封 IP | 尊重 `maxLimit`/rps/concurrent；HostFeed 单飞/缓存 |
| 所有市场共用一个 ticker | BTC/ETH 能看，其他全错 | 每个 venue 明确 ticker 映射；`.HOST`/`venue:ticker` 三层一致 |
| 用 `volume×price` 冒充真实 quoteVolume | 成交额与交易所对不上 | 有 `quoteVolume` 用；没有标近似/留空 |
| 把 stale 当日线实时 | 用户按旧价决策 | `asOf/stale` + 状态词 |

## 2. 注册/设置

| 反模式 | 症状 | 正确做法 |
|---|---|---|
| 只加 `BUILTIN_FACTORIES`，没加 `BUILTIN_PROVIDERS` | 数据层有，设置里没有，用户选不到 | 两处都加；normalize/默认值测试 |
| 只加设置，没加 `.host` provider | 设置里能选，图表空白 | `createVelaProviders` + `tickerForProvider` |
| 内置/自定义 id 冲突 | 后注册覆盖前者/静默失效 | 注册表拒绝重复；测试覆盖 |
| 禁用没生效 | 关掉后仍在拉数 | `createVenues` 只收 enabled；客户端注销 |
| 默认 `activeProvider` 被新源抢走 | 老用户打开图表换市场 | 保持默认第一个；显式迁移 |
| 代理/凭据写到全局 | 一个源配错影响所有源 | 每 provider 的 proxy/凭据引用 |

## 3. UI/自选

| 反模式 | 症状 | 正确做法 |
|---|---|---|
| 新 venue 默认落进 `stocks` | 筛选/分组错误 | 扩展 `assetOf`/provider 元数据，别靠默认分支 |
| 把新 venue 加进 `CRYPTO_VENUES` 就完事 | market type/聚合可能错 | 同时检查 `marketOf`/`venueOf` |
| 自选直接读交易所私有接口 | 需要 key、绕过缓存、代理失效 | 只读 HostFeed |
| 给没有 quote 的 venue 复用 Binance 价 | 跨市场假价 | 每个 instrumentId 精确 quote；没有就 `—` |
| 批量加入只支持一个固定交易所 | 新市场加不进 | 目录/venuesOf/existingIds 一起改 |
| 10k 行改成全量渲染 | 卡死 | 保持虚拟化/可见窗口取 quote |
| 新列/图标引 CDN | 离线/网络失败白屏 | 本地资源/内联 SVG |

## 4. 布局/CSS（近期真实故障）

| 故障 | 根因 | 修复 |
|---|---|---|
| 表格被压成 120px，只显示一行 | 新弹窗根类 `.dsh-invest-watchlist-add` 与底部添加栏同名，后定义的弹窗 `height:min(760px…)` 把添加栏撑高，flex 把表格挤没 | 弹窗改名 `adddialog`；所有新组件类名必须唯一前缀/后缀 |
| Grid 只画第二行 | 容器先隐藏（0×0）再最大化，虚拟化窗口算错 | 等容器有尺寸再挂 React；布局稳定后 `updateRows`/重算 |
| 分组标题出现但数据行消失 | section 行改变了行高/索引 | 固定 section 行高；行号→membership 映射测试 |
| 弹窗/菜单被裁切 | portal 到 `body` 后继承不到主题/容器查询 | 给 portal 根挂 CSS 变量；位置 clamp |
| 浅色主题白底黑字/深色白块 | 只写死深色 | 只用宿主 token + fallback，明暗都截图 |

## 5. 测试/验收

| 反模式 | 症状 | 正确做法 |
|---|---|---|
| 用本地 mock 行情服务 | e2e 绿但真实源不通 | 真实 provider；fixture 只用于单测 |
| 只跑单测不跑页面 | 类型对、页面空 | 真实 DSH + Playwright |
| 用 `skip`/降覆盖率过门禁 | 技术债 | 补测试；棘轮不降 |
| 截图不是当前 HEAD | 看起来好，实际回归 | 截图前 build + 重启/刷新；记录 commit |
| 多 agent 并发改共享文件 | 代码互相覆盖 | 按 08 的所有权表串行/集成 |
| 只测成功路径 | 429/未知 symbol/休市全崩 | 四类错误各一条 |

## 6. 一条总原则

**新增市场 = 加一格能力，不是加一条分支。**
凡是出现“如果是这个 venue 就特殊处理”的代码，先问：它能不能变成 Venue 数据/
provider 元数据/客户端目录字段？能，就别写 if。
