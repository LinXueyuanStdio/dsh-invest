# 独立应用 · 包、图标和 README

## 包结构与接线

用[根模板](../../../../templates/README.md)生成 `apps/dsh-invest-app-<slug>/`。[工作区](../../../../pnpm-workspace.yaml)已覆盖 `apps/*`。需要页面栈或跨源聚合时，再读[世界包](../../../../apps/dsh-invest-app-world/package.json)和[产业链包](../../../../apps/dsh-invest-app-industry-chain/package.json)。先挑唯一的包名、导航 id、页面 kind 和 scene 前缀。例如 `dsh-invest-app-world`、`world`、`world:focus`、`world:snapshot` 分别负责装载、切页、压栈和订阅。

| 文件 | 核对 |
|---|---|
| `package.json` | `type: module`，`main` 与 `exports["."]` 指 host，`exports["./client"]` 指浏览器产物，导出 locale 和 package.json。`icon` 指向 `icon.svg`。仓库子目录、首页、双语简介、license 与实际包一致 |
| [cordis.patch.yml](../../../../apps/dsh-invest-app-world/cordis.patch.yml) | `dsh.bundle.patch` 指向该文件，独立 insert 的 id 和 name 均为**完整 npm 包名**，两半 `export const name` 和 client banner 也用它。`dsh.client.platform` 为 web，`dsh.client.inject: ["dsh-invest"]` 是包名依赖提示，服务接线仍要动态注入 |
| `src/index.ts`、`src/host/` | 注册场景、聚合和动作，禁止 React、DOM 或浏览器副作用 |
| `src/shared/` | 稳定 id、参数和载荷类型、纯校验与转换。拆开仅 host 使用的 source 表，别将凭据或 Node 模块传到浏览器 |
| `src/client/index.tsx`、`src/client/` | 注入、入口、组件、字典、样式与订阅。优先把纯数据派生从渲染分离 |
| `scripts/`、tsconfig、Vitest | 按本包配置构建和验证，分 host/node 与 client/jsdom。检查从样例带来的 marker、测试夹具、路径、署名、许可证和无用依赖 |
| `locale/zh.json`、`locale/en.json` | `meta.title` 是短应用名，`meta.description` 说明先装工作台、核心功能和用户能做的事情，与包简介和实际能力一致 |

- 用 pnpm，依赖在本包声明。仓内核心按样例设 `peerDependencies` 的 `workspace:^1.0.0` 和 `devDependencies` 的 `workspace:*`。宿主 React、React DOM、已使用的 UI 原语依照当前样例声明 peer 和开发依赖。实际打包的第三方库声明依赖并补许可。生成私有包后在仓库根用 `pnpm install` 更新唯一的 `pnpm-lock.yaml`，只跑本包定向命令。正式纳入仓库发布时再核对根 [package.json](../../../../package.json) 的 `build:all`、`check:all` 转发。
- 复用[构建配置](../../../../apps/dsh-invest-app-world/scripts/build-config.mjs)里的 `clientBanner(pkg.name)`、`CLIENT_EXTERNAL`、`CLIENT_FOOTER`。host 为 Node ESM `lib/index.js`，client 为浏览器 CJS factory `lib/client.js`。核查构建后无核心副本、重复 React、运行时 CDN 或未声明 external。`files` 要含所有运行时 chunk、patch、locale、icon、截图清单、README、LICENSE、CHANGELOG 和必要的第三方声明，排除源码、测试、脚本、密钥和 map。
- 工作台是使用前提，独立应用按需安装。参照[组合包验证](../../../../apps/dsh-invest-workbench/scripts/verify.mjs)，不要默认把应用并进 workbench。确认 `latest / next` 与依赖通道相容。新增可公开安装的入口同步检查根中英文 README 和工作台说明。创建、验证应用不意味着发布。

## 设计 icon.svg

先并排看当前[世界图标](../../../../apps/dsh-invest-app-world/icon.svg)和[产业链图标](../../../../apps/dsh-invest-app-industry-chain/icon.svg)。两者用同一底板，靠轮廓和色系辨认。以下是目前应用家族的视觉约定。

1. 选一个能概括用途的轮廓，例如经纬线代表世界、堆叠立方体代表产业链。试着缩到 16px 仍能说出画的是什么。优先减少细节，不放缩写、小字或难辨的细刻度。
2. 使用自包含 SVG，`xmlns`、`viewBox="0 0 32 32"`、宽高 128、`role="img"`、`aria-label` 为包名。参照样例用 `rx="7"` 的全幅浅色圆角底、细内边和同色系深色主体。主体约占中央 20–22 单位，留出光学边距。相邻应用避免同形同色。固定底色的商店图标可用内嵌渐变。
3. 禁止脚本、外部 URL 资源、字体依赖或嵌入位图。检查 XML、图形裁切、渐变引用和缩小后的对比。实际渲染 16/24/32/128px，在明暗背景和插件列表看一遍。导航图标另用随宿主主题、尺寸变化的图形，意象一致即可。

## 面向用户写 README.md

参考[世界](../../../../apps/dsh-invest-app-world/README.md)和[产业链](../../../../apps/dsh-invest-app-industry-chain/README.md)。让读者先完成一项任务，再决定是否读开发说明。

1. 图标、完整包名、中文名和真实可用的徽章。首屏写明“请先安装 dsh-invest-workbench”，用一句话说清对象、操作和结果，配一张已出数据的主界面图。
2. 安装写清桌面端「插件」页、同一 profile、Web 命令、重启 DSH、刷新和实际导航名称。下例替换包名，未发布时明确本地安装方式，不承诺注册表已有。
   ```sh
   dsh plugin --profile web add dsh-invest-workbench
   dsh plugin --profile web add dsh-invest-app-world
   ```
3. 从一个真实问题写到点击顺序、结果解读和下一步。说明单位、日期、覆盖范围、数据缺失和重试。把“场景 → 候选 dataset / 提供包 → 必需或可选 → 更新与降级”列成表，区分应用计算、上游事实和 AI 推断。需要密钥时只写配置入口。
4. 开发部分列包目录、定向构建测试、加载本地包路径、扩展点和数据许可。不要让读者从仓库根注册 bundle。host 变更重启，client 重建后刷新。
5. 配图从本次核验过的真实界面选取，脱敏后放 [assets/readme](../../../../assets/readme/)，用含画面含义的 alt 和 npm 可访问的 raw 图片地址。按[商店校验](../../../../apps/dsh-invest-app-world/scripts/verify-plugin.mjs)准备 `screenshots.json` 与 `screenshot.json`，两份逐字节相同，数组含 1–8 个不重复的 `https://raw.githubusercontent.com/` 图片链接，主图在前。逐项核对分支、大小写、仓内资源和打包清单，未上传图片不要宣称已在线验证。
