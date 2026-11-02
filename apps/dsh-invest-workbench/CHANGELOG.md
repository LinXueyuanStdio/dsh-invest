# 更新日志

本包的版本跟随它的组件:`dsh-invest-workbench` 的一次发版,至少意味着依赖范围里的某个
组件发了新版。条目只写"这次装上的组合与上次有什么不同",组件自己的变更写在各自的
`CHANGELOG.md` 里。

## 0.1.0

首个版本:把内核 `dsh-invest` 与八个内置数据源装成一个开箱即用的组合 —— 腾讯、东财、
上交所、深交所、FMP、Binance、CCXT、长桥。

没有运行期代码:全部内容是 `cordis.patch.yml` 与 `dependencies`。
