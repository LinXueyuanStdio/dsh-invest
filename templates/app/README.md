# __package__ · 市场情绪

先安装并启用 `dsh-invest-workbench`。在仓库根执行下列命令。把 `web` 换成正在使用的 profile。

```sh
pnpm install
pnpm --filter __package__ run check:all
dsh plugin --profile web add ./apps/__package__
```

重启 DSH，刷新浏览器，进入「投资 → 市场情绪」。查看最新指数、分类与日期，依次切换 7、30、90 日。网络不可用时先检查工作台的 Alternative.me 数据源，再重试。离线测试不连接上游。

- `src/index.ts` 将 `__slug__:sentiment` 绑定到工作台提供的 `alternative-me:fear-greed`。数据来自 Alternative.me，单位为 0–100，日期为 UTC。
- `src/shared/sentiment.ts` 定义载荷边界。换指标时一并调整校验和页面文案。
- `src/client/index.tsx` 注册导航，`src/client/use-sentiment.ts` 管理订阅和释放。浏览器不直接访问上游。

[更多模板和验证步骤](../../templates/README.md)
