# Changelog

## Unreleased

- 目录改成 `/v2/assets` 全量美股（active `us_equity`），live 失败回落 paper；不再用蓝筹种子。

## 0.1.0

- 新增美股 venue `alpaca`：`1m / 5m / 15m / 30m / 60m / 1d`，不复权。
- 需要 `APCA_API_KEY_ID` + `APCA_API_SECRET_KEY`；免费档走 IEX。
