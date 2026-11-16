# 更新日志

本包的版本跟随它的组件:`dsh-invest-workbench` 的一次发版,至少意味着依赖范围里的某个
组件发了新版。条目只写"这次装上的组合与上次有什么不同",组件自己的变更写在各自的
`CHANGELOG.md` 里。

## 0.2.0 - 2026-11-16

- **新增资产页组件**:`dsh-invest-asset` 进了组合,开箱装现在共十六个包。它只读核心的
  组合派生视图,提供账户/策略两种切片的持仓、敞口、盈亏与对账残差。
- **收齐全部插件包**:`dsh-invest-watchlist` 与 `dsh-invest-pine` 也进了组合,开箱装现在
  覆盖 `packages/` 与 `integrations/` 里所有声明了 `dsh.bundle` 的包 —— 十七个里的十六个
  (唯一例外是 `dsh-invest-provider-viben`:只对用户自己的部署有意义,单独安装)。
  `scripts/verify.mjs` 的「磁盘上有、这里没有」判据随之从「名字前缀是 provider」改成
  「声明了 `dsh.bundle`」:纯工具包(如 `dsh-invest-cli`,只有 `bin`)不会被误收,而新加的
  自选 / 引擎包漏掉会红。
- `dsh-invest-pine` 补 `locale/en.json` 与 `locale/zh.json`(组件开关的标题与说明),
  并在它的 `verify:pack` 里钉住这两份文件与 `exports["./locale/*.json"]`。
- 把「组件开关」写进 README:插件页「包含的组件」一行一个开关,关掉只写 profile 的
  `cordis.patch.yml`(不进本包);并更正"和单独安装混用"的说法 —— 挂载仍然安全,但同一个
  行 id 被两层 bundle 各 `insert` 一次时,该行的开关会被锁成只读。
- `scripts/verify.mjs` 增加组件展示元数据门禁:每个组件都要有 `locale/en.json` 与
  `locale/zh.json` 的 `meta.title`/`meta.description`,并 `exports` 了 `./locale/*.json`,
  否则开关标题会静默退回成裸包名。

## 0.1.0

首个版本:把内核 `dsh-invest` 与八个内置数据源装成一个开箱即用的组合 —— 腾讯、东财、
上交所、深交所、FMP、Binance、CCXT、长桥。

没有运行期代码:全部内容是 `cordis.patch.yml` 与 `dependencies`。
