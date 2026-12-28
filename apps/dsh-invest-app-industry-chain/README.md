<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/apps/dsh-invest-app-industry-chain/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-app-industry-chain</h1>

<p align="center"><strong>产业链</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-app-industry-chain"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-app-industry-chain?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-app-industry-chain/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

请先安装 dsh-invest-workbench。

沿三维工艺图追踪产品从原料到成品的路径。选中一个环节，就能查看相关上市公司、行情和原料期货。支持半导体、人形机器人、动力电池、光伏和输配电五个主题。

![半导体总览选中晶圆制造，底部显示相关公司和台积电行情](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chain-semiconductor.png)

## 安装

在 DSH 桌面端的「插件」页添加 `dsh-invest-app-industry-chain`。请使用安装工作台时的同一份配置。Web 版可用以下命令，已有工作台时跳过第一行。

```sh
dsh plugin --profile web add dsh-invest-workbench
dsh plugin --profile web add dsh-invest-app-industry-chain
```

重启 DSH 并刷新页面，在投资工作台的导航栏打开「产业链」。

## 从一个产品开始

**一颗 AI 芯片怎样封装？** 打开「半导体 → 封装与测试 → 爆炸图」，拖动滑杆观察 GPU、HBM、硅中介层与封装载板如何合在一起。点选 HBM，再从展开的面板进入「存储与 HBM」，追溯到 DRAM 和硅通孔。

<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chain-package.png" width="450" alt="芯片封装的六类部件">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chain-discovery.png" width="450" alt="从产品关键词发现不同市场的上市公司">
</p>

**一个关节会用到哪些零件？** 打开「人形机器人」，点选减速器或丝杠查看相关公司，再点「组装整机」看它们回到机器人身上的位置。

<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chain-exploded.png" width="450" alt="人形机器人爆炸图与部件标注">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chain-humanoid.png" width="450" alt="机器人组装完成后的整机视图">
</p>

**原料价格如何影响下游？** 在「动力电池」里选中铜箔，打开「追溯路径」查看上游投入和下游用途。切换到「原料」可查合约与结算日，点「AI 研究」可把当前数据带入对话。

![动力电池工艺图与锂电铜箔相关公司行情](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chain-full.png)

## 读图与操作

- 拖动空白处旋转产品，滚轮或双指缩放，放大后拖动平移。键盘聚焦图面后可用左右方向键旋转，`+`、`-` 缩放，`0` 复位。可暂停流动或全屏查看。系统减少动态效果时关闭连续动画，WebGL2 不可用时显示可点击的关系图。
- 悬停或用键盘聚焦产品，查看关联上下游和公司。开启「追溯路径」可沿工艺方向高亮全部直接和间接上游、下游。点选锁定，再选公司查看分时、估值、成交额和资金流。点击分时上方的公司名可打开宿主标的详情。
- 底板向上拖或向下浏览即可展开。滚回顶部后下拉收起，也可点把手。公司表支持按上市市场、环节、涨跌筛选，按公司、环节、价格、涨跌和成交额排序，并能搜索公司、代码和环节。最新价按币种分组后在组内排序。
- 人形机器人默认进入爆炸图。拖动画面旋转，选中实物或两侧标注可查对应公司。点「组装整机」「拆解」或拖动滑杆查看中间状态。在「产业图」切回材料、部件、软件到工厂应用的完整路径。装配位置是通用构型示意，不是厂商物料清单。
- 半导体总览下可切换材料与衬底、光刻系统、前道工艺、厂务与零件、存储与 HBM、封装与测试、芯片与终端。展开面板后可沿共用产品切换分图。在「封装与测试 → 爆炸图」拖动滑杆，将 GPU、HBM、微凸点、中介层、载板和焊球合封。封装结构与尺寸均为示意。
- 「发现」可按市场、产品命中、本环节和待核对筛选。点命中词定位产品，点公司名打开标的详情。「核对」展开来源与可用的查询操作。没有匹配样本的节点仍可查看工序路径。
- AI 研究使用当前节点、相邻环节、行情日期与期货结算价生成研究提示。优先打开宿主对话草稿，无法打开时复制提示。Agent 可调用 `chain.focus`，例如 `{"chain":"solar","node":"wafer"}`。支持 `battery`、`solar`、`grid`、`semiconductor` 和 `humanoid` 五个主题及半导体分图，例如 `{"chain":"chip-fab","node":"chip-cmp"}`。省略节点时定位到该链的重点产品。

## 数据与边界

应用使用工作台已有的标的目录。升级后，宿主会原地迁移目录并为正常定时更新的股票目录提前安排一次刷新。新字段随数据源更新逐步补齐。

| Scene | Dataset | 用途 |
| --- | --- | --- |
| `chain:quotes` | `tencent:quotes` | 当前主题的 A 股合并成一批，价格与金额为人民币 |
| `chain:catalog` | `industry:instruments` | 复用 `investMarket.catalog().search` 做分市场代码匹配、多语种产品检索和行业编码筛选 |
| `chain:members` | `industry:constituents` | 通过 `investReads.dataset` 读取中证成分，按交易所代码匹配标的 |
| `chain:evidence` | `industry:evidence` | 用户点击后通过 `investReads.detail` 读取简况、主营和公告 |
| `chain:relationships` | `finnhub:supply-chain` | 美股按需查询客户和供应商，需要已配置的 Finnhub Premium 权限 |
| `chain:global` | `yahoo:global-quotes` | 海外股票的本币最新价、涨跌、当日高低、交易所当地时间和一个月日线 |
| `chain:gfex` | `gfex:futures-daily` | 碳酸锂、工业硅、多晶硅，显式请求 `date=latest` |
| `chain:shfe` | `shfe:futures-daily` | 铜、铝、银，显示实际交易日 |
| `chain:trend` | `tencent:intraday`、`eastmoney:symbol-trends` | 分钟收盘价，优先使用分时自带昨收，或同日批量报价中的昨收 |
| `chain:flow` | `eastmoney:stock-fund-flow` | 近五个交易日主力净流入，按源侧分类 |

首页错峰预热目录、境内外股票和两份交易所日表。分时和资金流等指针停稳后再订阅，复用核心的 scene 快照与重试机制。来源失效时可手动重试，同一请求保留的旧帧会标注，缺测显示横线。

等权涨跌是节点内有报价的样本股较前收盘涨跌幅的算术平均值。成交占比仅使用 A 股，跨环节标的均分成交额，分母对标的去重，金色标出高于环节平均份额的节点。两者都不代表行业指数。原料显示各品种有结算价的合约，按当日成交量排序，首位用于顶栏。涨跌基准为昨结。白银单位为元/千克，其余为元/吨。银价仅代表银浆的原料之一。日表和盘中行情的时间不同。

应用维护工艺路径、产品词表和代表公司，宿主目录与指数成分提供增量标的。连线与动画表达投入产出方向，不表明公司间存在采购关系、实际物流数量或股价因果关系。建模参考[电池供应链资料](https://www.energy.gov/sites/default/files/2015/06/f23/Lithium-ion%20Battery%20CEMAC.pdf)、[光伏制造流程](https://www.energy.gov/cmei/systems/solar-photovoltaic-manufacturing-basics)和企业披露，如[湖南裕能](https://static.cninfo.com.cn/finalpage/enpage/301358_1.pdf)、[诺德股份](https://static.cninfo.com.cn/finalpage/2026-07-31/1225449005.PDF)、[风范股份](https://static.cninfo.com.cn/finalpage/2026-12-26/1225745398.PDF)。

## 标的与关系

`processes.ts` 用股票代码关联环节。`aliases.ts` 是图中双语短名。每次只查询当前链，用 venue、stock 和完整 ticker 精确匹配，优先使用腾讯、JPX、KRX、TWSE 和 NSE 的目录，另有 Yahoo 分市场目录。台湾上柜代码保留 .TWO。目录未预热或未命中时保留参考代码和短名，允许通过相应行情源打开详情。目录命中数和报价覆盖数分别显示。跨市场交易日可能不同，缺行情的公司不参加涨跌幅统计。公司表按环节列示，同一标的可以有多个角色。地域按上市市场划分，包含母公司、技术参与者与应用方，不能从图中推断订单和收入占比。

目录按交易场所和代码识别标的。韩国 KIND 名录的主要产品可直接命中多个工序，台湾证券交易所行业代码 24、行业与名称检索结果、中证成分进入候选。只有未过期的产品字段命中会自动扩充行情样本。产品命中是文本匹配，仍需查证应用领域。目录更新后，下次 scene 读取会重新计算，不保存单独的公司名单。每张图最多展示 1,600 个目录候选，超出时显示加号。发现列表按页展开，不会为每行订阅详情。

行情先订阅代表企业，再按容量纳入产品匹配。A 股一批至多 100 个代码，海外分两批、每批至多 80 个。超出容量的标的可在选中时单独取价，单查结果不改变全图统计。分图的「跨图追踪」沿工序或共用产品跳转。相邻工序企业仅用于探索。单独标注的披露关系来自 [NVIDIA 2026 财年 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000021/nvda-20260125.htm)，另可按需读取 [Finnhub 供应链数据](https://finnhub.io/docs/api/supply-chain)。没有相应权限时仍可查目录和公开资料。

### 建模资料

- 半导体的工序与设备参照 [ASML 制造流程](https://www.asml.com/en/technology/all-about-microchips/how-microchips-are-made)、[台积电 CoWoS](https://www.tsmc.com/english/dedicatedFoundry/technology/cowos) 和 [Advantest 测试体系](https://www.advantest.com/en/about/business/)。制程中反复发生的工序用汇入晶圆制造的多条投入边表示。
- 人形机器人的驱动和机械件参考 [TI 电机控制](https://www.ti.com/document-viewer/lit/html/slla659a)、[Schaeffler 执行器与轴承](https://www.schaeffler.com/en/media/press-releases/press-releases-detail.jsp?id=88086592) 和 [Harmonic Drive 应用资料](https://www.hds.co.jp/english/products/example/)。训练与落地参考 [NVIDIA Isaac GR00T](https://developer.nvidia.com/isaac/gr00t)、[优必选工业人形机器人](https://www.ubtrobot.com/en/humanoid/products/walker-s) 与 [现代汽车工厂试点](https://www.hyundaimotorgroup.com/en/tv/atlas-robot-hmgma-end-to-end-task-evolution)。
- 能源链参考 IEA 的[电池供应链](https://www.iea.org/reports/global-supply-chains-of-ev-batteries)和[光伏供应链](https://www.iea.org/reports/solar-pv-global-supply-chains/)，以及 [Hitachi Energy 换流变压器](https://www.hitachienergy.com/products-and-solutions/transformers/power-transformers/hvdc-converter-transformers/hvdc-classic-converter-transformers)。


## 本地开发

在仓库根目录构建核心和所需的数据源，再构建并加载本应用。

```sh
pnpm --filter dsh-invest-app-industry-chain run build
dsh plugin --profile web add apps/dsh-invest-app-industry-chain
```
