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
- 各库的完整许可证文本随其 npm 包分发;AGPL-3.0 全文另见本包的 [`LICENSE`](./LICENSE)。
- 本包与 MIT 许可的核心 `dsh-invest` 分开分发;本包只 `import type` 核心的契约类型。
