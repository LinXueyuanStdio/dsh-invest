# 07 · 测试与验收：从单测到真实 DSH 截图

> 新增市场不是“接口能返回数据”就结束。判据是：**真实 DSH 页面里，用户能选中这个
> 市场、看到真实行情、点行切图，并且失败时看到可解释的状态。**
>
> 本页命令均在仓库根执行。

## 1. 四层测试（别把断言放错层）

| 层 | 命令 | 回答什么 |
|---|---|---|
| 单元/契约 | `pnpm --filter dsh-invest exec vitest run tests/host/feed/...` | request/parse/设置/normalize 对不对 |
| 产物 | `pnpm --filter dsh-invest run check:all` | 构建、类型、verify、verify:plugin、覆盖率 |
| 真实页面 e2e | `DSH_E2E_PATH=e2e/watchlist pnpm run e2e:run` | 在真 DSH + 真 provider 上点得通吗 |
| 视觉 | Playwright screenshot + 人工对照 | 深/浅色、窄屏、空态/错误态是否可读 |

## 2. 新增市场必须补的测试

### 2.1 Venue 纯函数

`packages/dsh-invest/tests/host/feed/feed.spec.ts`

- `request`：URL/参数/时间窗口/limit/编码（ticker 含 `/`/`-`/特殊字符）。
- `parse`：
  - 正常一行 → 正确 `FeedBar`；
  - 字符串数字；
  - 时间秒→毫秒（若上游是秒）；
  - 乱序/重复（`normalizeBars`）；
  - 缺列/非数 → 抛错（不能变 0）；
  - 可选 `volume/quoteVolume` 缺失；
  - 上游错误 HTML/空对象 → 抛错，由 HostFeed 折成 `upstream-error`。

### 2.2 注册/设置

`tests/host/feed/generic.spec.ts`

- `createVenues(DEFAULT_SETTINGS)` 的 **exact id 列表**（新增会变红，更新它）。
- 禁用后消失。
- `baseUrl` 覆盖只换 origin，路径不变。
- 全部禁用 → 空数组，不抛。

`tests/shared/settings.spec.ts`

- `BUILTIN_PROVIDERS` 默认启用/顺序。
- `normalizeSettings` 对缺失/坏字段退回预设。
- 自定义/直连源不回归。

### 2.3 图表/客户端

`tests/client/chart/mount.spec.tsx`

- `createVelaProviders` 含 `<venue>.host`。
- `tickerForProvider` 的映射（尤其 BTC→XBT 这类）。
- `.HOST` 文档标的解析/切图/保存。

`tests/client/chart/page.spec.tsx`

- 设置加载后 `ensureProviders` 被调用。
- 当前数据源文案/状态行。
- 切换失败有可见错误（不是空白）。

`tests/client/apply.spec.tsx` / preferences

- 设置页出现新 provider 行；开关/baseUrl/代理/设为当前不破版。

### 2.4 自选

`tests/host/watchlist/feed-quotes.spec.ts`

- 1m + D 读取；D-1 前收；今日 OHLC/volume；`quoteVolume`/`amount`；
- 失败 → stale/可读状态，不伪造。

`tests/client/surface.spec.tsx` / `grid.spec.ts` / `grouping.spec.ts`

- 加新 venue 的 `venue:ticker` 行；
- 筛选/分组/聚合不误分类；
- 10k 行仍虚拟化。

## 3. 真实 e2e（必须）

当前 e2e 入口：

```bash
DSH_E2E_PATH=e2e/watchlist pnpm run e2e:run
```

`scripts/e2e.mjs` 会：

- 建临时 `DSH_HOME` + 临时工作区；
- 注册 `dsh-invest` 与 `dsh-invest-watchlist`；
- 把临时 `settings.json` 指向真实 Binance 公共端点（**不是本地 mock 行情**）；
- 启 `dsh web --no-open`，把带 token 的 URL 交给 Playwright。

新增市场时：

1. 如果新源是 e2e 可访问的公开端点，把临时 settings 配到新源，或新增一个
   e2e 配置（不要起本地模拟行情服务）。
2. 新增/修改故事文件 `e2e/watchlist/xx-<market>.spec.ts`：
   - 打开自选；
   - 通过搜索/手动输入加入 `venue:ticker`；
   - 断言真实价格/涨跌幅格式、走势、状态（不绑定某一刻价格）；
   - 点行 → 图表标题/数据源切到新市场；
   - 截图到 `testInfo.outputPath()`。
3. 如果 CI 无网络/无该市场许可，明确写“手动验证”，**不要**提交假 provider。

现有故事：

- US-1 打开/浏览、US-2 增删、US-3 排序/详情、US-4 持久化/工作台、
  US-5 窄屏/主题/语言、US-6 10k、US-7 投资 tab、US-8 批量加入、US-9 行模式/分组。
- 新市场至少复用 US-8（加入）与 US-7（投资 tab）的模式。

## 4. 视觉验收

每个新市场至少截：

1. 设置 → 数据源：新 provider 行（含 baseUrl/开关/代理）。
2. 自选表：新 venue 的标的（深色 + 浅色）。
3. 图表：`.HOST` 标的 + 状态行（数据源、asOf/stale）。
4. 失败态：错误/无数据/不支持周期至少一种。

截图放 `artifacts/` 或 `.tmp/`，不要提交大图；文档/PR 里给路径。
对照 `docs/watchlist/screenshots/` 的 UI 基线；新市场不应破坏表格/工具栏。

## 5. 门禁命令

```bash
# 核心（类型/构建/verify/verify:plugin/覆盖率）
pnpm --filter dsh-invest run check:all

# 自选插件
pnpm --filter dsh-invest-watchlist run check:all

# e2e（真实 provider）
DSH_E2E_PATH=e2e/watchlist pnpm run e2e:run

# 根链路（含 pine；CI 用）
pnpm run check:all
```

注意：

- 核心覆盖率是棘轮：statements/lines 100%，branches 约 95%。新增分支要有用例，
  不要用 `skip` 或降低阈值。
- `pnpm-lock.yaml` 改动要以 CI 的干净安装为准；不要在本地用
  `minimumReleaseAge=0` 得出的结果宣称绿（见 AGENTS.md）。
- 不要提交 `node_modules`、临时 DSH home、截图大文件。

## 6. 失败状态验收

新市场必须能回答：

- 上游超时 → 可重试错误（不是永久 loading）。
- 429 → 限速提示/稍后重试。
- 不认识 symbol → `not-covered`（404），不是 500。
- 无 1m 线 → 明确“只有日线/延迟”，不画假分时。
- 非交易时段 → 显示休市/无数据（如果实现了 session），不把上一根当实时。

## 7. 验收清单

- [ ] 四层测试都有新增/更新
- [ ] exact venue 列表测试已更新
- [ ] 真实 e2e 至少 1 条新市场故事（或明确手动）
- [ ] 深/浅色 + 错误态截图
- [ ] 无 mock 行情进入产品路径
- [ ] `check:all` + e2e 绿
- [ ] 文档（本目录）对应清单已勾
