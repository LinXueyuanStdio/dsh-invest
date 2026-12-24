# 世界应用：真实页面用户轨迹

套件 id：`packages-app-world`。依赖：`dsh-invest-provider-worldbank` 的
`worldbank:snapshot` / `worldbank:indicator` / `worldbank:countries` / `worldbank:sources`
与 `dsh-invest-provider-natural-earth`；运行时会访问 World Bank 公开 API。

| 故事 | 用户行为轨迹 | 关键断言 / 证据 |
|---|---|---|
| **US-41 世界：一颗可探索的发展地球** | 打开投资工作台 → 左侧「世界」→ 等真实横截面与全球脉搏 → 收起 / 展开数据面板 → 进入全屏 → 观察自动旋转 → 搜索并选中中国 → 把指针放到球心（悬停暂停）→ 切年度变化 → 切「健康」议题 → 切回水平 → 加入对比 → 搜美国并加入对比 → 切宿主暗色主题 | 地球真实绘制、排行与收入组有数；数据面板默认收起，选择国家自动打开；全屏状态跟 `fullscreenchange` 同步；自动旋转会改变画布像素，悬停时画布稳定；悬停卡含国名、发展画像；中国档案 12 项画像与趋势图有真实值；换议题后 `data-indicator` 变为 `SH.DYN.MORT`；对比表含中国 / 美国与真实人均 GDP（购买力平价）；亮 / 暗两套宿主主题下根背景变化；截图 `world-01-overview.png` / `world-01-immersive.png` / `world-01-fullscreen.png` / `world-02-china-hover.png` / `world-03-compare.png` / `world-05-dark-theme.png` |
| **窄屏（390px）** | 以 390×844 打开世界 → 展开 / 收起数据面板 | 没有横向溢出，地球与数据面板仍可打开；截图 `world-04-narrow-overview.png` / `world-04-narrow-immersive.png` |

## 运行

```bash
DSH_E2E_PATH=e2e/packages/app-world pnpm run e2e
```

单独重跑（已经构建过）：

```bash
DSH_E2E_PATH=e2e/packages/app-world pnpm run e2e:run
```
