# 世界应用：真实页面用户轨迹

套件 id：`apps-dsh-invest-app-world`。依赖：`dsh-invest-provider-worldbank` 的
`worldbank:snapshot` / `worldbank:indicator` / `worldbank:countries` / `worldbank:sources`
与 `dsh-invest-provider-natural-earth`；运行时会访问 World Bank 公开 API。

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **US-41 世界：一颗可探索的发展地球** | 打开投资工作台 → 左侧「世界」→ 自动播放开场并切到中国 → 暂停 → 等全球横截面与全球脉搏 → 从图例打开数据面板 → 面板内 Dismiss 收起 → 进入全屏 → 从图例再打开数据面板 → Dismiss → 观察自动旋转 → 搜索并选中中国 → 把指针放到球心（悬停暂停）→ 切年度变化 → 打开议题选择器选「健康」（数据面板自动收起）→ 切回水平 → 加入对比 → 搜美国并加入对比 → 切宿主暗色主题 → 切回亮色 → 从图例打开国家数据表 → 悬停美国行（地球定位到美国并显示详情）→ 切暗色看表格 → 点击该行进入美国档案 | 开场默认播放：第一幕全球 GDP 横截面，自动切到中国 / 国内生产总值增速、数据卡与同国画像联动；暂停 9 秒场景不动；地球真实绘制、排行与收入组有数；数据面板默认收起，选择国家自动打开；全屏状态跟 `fullscreenchange` 同步；自动旋转会改变画布像素，悬停时画布稳定；悬停卡含国名、发展画像；中国档案 12 项画像与趋势图有真实值；换议题后 `data-indicator` 变为 `SH.DYN.MORT`；对比表含中国 / 美国与真实人均 GDP（购买力平价）；亮 / 暗两套宿主主题下根背景变化；第二行左右对齐，模式按钮切换时图标与文案一起变化；数据面板由面板内 Dismiss 收起，选择器唯一打开；国家数据表按排名列出 196 个国家，悬停美国行会高亮该行、更新 `data-preview-country`、地球定位到美国并显示含发展画像的详情卡；点击行切换到美国档案；截图 `world-06-autoplay-paused.png` / `world-07-lens-menu.png` / `world-08-metric-menu.png` / `world-09-country-table.png` / `world-10-table-hover.png` / `world-11-table-hover-dark.png` / `world-01-overview.png` / `world-01-immersive.png` / `world-01-fullscreen.png` / `world-02-china-hover.png` / `world-03-compare.png` / `world-05-dark-theme.png` |
| **窄屏（390px，主故事结尾）** | 把视口切到 390×844 → Dismiss 收起面板 → 从图例打开数据面板 → Dismiss → 从图例打开国家数据表 | 没有横向溢出，地球、数据面板与国家数据表仍可打开；截图 `world-04-narrow-immersive.png` / `world-04-narrow-data.png` / `world-04-narrow-table.png` |

## 运行

```bash
DSH_E2E_PATH=e2e/apps/dsh-invest-app-world pnpm run e2e
```

单独重跑（已经构建过）：

```bash
DSH_E2E_PATH=e2e/apps/dsh-invest-app-world pnpm run e2e:run
```
