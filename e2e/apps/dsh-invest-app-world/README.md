# 世界应用：真实页面用户轨迹

套件 id：`apps-dsh-invest-app-world`。依赖：`dsh-invest-provider-worldbank` 的
`worldbank:snapshot` / `worldbank:indicator` / `worldbank:countries` / `worldbank:sources`
与 `dsh-invest-provider-natural-earth`；运行时会访问 World Bank 公开 API。
[01-world-globe.spec.ts](01-world-globe.spec.ts) 分六条故事。真实供数单独验收，导览、全屏与国家交互通过 `mockIndicators` 固定 `world:indicator` 和 `world:snapshot`。

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| 真实 World Bank | 打开概览，检查全球横截面和脉搏，遇错重试 | 仍受限时核对 `rate-limited`、`upstream-error` 或 `timeout` 与可用的重试按钮，记录 `upstream` 注解 |
| 自动导览 | 全球 GDP → 中国国内生产总值增速 → 暂停 | 场景和国家画像联动，暂停 9 秒后仍保持当前场景，见 `world-06-autoplay-paused.png` |
| 概览与全屏 | 从图例打开数据面板 → Dismiss → 进入全屏 → 再开关面板 | 核对 `fullscreenchange` 与面板可见性，见 `world-01-overview.png`、`world-01-immersive.png`、`world-01-fullscreen.png`、`world-01-fullscreen-data.png` |
| 国家交互与对比 | 观察自动旋转 → 搜索并选中中国 → 把指针放到球心（悬停暂停）→ 切年度变化 → 打开议题选择器选「健康」（数据面板自动收起）→ 切回水平 → 加入对比 → 搜美国并加入对比 → 切宿主暗色主题 → 切回亮色 → 从图例打开国家数据表 → 悬停美国行（地球定位到美国并显示详情）→ 切暗色看表格 → 点击该行进入美国档案 | 自动旋转会改变画布像素，悬停时画布稳定；悬停卡含国名、发展画像；中国档案 12 项画像与趋势图有值；换议题后 `data-indicator` 变为 `SH.DYN.MORT`；对比表含中国 / 美国与人均 GDP（购买力平价）；亮 / 暗两套宿主主题下根背景变化；第二行左右对齐，模式按钮切换时图标与文案一起变化；数据面板由面板内 Dismiss 收起，选择器唯一打开；国家数据表按排名列出国家，悬停美国行会高亮该行、更新 `data-preview-country`、地球定位到美国并显示含发展画像的详情卡；点击行切换到美国档案。用画布校验值确认旋转和悬停稳定，限次重试指针定位。见 `world-02-china-hover.png`、`world-02b-dossier.png`、`world-02c-profile.png`、`world-03-compare.png`、`world-05-dark-theme.png`、`world-07-lens-menu.png`、`world-08-metric-menu.png`、`world-09-country-table.png`、`world-10-table-hover.png`、`world-11-table-hover-dark.png` |
| **窄屏（390px，国家交互续）** | 把视口切到 390×844 → Dismiss 收起面板 → 从图例打开数据面板 → Dismiss → 从图例打开国家数据表 | 没有横向溢出，地球、数据面板与国家数据表仍可打开；截图 `world-04-narrow-immersive.png` / `world-04-narrow-data.png` / `world-04-narrow-table.png` |
| 行情 | 窄屏切换汇率、宽屏定位股指 | 独立加载，见 `world-13-indices.png`、`world-14-fx.png`、`world-15-markets-wide.png` |
| 涨跌配色 | 切换宿主配色 | 行情与地球色阶同步，见 `world-<scheme>.png` |

## 运行

```bash
DSH_E2E_PATH=e2e/apps/dsh-invest-app-world pnpm run e2e
```

单独重跑（已经构建过）：

```bash
DSH_E2E_PATH=e2e/apps/dsh-invest-app-world pnpm run e2e:run
```
