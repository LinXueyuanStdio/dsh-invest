# Third-party notices

本包的宿主半依赖长桥官方 SDK `longbridge`（Apache-2.0 OR MIT）；它带平台原生
`.node`，构建时外置、不从源码重新打包。

## 协议依据

签名方式、请求路径与字段名依据长桥官方 OpenAPI:

- 文档:<https://open.longbridge.com/docs>
- SDK:<https://github.com/longbridge/openapi>(Apache-2.0 OR MIT)

本包是对这些公开协议的独立实现,不包含 SDK 源码,也不代表长桥官方。

## 参考实现

交易接口的限速预算(30 次 / 30 秒、间隔 ≥20ms)与排队语义参考了
`references/dsh-longbridge`(BSD-3-Clause)的 `src/throttle.ts`;本包的实现是独立
编写的普通窗口限速器,没有复制其源码。

## 商标

Longbridge / 长桥 是其权利人的商标。本包只是接入,不主张任何商标权利。
