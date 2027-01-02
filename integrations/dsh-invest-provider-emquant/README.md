<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-emquant/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-emquant</h1>

<p align="center"><strong>东方财富掘金</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-emquant"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-emquant?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-emquant/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[东方财富证券](https://emt.18.cn/) 的量化终端支持策略开发、仿真与实盘执行。本包通过本机 Python 策略连接证券账户，使用终端签发的 Token。

## 安装与配置

```bash
pnpm add dsh-invest-provider-emquant
```

按[终端快速开始指南](https://emt.18.cn/api/quant-help/guide/guide.html)完成登录，在「系统管理」中查看本机 Token。将它设为策略进程的 `EMQUANT_TOKEN`。工作台连接使用自行生成的 `BROKER_SECRET`，两者分开保存。

## 策略接入

使用东方财富量化终端的 Python 策略 SDK，委托以 `cl_ord_id` 关联，按账户及策略 ID 复核。参见[策略与定时器](https://emt.18.cn/api/quant-help/python/python_basic.html)、[资金持仓查询](https://emt.18.cn/api/quant-help/python/trade_data.html)、[交易数据结构](https://emt.18.cn/api/quant-help/python/python_object_trade.html)和[Python 交易接口](https://emt.18.cn/api/quant-help/python/book.pdf#page=290)。

涉及外部系统接入时，请先向券商核实客户资格、软件版本、部署环境和接入方式是否已获认可。终端权限或 SDK 本身不能证明外部接入资格。参见[《证券公司交易信息系统接入管理规范（试行）》第 2、6、13、32 条](https://www.amac.org.cn/xwfb/tzgg/202608/P020260902356065183745.pdf)。

## 部署

1. 仅用于已获准在本人终端运行外部 Python 策略的普通证券现金账户。安装与终端匹配的 gm SDK，需支持 3.0.163 新增的 `get_cash` 和 `get_position`，以及策略定时器。插件不带 SDK。仓库用户先在包目录执行 `pnpm run build`。
2. 在终端创建并关联专用策略。设置 `BROKER_INSTANCE` 为策略 ID，`BROKER_ACCOUNT` 为所关联的交易账户 ID，`EMQUANT_TOKEN` 使用终端为本机签发的密钥。仅支持 `BROKER_MODE=live`，SDK 实时模式本身无法区分仿真和实盘。请先核实实际绑定的账户。
3. 设置 `BROKER_PORT` 为未占用的 1024 到 65535 端口，用 `python -c "import secrets; print(secrets.token_hex(32))"` 为本策略生成独立的 `BROKER_SECRET`。密钥不要写入脚本。进入包内 `gateway` 目录执行 `python main.py`。策略定时器处理本机签名请求，所有 SDK 调用都在策略事件线程执行。
4. 工作台填写账户 ID、策略 ID、端口和网关密钥，无需提交终端 token。默认只读，核实可用资金和可卖量并完成券商要求的报告、授权及本机验收后，写入还需网关启动时设置 `BROKER_TRADING=1`，工作台填写 `confirmLive=LIVE`。

## 范围

仅支持沪深主板、创业板普通 A 股的当日限价单，100 股整数倍，价格步长 0.01 元。持有其他品种时拒绝探测。没有使用 CSV 或 DBF 文件下单。断线、策略重启或报单结果未知时先到终端核对，不自动补发。保留主目录 `.dsh-invest-broker` 中的去重记录，勿重复使用客户订单号。

目前只做离线验证，未连接券商或正式 SDK。在包目录执行 `python -B tests/test_strategy.py` 和 `pnpm exec vitest run tests/driver.spec.ts` 可复查。

同一系统用户下，同一接入协议、环境和资金账户的所有终端共享客户订单号去重记录。查单与撤单还会核对原终端实例和北京时间下单日期。撤单请求发出后，重复请求只查询结果，不再次提交。若撤单失败或未确认，请在券商端核对并处理。

## 挂单与估值

通过[掘金策略接口 get_unfinished_orders](https://emt.18.cn/api/quant-help/python/book.pdf#page=303) 查询策略可见范围内所选账户的未完成委托。持仓估值取 price，冻结资金取 order_frozen。

只读模式可查询挂单。遇到无法识别的未完成委托或重复订单号时，整次查询失败。网关仅保存客户单号的摘要，因此列表只返回券商单号，不能据此直接撤销其他来源的订单。更新插件后需同步更新并重启本机网关。
