# 创建工作台插件 · Plugin starters

独立开发请安装 [dsh-invest Agent Skills](https://github.com/LinXueyuanStdio/dsh-invest-skills)，模板随技能分发，无需克隆本仓库。下文命令供主仓库贡献者使用。

**Standalone development** · Install [dsh-invest Agent Skills](https://github.com/LinXueyuanStdio/dsh-invest-skills) in your own project. The commands below are for contributors working in this repository.

先在本仓库根运行 `pnpm install --frozen-lockfile`。建议使用 Node.js 24 和 pnpm 11.8.0。选择一行创建一个本地开发包，无需预先构建整个仓库。

| 想完成什么 | 创建命令 | 打开哪里 |
| --- | --- | --- |
| 从已有数据做一个应用 | `pnpm create:app sentiment` | [市场情绪](./app/src/client/index.tsx)，查看 Alternative.me 指数和历史走势 |
| 提供可搜索的行情 | `pnpm create:provider demo` | [行情声明](./provider/src/shared/manifest.ts)，搜索虚构标的 `DEMO:SAMPLE` |
| 提供一组统计数据 | `pnpm create:dataset macro` | [月度数据](./dataset/src/host/dataset.ts)，读取 `macro:sample` |

**English** · Run one command above at the repository root after installing dependencies. The app reads the Crypto Fear & Greed Index from Alternative.me through the workbench. The two provider examples use synthetic data offline. Follow the commands below to install dependencies, check the new package and add it to the DSH profile running your workbench. Restart DSH, then reload the browser. The packages are private by default.

## 运行和验证

以应用为例，在仓库根运行。使用和 `dsh-invest-workbench` 相同的 profile，把 `web` 换成实际名称。

```sh
pnpm install
pnpm --filter dsh-invest-app-sentiment run check:all
dsh plugin --profile web add ./apps/dsh-invest-app-sentiment
```

重启 DSH，刷新页面，打开「投资 → 市场情绪」。切换 7、30、90 日并核对读数与日期。页面需要启用工作台内置的 Alternative.me 插件并能访问其服务。离线测试使用固定样本。

行情和数据集分别生成在 `integrations/dsh-invest-provider-demo` 与 `integrations/dsh-invest-provider-macro`。创建命令会按所选名称打印完整命令。每个包的 `check:all` 只构建、检查类型、测试和检查该包的打包清单。改宿主代码后需要重启 DSH，只改客户端时重新构建并刷新页面。

## 命名与交付

- 名称用 1–32 个小写字母、数字或单连字符，以字母开头，不以连字符结尾。行情来源标识中的连字符会变为下划线，例如 `my-demo` 对应 `MY_DEMO:SAMPLE`。
- 生成器合并 [公共文件](./common/) 和选定的模板，再生成包清单与中英文元数据。只修改生成包中的文件即可开发自己的插件。不要将模板原目录注册到 DSH。
- 新包默认 `private: true`，不会随官方发布，也不会自动加入整合包。提交到自己的 Fork 时一并提交更新后的 `pnpm-lock.yaml`。正式接入前核对图标、双语说明、许可、接口授权和发布流程。
- 已有名称或目录会被拒绝。要切换模板请另取名称，避免覆盖自己的实现。

## 继续开发

- [完整教程](https://docs.dsh-invest.com/starters) · [页面注册与订阅](https://docs.dsh-invest.com/page-tabs) · [行情接入](https://docs.dsh-invest.com/provider-manifest)
- [应用开发技能](../.agents/skills/writing-dsh-invest-app/SKILL.md) · [数据源开发技能](../.agents/skills/writing-dsh-invest-provider/SKILL.md)
- [世界应用](../apps/dsh-invest-app-world/) · [产业链应用](../apps/dsh-invest-app-industry-chain/) · [Alternative.me](../integrations/dsh-invest-provider-alternative-me/) · [巨潮资讯](../integrations/dsh-invest-provider-cninfo/)
