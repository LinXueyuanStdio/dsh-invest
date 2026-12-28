<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-xtquant/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-xtquant</h1>

<p align="center"><strong>MiniQMT / XtQuant</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-xtquant"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-xtquant?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-xtquant/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

供获批 MiniQMT 外部 Python 交易权限的普通证券资金账户在本人终端使用。国联民生、国盛、国金和湘财等券商需分别确认开户主体、终端版本和外部权限。普通 QMT 内置策略权限无法代替外部报单授权。详见[迅投运行要求](https://dict.thinktrader.net/nativeApi/start_now.html)、[XtTrader 交易接口](https://dict.thinktrader.net/nativeApi/xttrader.html)和[权限排查](https://dict.thinktrader.net/nativeApi/question_function.html)。

涉及外部系统接入时，请先向券商核实客户资格、软件版本、部署环境和接入方式是否已获认可。终端权限或 SDK 本身不能证明外部接入资格。参见[《证券公司交易信息系统接入管理规范（试行）》第 2、6、13、32 条](https://www.amac.org.cn/xwfb/tzgg/202608/P020260902356065183745.pdf)。

## 本机配置

1. 在 Windows 同一用户下启动已确认属于实际账户的 MiniQMT，安装该终端配套的 64 位 Python 及 xtquant。插件不分发 SDK。仓库使用者先在包目录运行 `pnpm run build`。
2. 启动前设置环境变量。将 `MINIQMT_USERDATA` 指向该实例的 userdata_mini 目录，`MINIQMT_SESSION` 设为未占用的整数会话号。用券商和实例组成唯一名称，例如 `glms-desk1`，分别填入 `MINIQMT_INSTANCE` 和 `BROKER_INSTANCE`。一个进程只服务一个账户。
3. 将 `BROKER_ACCOUNT` 设为完整资金账号（保留前导零），`BROKER_MODE` 只能是 `live`，`BROKER_PORT` 使用未占用的 1024 到 65535 端口。用 `python -c "import secrets; print(secrets.token_hex(32))"` 为每个实例单独生成 `BROKER_SECRET`，不要写入源码或命令历史。
4. 在包目录执行 `python gateway/xtquant_broker.py`。在工作台的账户、终端实例、端口、HMAC 密钥字段分别填入上述对应值。网关只接受本机签名请求。先在默认只读状态核对持仓、可卖量和可用资金。
5. 完成券商要求的报告、授权和本机验收后，写入还需网关启动时设置 `BROKER_TRADING=1`，工作台填写 `confirmLive=LIVE`。SDK 无可核验的模拟标志，未开放 testnet。此包仅验证了离线替身。

## 边界

仅支持沪深主板及创业板普通 A 股，100 股整数倍、0.01 元价格步长的当日限价单。含其他品种的账户会因持仓不能完整映射而拒绝探测。断线后重启伴随程序并核对当日委托，委托备注使用客户订单号摘要。网关把订单关联摘要保存在用户主目录的 `.dsh-invest-broker` 下。保留数据库，勿重复使用客户订单号。超时或未取得订单号时应在终端人工核对，禁止盲目重发。撤单必须查到已撤或部撤才算成功。

离线验证可运行 `python -B tests/test_xtquant.py` 及 `pnpm exec vitest run tests/driver.spec.ts`。

同一系统用户下，同一接入协议、环境和资金账户的所有终端共享客户订单号去重记录。查单与撤单还会核对原终端实例和北京时间下单日期。撤单请求发出后，重复请求只查询结果，不再次提交。若撤单失败或未确认，请在券商端核对并处理。

## 挂单与估值

通过 [query_stock_orders](https://dict.thinktrader.net/nativeApi/xttrader.html) 查询所选账户的全部当日委托，再按状态筛选挂单。返回值为 None 时无法排除查询失败，挂单列表标为不可用。持仓估值取持仓市值除以股数，冻结资金取 frozen_cash。

只读模式可查询挂单。遇到无法识别的未完成委托或重复订单号时，整次查询失败。网关仅保存客户单号的摘要，因此列表只返回券商单号，不能据此直接撤销其他来源的订单。更新插件后需同步更新并重启本机网关。
