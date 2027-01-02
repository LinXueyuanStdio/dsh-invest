# __package__ · 离线月度数据集

在仓库根执行以下命令。选择安装了 `dsh-invest-workbench` 的同一 profile。

```sh
pnpm install
pnpm --filter __package__ run check:all
dsh plugin --profile web add ./integrations/__package__
```

重启 DSH 并刷新。数据集 `__slug__:sample` 提供 2025 年的虚构月度数据，单位为 points。默认返回最后三个月的 110、111、112。传入 `{ "limit": 6 }` 查看最后半年，参数范围为 1–12 的整数。

修改 `src/host/dataset.ts` 后同步调整 `tests/index.spec.ts`。数据集注册后不会自动生成页面。要在应用中展示，请在宿主声明场景和绑定，再从浏览器订阅场景。

[更多模板和验证步骤](../../templates/README.md)
