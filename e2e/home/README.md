# home —— 首页用户故事

首页是投资 tab 的默认落点（`home`，`order: 0`）。这套故事覆盖「首页壳 + 两个内建卡片面 + 下游注入的 tab」：
头像/搜索/消息、可注入 tablist、滑页/粘滞/视差、发现页卡片网格与详情栈、自定义布局、
热榜(与发现页**同一个卡片面**，board = hotboard:同花顺人气榜 + 东财 7×24)与它的「查看更多」整页、
以及**每张卡片的详情页**。

上游是 `e2e/fixtures/mock-viben.mjs`（真实 HTTP，固定演示数据；`scripts/e2e.mjs` 把
Viben 的 `baseUrl` 指过去）与东财、腾讯、新浪、同花顺的公开端点。所以断言可以落到可读文案
与形状，但**不**绑定真实 Viben 部署的排序/计数，也不绑定某一刻的行情数字。

| 故事 | 用户轨迹 | 关键断言 | 截图（`testInfo.outputPath`） |
|---|---|---|---|
| `01-home` | 打开首页 → 切关注看登录 → 滑动切 tab → 滚动看粘滞/视差 → 搜索 → 消息 → 浏览器 OAuth 登录/退出 | 4 个 tab；匿名首屏先给内容；tab 条粘在顶部且头部淡出；搜索结果与登录态；深色/320 仍可读 | `home-top.png`、`home-scrolled.png`、`home-search.png`、`home-messages.png`、`home-login.png`、`home-signed-in.png`、`home-login-dark.png`、`home-login-320.png`、`home-dark.png`、`home-narrow.png` |
| `02-discover` | 进入「发现」→ 看 10 张真卡（今天炒什么来自本地 mock Viben；日历数据来源华尔街见闻；成交趋势来自腾讯公开日线；全球机会来自新浪全球快照）与 0 个非真卡位置 → 点卡片进详情 → Esc 返回 → 数据中心卡的入口/标题切到行情页 → 自定义首页关一张卡/下移 → 保存 → 刷新 → 恢复默认 → 搜索浮层 → 全部关掉看空态 → 深色/390 窄屏 | 10 张真卡 `data-available="true"` 且至少一张真的取到数据；0 个占位；今天炒什么的 6 行来自 mock；成交趋势卡挂上且有截图；全球机会卡挂上，就绪时七个资产 + 「数据来源：新浪财经」，详情七行；数据中心是静态入口（4 个入口、0 个标的行），入口与标题都落到行情页；masonry 是 grid 且末尾是「自定义首页」；保存后网格立刻变、刷新后仍在；搜索落到 ready/empty/warming 之一；空态有出路；窄屏单列不横向溢出 | `us2-discover.png`、`us2-viben-today.png`、`us2-viben-detail.png`、`us2-turnover.png`、`us2-global.png`、`us2-global-detail.png`、`us2-calendar.png`、`us2-ma.png`、`us2-ma-detail.png`、`us2-detail.png`、`us2-data-center.png`、`us2-data-center-card.png`、`us2-data-center-page.png`、`us2-customize.png`、`us2-search.png`、`us2-empty.png`、`us2-dark.png`、`us2-narrow.png` |
| `04-trending` | 进「热榜」→ 看 masonry 里的两张默认卡（同花顺前 10 名 / 7×24 快讯）→ 点卡内「查看更多」进整页榜单 → 返回 → 自定义热榜关掉快讯并保存 → 恢复默认 → 深色/窄屏 | 面板里是 masonry(grid)；两张卡 `data-card-id` = `dsh-invest-home:hot` / `dsh-invest-home:wire`，来源标注来自宿主注册的元数据；两卡各有真实行、涨跌幅是形状；整页 50 行且覆盖整个投资面板；返回后回到网格；「自定义热榜」关掉一张卡后网格立刻少一张，恢复默认后回来；深色可读、窄屏不横向溢出 | `hot-tab.png`、`hot-page.png`、`hot-page-end.png`、`hot-customize.png`、`hot-dark.png`、`hot-narrow.png` |
| `05-card-details` | 发现页按顺序点开全部 10 张卡 → 每页详情首屏（页面自身可滚时再滚到底补一张）→ 数据中心卡进行情页后从导航回首页 | 10 张卡都点得开；详情都画出了内容；返回键退栈后回到网格；每页留图（含长页的 `-end`） | `card-<序号>-<card-id>.png`，如 `card-1-eastmoney-today.png`、`card-9-eastmoney-calendar.png`、`card-10-data-center.png`（长页另有 `-end`；结尾补一张 `card-9-eastmoney-calendar-dark.png` 守住深色底） |
| `06-page-stack-gesture` | 390×844 触摸屏：点开热股卡详情 → 从左缘右滑（不松手看跟手）→ 松手退栈 → 重开 → 从中间右滑不误触 → `history.back()` 退栈 | 跟手时 `data-dragging="true"` 且 sheet 右移、页面仍在；松手后整页层消失、底页不再 `inert`；非左缘手势不退栈；浏览器后退退栈 | `mobile-swipe-following.png` |
| `07-wide` | 1440 的右栏看两列 → 点右栏全屏键 → 窗口拉到 2400 / 3000 | 网格按**容器宽度**涨列：右栏 2 列、全屏 4 列、2400 六列、3000 八列；每一步卡片两两不相交、面板不横向溢出；末尾动作条收窄居中；信息流到位时是 ≥2 列的网格 | `us7-panel-2col.png`、`us7-wide-6col.png`、`us7-wide-8col.png` |
| `08-trending-wide` | 1440 点右栏全屏 → 进「热榜」→ 看两张卡并排 → 点「查看更多」→ 拉到 1960 | 两张卡同顶边、左右分列（不重叠）；masonry 在宽容器里用 auto-fit（两张卡各占一半，不挤在左侧）；整页 50 行 1440 两栏、1960 三栏；面板不横向溢出 | `us8-trending-1440.png`、`us8-hot-page-1440.png`、`us8-hot-page-1960.png`、`us8-trending-1960.png` |


## 跑

```bash
# 第一次/改过 src：先构建（会重建所有包的 lib/）
DSH_E2E_PATH=e2e/home pnpm run e2e

# 已构建过，只重跑
DSH_E2E_PATH=e2e/home/02-discover.spec.ts pnpm run e2e:run

# 只跑一条标题
DSH_E2E_GREP='US-2' pnpm run e2e:run
```

**需要公网**（东财的排行榜/涨停池、腾讯的日线、新浪的全球快照）。没有网络时真卡会
落到 `data-card-state="error"`，`02-discover` 会在「十张真卡至少一张取到数据」处
失败 —— 那是数据面的失败，不是布局的。
数据中心卡本身不需要网络（没有 dataset），但它切到的行情页会自己取数。
Viben 的登录、关注/推荐两个 tab 与今天炒什么卡都走 mock，不需要公网。

## 已知边界

- 卡片五态里的 `loading` / `error` / `stale` **不**在 e2e 里造（要上游时序或失败注入）：
  五态分派在首页、东财与 Viben 的 vitest 里，e2e 只证明真页面上用户看得到什么。
- 自定义弹窗的**只读态**（布局同步不可用）同样需要注入失败，e2e 只覆盖可写路径。
- 搜索只有在目录索引已经建好时才会出结果；刚启动的运行多半是
  `warming`/`empty`，所以故事接受这三种落定状态，命中时才顺带点开第一条。
- 本目录已登记进 `.github/workflows/e2e.yml` 的 `SUITES`（id `home`）与
  `e2e/README.md` 的套件表。CI 的 push/PR 默认集仍只跑 `watchlist`;手动 `all`
  或 `home` 才会跑这里。
