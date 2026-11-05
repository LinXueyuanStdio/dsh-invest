# 标的详情：真实 DSH 用户故事

这个目录存的是「标的详情」面板在**真的 DSH 页面**里点出来的验收轨迹：
点顶栏面板按钮 → 标题位置的三个 tab → 资讯/简况/盘口的内容与状态，每一步留截图。

它不替代组件测试：组件测试回答「组件画对没有」，这里回答「用户点得到、Host 路由通、
轮询会停、刷新后 tab 还在」。数据用 `page.route` 注入固定信封，避免东财/腾讯当天
返回什么影响断言；真实 provider 烟测单独 opt-in。

## 运行

```bash
pnpm run build:all
DSH_E2E_PATH=e2e/stock_detail node scripts/e2e.mjs
# 只跑一条
DSH_E2E_PATH=e2e/stock_detail/01-open.spec.ts node scripts/e2e.mjs
# 真实 provider（需要公网 + 东财/腾讯可用）
DSH_E2E_REAL_DETAIL=1 DSH_E2E_PATH=e2e/stock_detail/08-real-provider.spec.ts node scripts/e2e.mjs
```

e2e runner 已经把核心 + 腾讯 + 东财 + 其余 provider 装进临时 web profile，项目里
不需要再注册。截图写在 `e2e/stock_detail/screenshots/`（提交时只留关键帧），
运行期全量在 `artifacts/e2e/results-<runId>/`。

## 用户故事

| ID | 故事 | 点击轨迹 | 关键断言 | 截图 |
|---|---|---|---|---|
| US-1 | 打开面板与三个 tab | 顶栏「标的详情」→ 资讯 → 简况 → 盘口 | 面板可见；三 tab；默认资讯；`data-venue=tencent` / `data-ticker=600519` | `s1-open`、`s1-news`、`s1-profile`、`s1-depth` |
| US-2 | 资讯列表与加载更多 | 第一页 2 条 → 「加载更多」 | 2 条 → 3 条；外链 `target=_blank`；更多按钮消失 | `s2-news`、`s2-news-more` |
| US-3 | 简况 15 段与折叠 | 简况 → 全部展开 → 点 warning 重试 | 15 段；前 3 段默认展开；全部展开后 s15 也展开；warning 可见 | `s3-profile`、`s3-profile-expanded`、`s3-profile-warning` |
| US-4 | 盘口五档与轮询 | 盘口 → 等 3s 轮询 → 关面板 | 五档顺序；最新价 10.00→11.00；关闭后请求数不增 | `s4-depth`、`s4-depth-poll` |
| US-5 | 空态 / 错误 / 重试 | not-covered → 502 → 点重试 | 404 空态；502 错误卡；重试后出现资讯 | `s5-empty`、`s5-error`、`s5-retry` |
| US-6 | tab 持久化与切标的 | 简况 → reload → 切 000001 | `chart.json` 的 `extensions.dshInvest.detail.activeTab=profile`；reload 仍简况；000001 仍简况 | `s6-persist`、`s6-reload`、`s6-switch` |
| US-7 | 窄面板 | viewport 560 | 无横向滚动；面板仍可读 | `s7-narrow` |
| US-8 | 真实 provider（opt-in） | 真实 600519 三 tab | 三个 tab 都 ready；来源腾讯/东财 | `s8-real-*`（只有 `DSH_E2E_REAL_DETAIL=1` 才生成） |

## 测试数据策略

| 需求 | 做法 |
|---|---|
| 确定性 | `page.route('**/dsh-invest/detail/*/<ticker>/<section>*')` 注入固定信封；mock 只匹配 600519，避免默认 BTCUSDT 的初始请求消费序列 |
| 符号准备 | `seedTencentSymbol` 优先用 chart API 把 `symbol` 写成 `TENCENT.HOST:600519`；已经是这只票就不 reload（reload 会提前消费 route 序列）；API 失败回退 symbol picker |
| 不绑价格 | 只断言出现/顺序/计数/状态；盘口用固定 10.00/11.00 |
| 请求证据 | 轮询故事统计 depth 请求数；关闭面板后等 4s 断言不再增长 |
| 持久化证据 | 读临时工作区 `.dsh-invest/charts/*/chart.json` 的 `extensions.dshInvest.detail.activeTab` |
| 截图 | 关键帧 `e2e/stock_detail/screenshots/`；运行期全量在 `artifacts/e2e/results-*` |

## 已知缺口（不假装通过）

- **自定义 candle 涨跌色的点击故事**：Vela 设置对话框里的颜色控件没有稳定
  `data-testid`/accessible name，硬点会绑在 Vela DOM 上。颜色读取与
  `onConfigChanged` / `theme:changed` 由 `tests/client/detail-vela-colors.spec.ts`
  和 `stock-detail-panel.spec.tsx` 钉住；e2e 只覆盖面板本身。
- **主题切换故事（US-9）暂未落成**：属于同一类「Vela 设置控件没有稳定选择器」；
  颜色/主题订阅由组件测试覆盖，等 Vela 暴露稳定选择器再补点击故事。
- **真实 provider 的失败路径**：08 只有 opt-in；网络/风控失败时按 skip 处理，
  不把「今天东财封了」写成界面回归。
- **非 A 股 provider**：它们各自在自己的 e2e 目录里加故事（见
  `docs/superpowers/specs/2026-11-06-stock-detail-provider-handoff.md`）。
