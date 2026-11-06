# 更新日志

本包的版本跟随它的组件:`dsh-invest-workbench` 的一次发版,至少意味着依赖范围里的某个
组件发了新版。条目只写"这次装上的组合与上次有什么不同",组件自己的变更写在各自的
`CHANGELOG.md` 里。

## Unreleased

- 把「组件开关」写进 README:插件页「包含的组件」一行一个开关,关掉只写 profile 的
  `cordis.patch.yml`(不进本包);并更正"和单独安装混用"的说法 —— 挂载仍然安全,但同一个
  行 id 被两层 bundle 各 `insert` 一次时,该行的开关会被锁成只读。
- `scripts/verify.mjs` 增加组件展示元数据门禁:每个组件都要有 `locale/en.json` 与
  `locale/zh.json` 的 `meta.title`/`meta.description`,并 `exports` 了 `./locale/*.json`,
  否则开关标题会静默退回成裸包名。
- 展示文案补齐:描述里补上 CoinDesk / The Block 资讯与 CoinGecko 资料(之前只列了八个源)。

## 0.1.0

首个版本:把内核 `dsh-invest` 与八个内置数据源装成一个开箱即用的组合 —— 腾讯、东财、
上交所、深交所、FMP、Binance、CCXT、长桥。

没有运行期代码:全部内容是 `cordis.patch.yml` 与 `dependencies`。
