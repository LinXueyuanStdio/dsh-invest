# 资产页

| 故事 | 文件 | 回答什么 |
|---|---|---|
| US-1 | [`01-open-assets.spec.ts`](./01-open-assets.spec.ts) | 从交易页回到投资导航组，打开「资产」；账户空态、策略组合与空持仓都可读 |

## 前置数据

故事自己用真实点击建一条 Strategy 与一条 paper Executor Session（**不启动**，所以不依赖公网行情）。
paper 账户是 Executor Session 的内部账，不出现在账户切片里；资产页因此显示「账户空态 + 策略切片」。
想看到真实持仓，需要在交易页启动 Executor Session 并下 paper 单。

## 跑

```bash
DSH_E2E_PATH=e2e/asset pnpm run e2e
```

`scripts/e2e.mjs` 会把 `packages/dsh-invest-asset` 注册进隔离的 `web` profile。
