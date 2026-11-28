# `src/client/`：提供界面的样例

这个文件夹默认**不参与构建**，也不进 typecheck（`tsconfig.json` 的 include 只覆盖
`src/**/*.ts`）。它是四个片段的样例：

| 文件 | 演示什么 | 对应指南 |
|---|---|---|
| `index.tsx` | 浏览器半入口：动态注入 + 三处首页注册 + 详情 tab | `references/03-provide-ui/README.md` §5 |
| `home-tab.tsx` | 首页 tab：`invest.data` 订阅、四态、`active` 门控 | `references/03-provide-ui/home.md` §2 |
| `home-card.tsx` | 首页卡片的组件与详情（**不取数**） | `references/03-provide-ui/home.md` §3 |
| `detail-tab.tsx` | 标的详情 tab：注册、`when`、`ctx.market` | `references/03-provide-ui/instrument-detail.md` §2 |

## 启用它的四步

**1) `tsconfig.json`**

```jsonc
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "paths": {
      "dsh-invest": ["../../packages/dsh-invest/src/index.ts"],
      "dsh-invest/identity": ["../../packages/dsh-invest/src/identity.ts"],
      "dsh-invest/testing": ["../../packages/dsh-invest/src/testing.ts"],
      "dsh-invest/client/service": ["../../packages/dsh-invest/src/client/service.ts"],
      "dsh-invest-home": ["../../packages/dsh-invest-home/src/index.ts"],
      "dsh-invest-home/client/service": ["../../packages/dsh-invest-home/src/client/service.ts"]
    }
  },
  "include": ["src/**/*.ts", "src/**/*.tsx"]
}
```

**2) `package.json`**

- `exports` 加 `"./client": "./lib/client.js"`；
- `files` 加 `"lib/client.js"`（不加时本地能跑、装到用户机器上什么也没有）；
- `dsh.client.platform = "web"`；可选 `dsh.client.inject = ["dsh-invest", "dsh-invest-home"]`
  （信息性：影响 factory 预取与 HMR 摘要，不是服务注入）；
- `peerDependencies` 加 `react` / `react-dom`（`^18`）与 `dsh-invest-home`；
- `devDependencies` 加 `react` / `react-dom` / `@types/react` / `@types/react-dom` /
  `dsh-invest-home`；
- `scripts.verify:pack` 不变，但要按第 4 步加两条断言。

**3) `scripts/build.mjs` 加第二个入口**

```js
import {
  CLIENT_EXTERNAL, CLIENT_FOOTER, clientBanner,
} from '../../../packages/dsh-invest/scripts/esbuild-config.mjs';

const CLIENT_BANNER = clientBanner(pkg.name);

await build({
  absWorkingDir: new URL('..', import.meta.url).pathname,
  entryPoints: ['src/client/index.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',                 // 浏览器半是 CJS factory，带 banner/footer
  platform: 'browser',
  target: ['es2022'],
  external: [...CLIENT_EXTERNAL, 'dsh-invest', 'dsh-invest-home'],
  mainFields: ['browser', 'module', 'main'],
  sourcemap: true,
  charset: 'utf8',
  banner: { js: CLIENT_BANNER },
  footer: { js: CLIENT_FOOTER },
});
```

并在自检里加三条：`lib/client.js` 非空、以 `CLIENT_BANNER` 开头（Desktop 按包名校验）、
含 `CLIENT_FOOTER`。完整先例：`integrations/dsh-invest-provider-ccxt/scripts/build.mjs`。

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
pnpm --filter dsh-invest-provider-<slug> run check:all   # build + typecheck + verify:pack + test
```

界面本身必须走真实页面（技能 `writing-e2e-ui-checks`）：打开投资面板 → 首页 tab/卡片 →
详情页 tab → 断言真实文本与数字 → 截图自己看过。
