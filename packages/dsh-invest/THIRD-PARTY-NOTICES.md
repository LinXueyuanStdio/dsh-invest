# 第三方声明 / Third-Party Notices

`dsh-invest` 的 npm 包里**不包含任何第三方代码**。这份文件说明为什么，以及哪些第三方
以什么方式参与了构建或运行 —— 免得下一个人要重新查一遍。

## 结论

| 角色 | 有没有第三方代码进包 | 说明 |
|---|---|---|
| `lib/index.js`（host 半） | **没有** | 自包含 ESM，零 import（`@deepseek-ai/*` 只用到类型，构建期被擦除） |
| `lib/client.js`（浏览器半） | **没有** | 只 `require("react")` 与 `require("react/jsx-runtime")`，两者都是 external |
| 构建期 | 不适用 | `esbuild` 是 `devDependencies`，只在构建时跑，产物里没有它 |

所以本包**不需要**附带任何第三方许可全文。`LICENSE` 里的 MIT 条款只覆盖本项目自己的代码。

## 运行期依赖（不打包，由宿主提供）

浏览器半把 react 系标成 **external** —— 这是**必须**的，不是优化：DSH 的客户端模块系统
有一张冻结的**平台模块表**（React、Cordis 与静态 UI 库），每个动态 bundle 都精确针对
该基座解析其 external。DSH 自己的客户端产物里就有 `require("react-dom")`。

| 模块 | 许可 | 提供方 | 本包的角色 |
|---|---|---|---|
| `react` | MIT | 宿主 DSH 的平台模块表 | `peerDependencies`（`optional: true`） |
| `react-dom` | MIT | 同上 | 同上（本包当前未直接使用，列出来是因为它是基座的一部分） |
| `react/jsx-runtime` | MIT | 同上 | 同上 |

把 react 打进产物会同时坏两件事：产物体积，以及**版本** —— 打包进去的那份与宿主
正在跑的那份可能不是同一个实例，而 React 的两个实例会导致 hooks 直接抛错。

`peerDependenciesMeta` 把这三个标成可选，所以其它 profile 里即使没有它们的直接声明，
`npm install` 也不会因为缺 peer 而报 `ERESOLVE`。

## 构建期依赖

| 包 | 许可 | 用途 |
|---|---|---|
| `esbuild` | MIT | 把 `src/**` 打包成 `lib/index.js` + `lib/client.js` |

它只在 `pnpm run build` 时执行，不进产物、不进 tarball（`package.json` 的 `files` 是显式
清单：`lib/index.js`、`lib/client.js`、`cordis.patch.yml`、`icon.svg`、`README.md`、
`CHANGELOG.md`、`LICENSE`，加上 npm 永远会带的 `package.json`）。

## 宿主接口

本包调用的是 DSH 的公开插件契约（右侧栏席位注册、`webServer.register`、cordis 的
`effect` / `inject`），并且**只通过结构切面**使用它们：`src/client/types.ts` 里是这些
契约的最小重述，不 `value-import` 任何 `@deepseek-ai/*` 包。类型相关的一切都在构建期被
擦除，所以 host 半产物里连一条 import 都没有。
