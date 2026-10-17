# 第三方声明

`dsh-invest-pine` 以 AGPL-3.0-only 发布。它的浏览器产物 `lib/client.js` **打包**了下面
三个库(不是 external),所以随本包一起分发;host 产物只把 `pinets` 标为 external,
由 profile 里的 peer dependency 提供。

| 包 | 版本范围 | 许可证 | 分发方式 |
|---|---|---|---|
| [`pinets`](https://www.npmjs.com/package/pinets) | `>=0.11`(开发用 `^0.11.1`) | AGPL-3.0-only | host 半 external(peer);client 半**打包** |
| [`@luxalgo/vela-pinets`](https://www.npmjs.com/package/@luxalgo/vela-pinets) | `^0.2.16` | AGPL-3.0-only | client 半**打包** |
| [`@luxalgo/vela`](https://www.npmjs.com/package/@luxalgo/vela) | `^0.8.4` | Apache-2.0 | 只打包 `@luxalgo/vela/plugin` 这个 chunk(由 `@luxalgo/vela-pinets` 依赖) |

说明:

- `pinets` 在 `package.json` 里是 **peerDependency**(契约:宿主提供),但浏览器产物
  必须把它打进去 —— DSH 浏览器模块表只解析宿主种子的模块(`react`、`@deepseek-ai/*`),
  解析不到 `pinets`。两份 Vela 代码不互相 import:核心若另带一份 Vela,是两份产物,
  不是两套图表实例。
- Apache-2.0 要求在再分发里保留 NOTICE(见下一节,已逐字复制);AGPL-3.0 全文另见
  本包的 [`LICENSE`](./LICENSE)。各库的完整许可证文本同时随其 npm 包分发。
- 本包与 MIT 许可的核心 `dsh-invest` 分开分发;本包只 `import type` 核心的契约类型。

## Apache-2.0 NOTICE — `@luxalgo/vela/plugin`

`lib/client.js` 打包了 `@luxalgo/vela@0.8.4`(Apache-2.0)的 `plugin` 入口。
Apache License 2.0 §4(d) 要求再分发包含该包的 NOTICE;以下逐字复制自
`node_modules/@luxalgo/vela/NOTICE`:

```
Vela
Copyright (c) 2026 LuxAlgo
https://velacharts.dev

This product includes the Vela charting library, developed by LuxAlgo.

ATTRIBUTION REQUIREMENT

Any product, website, or application that displays charts rendered by this
software must show a visible attribution to the Vela project on every page or
screen where such a chart is displayed.

The library satisfies this requirement automatically: it renders an attribution
mark (the project logomark linking to the Vela project page) on the chart
itself, enabled by default. You may restyle or reposition this mark to fit your
design.

You may disable the built-in mark (renderer feature `attribution`) ONLY if you
display an equivalent visible attribution — the name "Vela" together with a
link to the project page above — elsewhere on the same page or screen, in a
place available to your users.

Removing, hiding, or obscuring the attribution without providing the
equivalent notice described above is not permitted.

This file constitutes the NOTICE file described in Section 4(d) of the Apache
License, Version 2.0: redistributions of this software, in source or binary
form, must include a readable copy of these attribution notices.
```
