# 04 · 包骨架与装进 DSH

按[仓库模板](../../../../templates/README.md)生成包后，先在本包完成构建、测试和打包预览。以下区分仓内私有示例和可独立发布的包。

## 1 · 包目录

```
dsh-invest-provider-<slug>/
├─ icon.svg              插件管理页的包图标
├─ README.md             安装、配置、使用与限制
├─ package.json          name / exports / dsh.bundle.patch / files / peerDependencies
├─ cordis.patch.yml      一个 insert 行；id === name === 包名
├─ tsconfig.json         检查 src、tests 和 Vitest 配置
├─ vitest.config.ts      environment: 'node'
├─ scripts/build.mjs     esbuild → lib/index.js + 产物自检
├─ scripts/verify-pack.mjs   pnpm pack --dry-run 核对清单与内容
├─ locale/{zh,en}.json   插件管理页的展示元数据
├─ src/index.ts          host 入口（name / inject / apply）
├─ src/shared/**         descriptor 字面量、manifest、wire 词汇
├─ src/host/**           切面、URL 构造、解析、符号语法
└─ tests/**              conformance + facets + index
```

有浏览器半时再加 `src/client/index.ts`、`lib/client.js` 产物、`exports["./client"]`、
`dsh.client.platform = "web"`，构建脚本改成双入口。参照[浏览器扩展示例](examples/client/README.md)核对入口和打包。

**目录不是教条**：单入口包可以把 `src/config.ts` 放在 `src/` 根，有浏览器半的包才有
`src/client`；但 `src/{shared,host}` 这条线是有用的：`shared/` 里不许出现 `ctx`、
不许 import `host/`，它是纯数据。

## 2 · `package.json` 逐项

下表给出独立包示例。在本仓库内用 `peerDependencies.dsh-invest: workspace:^1.0.0` 和
`devDependencies.dsh-invest: workspace:*`，并按同类包检查 pack 改写后的版本范围。

| 键 | 值 | 漏了会怎样 |
|---|---|---|
| `name` | `dsh-invest-provider-<slug>` | 构建自检直接失败 |
| `type` | `"module"` | — |
| `main` / `exports["."]` | `./lib/index.js` | 宿主加载不到 |
| `exports["./locale/*.json"]` | `./locale/*.json` | 插件管理页没有名字 |
| `dsh.bundle.patch` | `./cordis.patch.yml` | 安装时被跳过整包 |
| `dsh.client.platform` | `"web"`（**仅**有客户端半时） | 浏览器半不加载 |
| `files` | `lib/index.js` `cordis.patch.yml` `locale/*.json` `icon.svg` README CHANGELOG LICENSE THIRD-PARTY-NOTICES | 用户装到的是不完整包 |
| `peerDependencies.dsh-invest` | `^1.0.0`（semver，不是 `workspace:`） | 装出**第二份核心** = 两份注册表、界面上什么都没有 |
| `dependencies` | **默认不写**；确实要上游 SDK 或二进制解析库（`xlsx`）才写 | 把核心写进这里 = 第二份核心；有运行期依赖还要改 `verify-pack` 的那条断言（见 §6） |
| `devDependencies` | `dsh-invest: ^1.0.0`、typescript、vitest、esbuild、（按需）`@types/node` / schemastery | 类型或测试跑不起来 |

需要 `Config` schema（要在插件管理页出配置表单）时才把
`@deepseek-ai/schemastery` 放进 peerDependencies，并且构建脚本要把它留成外部
（esbuild 的 `external`）。不需要就别加。

运行期依赖的现成例子只有少数包（`xlsx` 解析、交易所 SDK、OTel / 图标库）；
其余包一律零运行期依赖；**核心永远不进这里**。

## 3 · 仓库内与独立包的类型解析

- 仓库内沿用[共享配置](../../../../templates/common/tsconfig.json)。`tsconfig.json` 覆盖 `src`、`tests` 和 `vitest.config.ts`，通过 paths 对齐工作区公开入口。测试用 alias 指向 `dsh-invest/identity`、`dsh-invest/testing` 的实现。
- 独立包使用已安装核心的 exports 和类型声明。去掉仓内 paths、Vitest alias、`workspace:` 依赖以及构建和验包脚本对仓库内部工具的相对引用。用干净目录验证安装后的类型、运行期依赖和测试。

## 4 · `cordis.patch.yml`

```yaml
- insert:
    - id: dsh-invest-provider-<slug>
      name: dsh-invest-provider-<slug>
```

形状只允许这一种（`- insert:` / `- id:` / `name:`）。`id === name === 包名`：
两者不同会让「同 id 后写赢」的去重失效。要加 `config:` 得先确认宿主版本支持。

## 5 · 构建自检

生成包的 `scripts/build.mjs` 构建宿主入口并检查核心运行期导入。宿主通过注入使用核心服务，类型用 `import type`。有浏览器入口时核对 factory 使用完整包名，并检查产物没有打入核心和重复的 React。

接通真实上游后，针对每个数据面补产物检查。选择代表性域名、关键路径和上游字段名作为标记，可发现构建成功但遗漏切面的情况。离线示例无需伪造上游地址。

## 6 · 验证用户实际安装的内容

运行 `pnpm run verify:pack`。生成包会加载宿主产物，检查注册入口、patch 和 `pnpm pack --dry-run --json` 列出的随包文件，排除源码、测试、脚本和 map。有客户端半时还检查 factory 首尾。

独立分发前再检查 tarball 内的 `package.json`。核心应为兼容的 semver peer，运行期只声明实际使用的依赖。核对第三方声明和许可证全文。

## 7 · 装进 DSH

本地开发时从构建好的插件包目录运行以下命令。`web` 换成已启用工作台的开发 profile。

```sh
dsh plugin --profile web add .
```

装完**必须重启 DSH**（host 半是 Node 模块），再刷新页面。确认装上：

```bash
dsh --profile web --dump-config | grep -E '^\s*- id: dsh-invest'
```

`cordis.patch.yml` 会由 `dsh.bundle.patch` 自动应用；不需要改宿主的任何文件。

`manifest.plugin` 与插件页的分组行是两条链：

- `manifest.plugin` 不写，`/provider-status` 直接跳过这个 venue，插件页那一行于是显示
  「已关闭」、行页写「未注册」——尽管 `/health` 里 venue 数是正的。**必须写**。
- 插件页的源分组行由核心的**静态目录**维护。外部包不在目录里时，数据照常工作，只是
  没有分组行与配置齿轮；想让它出现，需要向上游提交一次目录登记。这不是安装失败。

## 交付材料

### icon.svg 设计与验收

- 包根的 `icon.svg` 用于识别插件。先看同类包与目标席位，选一个能辨认来源的主形或字母标记。
  优先用有使用依据的品牌素材并在第三方声明中注明来源。没有可用素材时自行设计，避免沿用模板或其他源的标志。
- 使用正方形 `viewBox`，四周留白，轮廓在小尺寸仍清楚。避免小字、密集线条、外部字体和远程资源。
  SVG 自包含，无脚本、事件处理器或外链。分别在浅色、深色背景预览 16、32 和 128 px，检查裁切、对比度及辨识度。
- 按仓库惯例设置 package.json 顶层 `"icon": "icon.svg"`，把文件写入 `files`，核对打包清单和安装后插件页。
  venue、标的或图表内的图标按各自契约另验。

### README.md 写作顺序

1. 首段说明数据发布者、覆盖范围、是否需要账户或授权、装好后从哪里看到数据。标明仅提供接口或还需安装的消费插件。
2. 给出与包名一致的安装、启用、重启和最小使用步骤。列出配置项、凭据获取入口、作用域、缺配表现。示例仅用占位值。
3. 按实际能力列出市场、周期、复权或 dataset ID、参数示例、单位、时区、刷新频率、绑定的 scene 和页面。
   说明可观察的成功结果与实际来源，明确合法空、部分覆盖、旧值和失败的区别。纯接口给出可复现的读取示例。
4. 记录额度范围、限流与重试、历史边界、已知限制和常见错误的处理方法。链接官方依据与随包第三方声明。
   按文档走一遍最短路径，核对名称、字段和结果与当前实现一致。未实测的步骤要标明。

## 8 · 从离线示例接入真实服务

先验证示例的查询与卸载，再按[宿主片段](examples/host/README.md)补齐需要的能力。接入数据时更新发布方、权限、配额、时间和单位说明，替换样例标识、数据与测试预期。按[打包清单](10-checklists/08-packaging-and-verification.md)验证。私有包在本地即可加载，发布另行确认。
