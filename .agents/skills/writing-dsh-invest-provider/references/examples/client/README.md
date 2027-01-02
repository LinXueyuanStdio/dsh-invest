# 浏览器扩展示例

一次选择需要的入口，按当前包的公开类型核实用法。以下片段中的 `acme` 和展示名需改为实际值。要直接创建一级应用，先按[应用技能](../../../../writing-dsh-invest-app/SKILL.md)运行根目录模板。

| 文件 | 演示什么 | 对应指南 |
|---|---|---|
| [index.tsx](index.tsx) | 浏览器半入口：动态注入 + 三处首页注册 + 详情 tab | [页面与 tab](https://docs.dsh-invest.com/page-tabs) |
| [home-tab.tsx](home-tab.tsx) | 首页 tab：`data.scene` 快照与订阅、旧值提示、重试、`active` 门控 | 技能 writing-dsh-invest-provider 的首页分册 |
| [home-card.tsx](home-card.tsx) | 首页卡片的组件与详情（**不取数**） | 技能 writing-dsh-invest-provider 的首页分册 |
| [detail-tab.tsx](detail-tab.tsx) | 标的详情 tab：注册、`when`、`ctx.market` | [页面与 tab](https://docs.dsh-invest.com/page-tabs) |

## 启用它的四步

**1) `tsconfig.json`**

```jsonc
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "lib": ["ES2022", "DOM"]
  },
  "include": ["src", "tests", "vitest.config.ts"]
}
```

保留原有类型配置。若显式指定 `lib`，包含 `DOM` 以支持 `IntersectionObserver` 和 `document`。

独立包从已安装的 `dsh-invest` / `dsh-invest-home` 解析；仓库内按创建命令生成的配置检查类型。

**2) `package.json`**

- `exports` 加 `"./client": "./lib/client.js"`；
- `files` 加 `"lib/client.js"`（不加时本地能跑、装到用户机器上什么也没有）；
- `dsh.client.platform = "web"`；可选 `dsh.client.inject = ["dsh-invest", "dsh-invest-home"]`
  （信息性：影响 factory 预取与 HMR 摘要，不是服务注入）；
- `peerDependencies` 加 `react` / `react-dom`（版本与工作台匹配）与 `dsh-invest-home`；
- `devDependencies` 加 `react` / `react-dom` / `@types/react` / `@types/react-dom` /
  `dsh-invest-home`；
- `scripts.verify:pack` 不变，但要按第 4 步加两条断言。

**3) 核对浏览器构建入口**

仓内新生成的包会根据 `dsh.client` 开启第二个入口，沿用随包的 `scripts/build.mjs`。独立维护构建脚本时可参考下面的代码。

```js
import { fileURLToPath } from 'node:url';

/*
 * 浏览器半是 CJS factory：宿主 __ModuleLoader__ 按 banner 里的包名登记它，
 * Desktop 还会核对这个名字，写错一个字符就是整份客户端插件静默不注册。
 */
const CLIENT_EXTERNAL = [
  'react', 'react-dom', 'react-dom/*', 'react/jsx-runtime', '@deepseek-ai/*',
];
const CLIENT_BANNER = [
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
  'var module = { exports: {} };',
  'var exports = module.exports;',
].join('\n');
const CLIENT_FOOTER = '\nreturn module.exports;\n}});';

await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: ['src/client/index.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  // `dsh-invest/client` 是宿主模块表里的运行期外部模块；只外部化这一个子路径，
  // 不要把整包标 external（identity 这类纯函数子路径在浏览器里没有模块行可查）。
  external: [...CLIENT_EXTERNAL, 'dsh-invest/client', 'dsh-invest-home/client'],
  mainFields: ['browser', 'module', 'main'],
  sourcemap: true,
  charset: 'utf8',
  banner: { js: CLIENT_BANNER },
  footer: { js: CLIENT_FOOTER },
});
```

并在自检里加三条：`lib/client.js` 非空、以 `CLIENT_BANNER` 开头、含 `CLIENT_FOOTER`。
`package.json` 的 `files` 不要收 `*.map`：sourcemap 只留在构建目录。

**4) `scripts/verify-pack.mjs` 加两条**

```js
check(pkg.exports?.['./client'] === './lib/client.js', 'exports["./client"] 指向浏览器产物');
check(pkg.dsh?.client?.platform === 'web', 'dsh.client.platform = web');
```

## 删掉不用的

- 不要首页卡片：删 `home-card.tsx` 与 `index.tsx` 里对应的两段注册。
- 不要详情 tab：删 `detail-tab.tsx` 与 `index.tsx` 里的 `registerAcmeDetailTab`。
- 只做一个 tab：保留 `index.tsx` 的最小骨架即可。

**别把 `src/client` 留在包里却不接线**：复制的包会多发一份源码、多一份维护负担，而用户
看不到任何界面。要么按上面四步接通，要么删掉。

## 验证

```bash
pnpm run check:all   # build + typecheck + verify:pack + test
```

界面本身必须走真实页面：把包装进 DSH profile，重启宿主 → 刷新页面 → 打开投资面板 →
首页 tab/卡片 → 详情页 tab → 断言真实文本与数字 → 截图自己看过。
