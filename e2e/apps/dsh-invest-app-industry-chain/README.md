# 产业链应用

在 GitHub Actions 中运行 E2E 时填写 `suites=apps-dsh-invest-app-industry-chain`。
本地构建后可单独运行以下命令。

```bash
DSH_E2E_PATH=e2e/apps/dsh-invest-app-industry-chain pnpm run e2e:run
```

[产业链故事](./01-chain.spec.ts) 预热多个市场的标的目录，检查工艺图与公司、原料和行情的联动，
再检查半导体、人形机器人等主题的展开与切换。需要访问公网行情和目录服务。

选中台湾市场公司后，在同一帧核对所选行、TWD 报价和图表，或确认明确的无报价状态。价格占位符仍可能是加载中。
先看 `chain.png`、`settlements.png` 和 `full.png`，再对照 `catalog.png`、`semiconductor.png`、`exploded.png` 与 `humanoid.png`。
