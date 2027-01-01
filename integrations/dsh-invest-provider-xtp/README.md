<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-xtp/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-xtp</h1>

<p align="center"><strong>中泰证券 XTP</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-xtp"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-xtp?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-xtp/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[中泰证券 XTP](https://xtp.zts.com.cn/) 为获准接入的客户提供证券交易 API。本包通过本机网关接入现货账户，需要中泰分配的软件开发代码。

## 安装与配置

```bash
pnpm add dsh-invest-provider-xtp
```

申请 XTP 开户时，按[交易 API 指南「设定软件开发代码」](https://xtp.zts.com.cn/docs/xtp-api/交易Trader-API使用指南QuickStart.html)向运营人员领取对应环境的代码。将测试代码设为 `XTP_TESTNET_KEY`，实盘代码设为 `XTP_LIVE_KEY`。本机网关的 `BROKER_SECRET` 需另行生成。

## 接入条件

仅面向取得现货 API 授权的用户部署。接口依据为[中泰交易接入指南](https://xtp.zts.com.cn/docs/xtp-api/交易Trader-API使用指南QuickStart.html)及[常见问题 3.2.48、4.1.2](https://xtp.zts.com.cn/docs/xtp-api/常见问题/API常见问题.html)。只将持仓查询结束时的空记录码 11000350 视作空仓。

桥接代码已用[中泰官方 Python SDK 内的 Linux 交易头文件 2.2.51.1](https://github.com/ztsec/xtp_api_python/tree/df77138b74ebdd1441838a3f1b036fca4c61d6c2/source/Linux/xtp_api_python3_2.2.51.1/xtpapi)通过 C++17 语法编译。资金、持仓、当日限价报查撤、部分成交和断线停单均使用离线替身测试。未链接券商动态库，未连接测试或实盘账户。

涉及外部系统接入时，请先向券商核实客户资格、软件版本、部署环境和接入方式是否已获认可。终端权限或 SDK 本身不能证明外部接入资格。参见[《证券公司交易信息系统接入管理规范（试行）》第 2、6、13、32 条](https://www.amac.org.cn/xwfb/tzgg/202608/P020260902356065183745.pdf)。

## 安装本机网关

在与工作台宿主相同的 Linux 用户下运行。准备 Python 3.9+、C++17 和券商授权的匹配头文件与动态库。仓库用户先在包目录运行 `pnpm run build`。安装包不带券商 SDK。指定 `SDK_INCLUDE` 为包含 `xtp_trader_api.h` 的目录，`SDK_LIBRARY` 为交易动态库绝对路径。按券商说明配置依赖库搜索路径。

```sh
c++ -std=c++17 -O2 -fPIC -shared -pthread -I"$SDK_INCLUDE" gateway/xtp.cpp "$SDK_LIBRARY" -o gateway/xtp.so
python3 gateway/start.py
```

## 启动前配置

- 用 `BROKER_PROFILE` 指定只有部署人可写的本地 JSON 文件。字段为 `provider`（`xtp`）、`mode`（`testnet` 或 `live`）、`account`（保留前导零的资金账号字符串）、`instance`（此网关的唯一名称）、`ip` 和 `port`（券商分配的交易节点 IPv4 和整数端口）、`localIp`（本机网卡 IPv4）、`client`（1 到 99 的未占用整数客户端号）、`logs`（受保护的 SDK 日志目录，须已存在）。
- 环境变量 `BROKER_MODE`、`BROKER_ACCOUNT`、`BROKER_INSTANCE` 必须与文件逐项相符。环境由获配地址和账号决定，SDK 没有返回可独立核对的仿真标志。必须使用券商确认的地址，仿真与实盘分开配置，不能确定归属时保持只读。测试和实盘密码分别由 `XTP_TESTNET_PASSWORD` 和 `XTP_LIVE_PASSWORD` 提供，仅设置该进程对应的一项。还需向中泰申请对应的软件开发代码，测试或实盘分别使用 `XTP_TESTNET_KEY` 或 `XTP_LIVE_KEY`。
- 将 `BROKER_PORT` 设为未占用的 1024 到 65535 端口，用 `python3 -c "import secrets; print(secrets.token_hex(32))"` 生成每实例独立的 `BROKER_SECRET`。在工作台的账户、终端实例、端口、密钥字段填入相同的值。工作台不接收交易密码和交易节点地址。
- 启动默认只读。先核对账户资产与可用资金。完成报告、授权及本机验收后，网关写入需设置 `BROKER_TRADING=1`，实盘还需在工作台填入 `confirmLive=LIVE`。只接受本机签名请求。

## 使用限制

只支持沪深主板和创业板普通 A 股，按 100 股整数倍，价格步长 0.01 元。含不支持品种的持仓、非普通账户、查询失败或持仓超过 10000 行时拒绝探测。按可用和预扣资金计算现金，不把预留的证券资产字段当作净值。

每日开市前重启程序。断线或结果未知时停单，在券商端核对委托与成交后再恢复。保留主目录 `.dsh-invest-broker` 下的去重数据库，勿重复使用客户订单号。查撤只允许已登记的单号并复核券商返回的客户编号，撤单受理后须查到已撤或部撤。

仓库离线验证可运行包内 `pnpm exec vitest run tests/driver.spec.ts` 和仓库根目录 `python3 -B packages/dsh-invest-broker/tests/cn_native.py`。

同一系统用户下，同一接入协议、环境和资金账户的所有终端共享客户订单号去重记录。查单与撤单还会核对原终端实例和北京时间下单日期。撤单请求发出后，重复请求只查询结果，不再次提交。若撤单失败或未确认，请在券商端核对并处理。

## 挂单与估值

通过 [QueryOrdersByPage 回调](https://xtp.zts.com.cn/docs/xtp-api/XTP_API接口说明与示例代码%20-%20XAlgo/TraderSpi.html) 分页查询当日委托。每页最多 250 条，上限 100 页，超时或分页不连续时整个查询失败。冻结资金取预扣金额 withholding_amount。

只读模式可查询挂单。遇到无法识别的未完成委托或重复订单号时，整次查询失败。网关仅保存客户单号的摘要，因此列表只返回券商单号，不能据此直接撤销其他来源的订单。更新插件后需同步更新并重启本机网关。
