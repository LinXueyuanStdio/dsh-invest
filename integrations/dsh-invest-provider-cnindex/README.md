<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-cnindex/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-cnindex</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-cnindex"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-cnindex?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-cnindex/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

把**中证/国证官方指数成分与估值**注册成核心的 dataset：

| dataset | 内容 |
|---|---|
| `cnindex:csi-constituents` | 中证官方 `cons.xls` + `closeweight.xls`，含权重 |
| `cnindex:cni-constituents` | 国证 `download-history`，含权重 |
| `cnindex:index-valuation` | 中证 `indicator.xls`，PE1/PE2 与股息率1/2 |

## 为什么是 dataset

成分与估值是「一份官方文件 = 一个快照」，没有标的轴也没有周期；它们不是 venue
的 history 面。详情页通过 `instrument:index-constituents` 读取成分。
估值订阅 `market:index-valuation`，例如 `{"market":"cn","index":"000300"}`。
实际来源为 `cnindex:index-valuation` 时，检查 `asOf` 与文件日期是否相符。

## 文件格式

- 中证：BIFF8 `.xls`；`cons` 与 `closeweight` 是两份文件，按成分代码合并权重。
- 国证：OOXML `.xlsx`（文件后缀是 `.xls`，内容按 ZIP 头判断）。
- 两者都用 SheetJS `xlsx`（0.20.3，由 `dsh-invest-shared` 提供）在 host 半解析；
  本包不打包解析器。

## 失败语义

- 404/410 → `not-covered`（这个指数不在该家覆盖范围，让 tab 回退）
- 429 → `rate-limited`
- 缺少 XLS / XLSX 文件头、工作簿损坏或非空数据缺失必要字段时返回 `upstream-error`
- 合法的估值空表仍可返回市场和指数代码，不填充虚构的估值

## 缓存

`minIntervalMs = 1h`，`cacheTtlMs = 6h`；官方文件是日/月末快照，不参与行情轮询。

## 许可

MIT。SheetJS 许可见 `THIRD-PARTY-NOTICES.md`。
