# 10 · 新增市场一页纸清单

> 复制到 issue/任务卡，逐项勾。任何一项“跳过”都要写理由，不能静默消失。

## A. 方案（动手前）

- [ ] 市场名/venue id/provider id 定稿（小写、URL 安全、无 `.`/`:`）
- [ ] 只做行情，还是也要交易？（只做行情 → 读完 02/03/04 即可）
- [ ] 上游端点/协议/认证/限速/许可/ToS 已核实（写来源与日期）
- [ ] 时区、币种、交易时段、是否 7×24 已写清
- [ ] 资产类别（`ASSET_CLASSES` 之一）与市场类型（spot/perp/...）定稿
- [ ] ticker 映射（大小写、分隔符、`BTC→XBT` 等特例）定稿
- [ ] 支持的 timeframe / maxLimit / 返回字段（含 quoteVolume）定稿
- [ ] 是否需要交易日历/复权/合约乘数/结算；需要则先补模型
- [ ] 路线 A（核心内置）还是路线 B（provider 插件）；B 需先等 06 的扩展点
- [ ] 失败语义：未知标的/限速/超时/无 1m/休市 各显示什么

## B. 数据层（02）

- [ ] `Venue` 六字段齐全；`request` 纯 URL 拼接；`parse` 纯函数
- [ ] `numberOf` 读数字；缺列/非数抛错（不补 0）
- [ ] 时间统一 epoch ms（秒→ms 在 parse 内）
- [ ] `normalizeBars` 处理乱序/重复
- [ ] `notCoveredStatus` 准确；200+error 的情况已决策
- [ ] `quoteVolume` 有则传、无则留空
- [ ] `BUILTIN_PROVIDERS` / `BUILTIN_FACTORIES` / `VENUES` 一致
- [ ] 禁用后 venue 消失；baseUrl 可覆盖
- [ ] 测试：request/parse/错误/窗口/exact list

## C. 图表（03）

- [ ] `HostVenue`、`hostProviders`、`createVelaProviders` 加 `.host`
- [ ] `tickerForProvider` 映射 + 测试
- [ ] `.HOST` 文档标的、路由 venue、自选 venue 三处一致
- [ ] 设置页可开关/改 baseUrl/代理/设为当前
- [ ] 禁用后不注册 `.host`；切图/保存/状态行正常

## D. 自选（04）

- [ ] `venue:TICKER` 可加入/读取；重复添加提示
- [ ] 1m/D 读取正确；D-1 前收/quoteVolume/amount 正确
- [ ] stale/延迟/错误态可读；不伪造实时
- [ ] 点行 → 图表 `.HOST` 切换（tab + 投资侧栏）
- [ ] 筛选：资产类别/交易所/市场类型/仅置顶正确
- [ ] 分组/聚合：Venue/Asset/Market 正确；不误合并
- [ ] 批量加入：目录/映射/已存在勾选正确
- [ ] 10k 长列表不回归

## E. 交易（仅当要做，05）

- [ ] 行情与交易路径分开；行情无凭据
- [ ] executor/account id（自动生成+校验）/mode/risk 设计完成
- [ ] 凭据不入日志/文件/浏览器；live 默认人工审批
- [ ] 订单幂等/对账/断线恢复/限额测试
- [ ] 新市场规则（session/contract/settlement）只有一份

## F. 测试/验收（07）

- [ ] 核心 `pnpm --filter dsh-invest run check:all` 绿
- [ ] 自选 `pnpm --filter dsh-invest-watchlist run check:all` 绿
- [ ] 真实 e2e：新市场故事（加入 → 有价 → 点行切图）
- [ ] 没有本地 mock 行情服务进入产品路径
- [ ] 深色/浅色/错误态截图
- [ ] 全量 `DSH_E2E_PATH=e2e/watchlist pnpm run e2e:run` 绿
- [ ] 文档本目录对应页更新/勾完

## G. 合并

- [ ] 只提交自己改的文件；未覆盖别人改动
- [ ] commit message：`feat(market): add <venue> ...`
- [ ] 报告：commit hash、命令结果、截图路径、剩余风险
- [ ] 共享文件（settings/venues/chart-page/add-symbol）无并发冲突
- [ ] 没有 `skip`、没有降低覆盖率、没有 `any` 逃逸

## 快速判定表

| 症状 | 查 |
|---|---|
| 设置里没有新源 | `BUILTIN_PROVIDERS` / normalize |
| 有设置但图表没数据 | `.host` provider / ticker 映射 / route |
| 自选加不进 | `venue:TICKER` 映射 / quote 1m+D |
| 价格是 `—` | venue 读失败 / code 映射 / stale |
| 新市场被分到 stocks | `grouping.ts` 的 `assetOf` |
| e2e 绿但页面空白 | 用了 mock / 没建会话 / tab 空 |
| 表格被压扁 | CSS 类名冲突（如 `.add`） |
| 覆盖率红 | 新分支缺用例；不要降阈值 |
