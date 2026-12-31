# A 股指数估值

[`03-valuation-token.spec.ts`](03-valuation-token.spec.ts) 从[行情页](../market/README.md)进入 A 股「大盘」。CI 套件为 `packages-valuation`。

在仓库根目录用已构建的包运行。启动器按完整目录名清除 `TUSHARE_TOKEN` 和 `LIXINGER_TOKEN`，请保留目录参数，直接指定文件会绕过这一步。

```bash
DSH_E2E_PATH=e2e/packages/valuation pnpm run e2e:run
```

1. 未配置凭据时先确认官方公开来源的估值卡片可见。
2. 固定到未配置的 `tushare:index-valuation`，确认估值段隐藏。在 `finally` 里解除固定后应恢复。全部排除时仲裁器会保留最后一个可用源，无法复现未配置状态。
3. 通过数据源配置写入本地替身的测试 Token，观察卡片切换到 TuShare 的丰富字段，核对 PE `12.30` 和 `market-valuation-tushare.png`。
