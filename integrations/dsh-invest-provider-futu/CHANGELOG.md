# Changelog

## Unreleased

- 修复 OpenD 未启动时把宿主进程带崩：连接失败不再留下未消费的 Promise 拒绝（宿主对未处理的拒绝是 fail-loud），下一次读取会重新连接；握手失败时关掉已打开的连接。
- 目录改成 `Qot_GetStaticInfo` 全市场拉取（港股/美股/沪股/深股），退市行过滤；删除内置蓝筹种子，OpenD 未连接时目录明确失败。

## 0.1.0

- 新增四个 venue（`futu.hk` / `futu.us` / `futu.sh` / `futu.sz`）：`1m / 5m / 15m / 30m / 60m / 1d`。
- 走本机 FutuOpenD 的 WebSocket 33333；协议帧与最小 protobuf 编解码自带，无运行期依赖。
