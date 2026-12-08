# Changelog

## 0.1.0

- 新插件 `dsh-invest-telemetry`:把 viben provider 里的云 trace 实现搬成独立包。
  - 订阅 `ctx.investTelemetry`,按白名单把事件送 OTLP;
  - 提供 `ctx.investTrace`(`fetch` / `route` / `enabled`),provider 用它包出站
    fetch 与入站路由;
  - 端点环境变量改用 `DSH_INVEST_TELEMETRY_*`,构建期注入名改为
    `__INVEST_TELEMETRY__`。
