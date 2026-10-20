# 图表标签页：真实 DSH 点击验证

多图（`.dsh-invest/charts/{slug}/chart.json`）是「一份文件一张图」的界面。这里存的
是在**真的 DSH 页面里点出来**的轨迹，并且除了界面断言，还用 `DSH_E2E_WORKSPACE`
直接读磁盘 —— 「关 tab 不删文件」「删除进回收站」这两条只能这样证明。

## 用户故事

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **图表标签页** | 打开图表 → 点 `+` 新建 → 切回第一张 → 菜单里改名 → 关掉当前 tab → 在「我的全部布局」里重新打开 → 菜单「导入 chart.json」选 `fixtures/friend-chart.json` → 确认页 → 导入 → 在「我的全部布局」里删除它 → 刷新 | 标签数随建/关/重开/导入增减；`aria-selected` 跟着切换；改名只改显示名（目录名不变）；**关 tab 后目录仍在**；导入确认页写明脚本指标数与「会在你的浏览器里运行」；**删除后 `.trash/` 里出现同名目录**；刷新后当前 tab 仍是同一张；截图 `charts-tabs.png`/`charts-tabs-created.png`/`charts-import-confirm.png`/`charts-after-reload.png` |

## 本地运行

前置：`dsh` 在 PATH、本机有 Chrome、能访问 Binance 公共行情端点（图表首屏）。

```bash
pnpm run build:all
DSH_E2E_PATH=e2e/charts/01-tabs.spec.ts node scripts/e2e.mjs
```

`scripts/e2e.mjs` 会建临时 `DSH_HOME` + 临时工作区、注册核心包、起 `dsh web --no-open`，
再把带 token 的 URL 与工作区路径（`DSH_E2E_WORKSPACE`）交给 Playwright。
