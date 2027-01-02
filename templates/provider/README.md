# __package__ · 离线行情

在已安装 `dsh-invest-workbench` 的仓库开发环境中，从仓库根执行。替换 `web` 为工作台所在的 profile。

```sh
pnpm install
pnpm --filter __package__ run check:all
dsh plugin --profile web add ./integrations/__package__
```

重启 DSH 并刷新，在「投资 → 图表」搜索 `SAMPLE`，选择 `__venue__` 来源并切到日线。报价、成交量与 UTC 日线均由算法生成，不能用于交易。无需外部账户或密钥。

从 `src/shared/manifest.ts` 修改标的和行情规则，用 `tests/index.spec.ts` 检查分页和报价，用 `tests/conformance.spec.ts` 验证来源声明。接真实行情前请核实数据所有者、接口授权、交易日历、价格单位、分页和限流。

[更多模板和验证步骤](../../templates/README.md)
