# dsh-invest-app-industry-chain

在 DSH 投资工作台的「产业链 / Chain」页沿工艺流向探索动力电池、光伏、输配电、半导体和人形机器人。应用独立安装，复用工作台已有的数据源。

```sh
# 仓库根目录，已有本地核心和 provider 的开发环境
pnpm --filter dsh-invest-app-industry-chain run build
dsh plugin --profile web add apps/dsh-invest-app-industry-chain
```

重启宿主并刷新客户端。开发环境如使用本地链接，请同时构建本次更新的广期所、腾讯行情和 Yahoo 插件。应用不随工作台自动启用。

## 读图与操作

- 拖动空白处旋转产品，滚轮或双指缩放，放大后拖动平移。键盘聚焦图面后可用左右方向键旋转，`+`、`-` 缩放，`0` 复位。可暂停流动或全屏查看。系统减少动态效果时关闭连续动画，WebGL2 不可用时显示可点击的关系图。
- 悬停或用键盘聚焦产品，查看关联上下游和公司。开启「追溯路径」可沿工艺方向高亮全部直接和间接上游、下游。点选锁定，再选公司查看分时、估值、成交额和资金流。点击分时上方的公司名可打开宿主标的详情。
- 底板向上拖或向下浏览即可展开。滚回顶部后下拉收起，也可点把手。公司表支持按上市市场、环节、涨跌筛选，按公司、环节、价格、涨跌和成交额排序，并能搜索公司、代码和环节。最新价按币种分组后在组内排序。
- 人形机器人默认进入爆炸图。拖动画面旋转，选中实物或两侧标注可查对应公司。点「组装整机」「拆解」或拖动滑杆查看中间状态。在「产业图」切回材料、部件、软件到工厂应用的完整路径。装配位置是通用构型示意，不是厂商物料清单。
- AI 研究使用当前节点、相邻环节、行情日期与期货结算价生成研究提示。优先打开宿主对话草稿，无法打开时复制提示。Agent 可调用 `chain.focus`，例如 `{"chain":"solar","node":"wafer"}`。支持 `battery`、`solar`、`grid`、`semiconductor` 和 `humanoid` 五个主题，省略节点时定位到该链的重点产品。

## 数据与边界

| Scene | Dataset | 用途 |
| --- | --- | --- |
| `chain:quotes` | `tencent:quotes` | 当前主题的 A 股合并成一批，价格与金额为人民币 |
| `chain:catalog` | `industry:instruments` | 从宿主 `investMarket.catalog().screen` 批量匹配目录原名、交易状态与详情入口 |
| `chain:global` | `yahoo:global-quotes` | 海外股票的本币最新价、涨跌、当日高低、交易所当地时间和一个月日线 |
| `chain:gfex` | `gfex:futures-daily` | 碳酸锂、工业硅、多晶硅，显式请求 `date=latest` |
| `chain:shfe` | `shfe:futures-daily` | 铜、铝、银，显示实际交易日 |
| `chain:trend` | `tencent:intraday`、`eastmoney:symbol-trends` | 分钟收盘价，优先使用分时自带昨收，或同日批量报价中的昨收 |
| `chain:flow` | `eastmoney:stock-fund-flow` | 近五个交易日主力净流入，按源侧分类 |

首页错峰预热目录、境内外股票和两份交易所日表。分时和资金流等指针停稳后再订阅，复用核心的 scene 快照与重试机制。来源失效时可手动重试，同一请求保留的旧帧会标注，缺测显示横线。

等权涨跌是节点内有报价的样本股较前收盘涨跌幅的算术平均值。成交占比仅使用 A 股，跨环节标的均分成交额，分母对标的去重，金色标出高于环节平均份额的节点。两者都不代表行业指数。原料显示各品种有结算价的合约，按当日成交量排序，首位用于顶栏。涨跌基准为昨结。白银单位为元/千克，其余为元/吨。银价仅代表银浆的原料之一。日表和盘中行情的时间不同。

产品、工艺路径和代表公司由应用维护，覆盖部分典型环节。连线与动画表达投入产出方向，不表明公司间存在采购关系、实际物流数量或股价因果关系。建模参考[电池供应链资料](https://www.energy.gov/sites/default/files/2015/06/f23/Lithium-ion%20Battery%20CEMAC.pdf)、[光伏制造流程](https://www.energy.gov/cmei/systems/solar-photovoltaic-manufacturing-basics)和企业披露，如[湖南裕能](https://static.cninfo.com.cn/finalpage/enpage/301358_1.pdf)、[诺德股份](https://static.cninfo.com.cn/finalpage/2026-07-31/1225449005.PDF)、[风范股份](https://static.cninfo.com.cn/finalpage/2026-12-26/1225745398.PDF)。

## 标的与关系

`processes.ts` 用股票代码关联环节。`aliases.ts` 是图中双语短名。每次只查询当前链，用 venue、stock 和完整 ticker 精确匹配，优先使用腾讯、JPX、KRX、TWSE 和 NSE 的目录，另有 Yahoo 分市场目录。台湾上柜代码保留 .TWO。目录未预热或未命中时保留参考代码和短名，允许通过相应行情源打开详情。目录命中数和报价覆盖数分别显示。跨市场交易日可能不同，缺行情的公司不参加涨跌幅统计。公司表按环节列示，同一标的可以有多个角色。地域按上市市场划分，包含母公司、技术参与者与应用方，不能从图中推断订单和收入占比。

### 建模资料

- 半导体的工序与设备参照 [ASML 制造流程](https://www.asml.com/en/technology/all-about-microchips/how-microchips-are-made)、[台积电 CoWoS](https://www.tsmc.com/english/dedicatedFoundry/technology/cowos) 和 [Advantest 测试体系](https://www.advantest.com/en/about/business/)。制程中反复发生的工序用汇入晶圆制造的多条投入边表示。
- 人形机器人的驱动和机械件参考 [TI 电机控制](https://www.ti.com/document-viewer/lit/html/slla659a)、[Schaeffler 执行器与轴承](https://www.schaeffler.com/en/media/press-releases/press-releases-detail.jsp?id=88086592) 和 [Harmonic Drive 应用资料](https://www.hds.co.jp/english/products/example/)。训练与落地参考 [NVIDIA Isaac GR00T](https://developer.nvidia.com/isaac/gr00t)、[优必选工业人形机器人](https://www.ubtrobot.com/en/humanoid/products/walker-s) 与 [现代汽车工厂试点](https://www.hyundaimotorgroup.com/en/tv/atlas-robot-hmgma-end-to-end-task-evolution)。
- 能源链参考 IEA 的[电池供应链](https://www.iea.org/reports/global-supply-chains-of-ev-batteries)和[光伏供应链](https://www.iea.org/reports/solar-pv-global-supply-chains/)，以及 [Hitachi Energy 换流变压器](https://www.hitachienergy.com/products-and-solutions/transformers/power-transformers/hvdc-converter-transformers/hvdc-classic-converter-transformers)。
