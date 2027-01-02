<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-czce/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-czce</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-czce"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-czce?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-czce/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

把**郑州商品交易所（郑商所）的日行情与会员持仓排名**注册进核心 `dsh-invest` 的数据面。

装上它，宿主多出三个可订阅的 dataset：

```text
dataset:  czce:futures-daily    某交易日的全部期货合约（开高低收 / 结算 / 成交 / 持仓）
dataset:  czce:option-daily     期权合约（含 Delta 与隐含波动率；product 必填）
dataset:  czce:position-rank    会员成交量 / 持买单 / 持卖单前 20 名（product 必填）
```

卸掉它，依赖它们的卡片显示 `dataset-missing`，其它界面不受影响。

## 它接什么

郑商所官网按日发布的**纯文本文件**（不是 API，也不是网页抓取）：

| 数据 | 地址 |
|---|---|
| 期货日行情 | `https://www.czce.com.cn/cn/DFSStaticFiles/Future/{yyyy}/{yyyymmdd}/FutureDataDaily.txt` |
| 期权日行情 | `https://www.czce.com.cn/cn/DFSStaticFiles/Option/{yyyy}/{yyyymmdd}/OptionDataDaily.txt` |
| 会员持仓排名 | `https://www.czce.com.cn/cn/DFSStaticFiles/Future/{yyyy}/{yyyymmdd}/FutureDataHolding.txt` |

- 文件是 `|` 分隔的定宽文本，**编码会变**：2026 年的文件是 UTF-8（可能带 BOM），2017 年的同一路径是 GBK
  而响应头仍写 `charset=utf-8` —— 解码按字节嗅探，不信响应头。
- 404 表示非交易日或尚未发布（上游对两者都回 404）；412（站点的 JS 挑战）/ 403 是上游拦截，报错而不是当作「没有数据」。
- 交易日以**文件标题里的日期**为准：请求 `2026-11-27` 却拿到别的日期即报错，不猜。
- 现行文件格式从 `2015-09-21` 起；更早是另一套无表头的 CSV，本包不接。
- 成交额上游以**万元**给出，载荷统一折成**元**；期权隐含波动率只有郑商所给这一列。

## 参数

三个 dataset 都接受 `date`（`YYYY-MM-DD`，缺省从今天往回找 14 个自然日）与 `limit`（1–4000，缺省 1000）。

`czce:futures-daily` 另接受 `product`（品种代码，如 `AP` / `CF` / `SR`），只做过滤、不是必填。

`czce:option-daily` 与 `czce:position-rank` **必须给 `product`**：这两个面整表会超过 512 KiB 的载荷上限。
`czce:position-rank` 另接受 `level`（`product` / `contract`，缺省 `contract`），决定按品种还是按单个合约排名。

## 请求频率

每个接口的轮询下限和读缓存均为 6 小时。指定日期只读一个文件，缺省依次检查当天和之前 14 天，最多请求 15 个文件。找到符合条件的数据、被限流或被取消后停止回看。

## 已知边界

- 只有日频横截面：没有按合约铺开的历史序列（那是 venue 的 `history` 面，本包不注册）。
- 排名只取上游的前 20 名，不做全会员统计。
- 指定日期的文件已发布但缺少所选品种或粒度时返回 `not-covered`。排名文件缺少品种或合约分段标记时返回 `upstream-error`。
