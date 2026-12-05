# 兼容性与已接受的限制

本插件与宿主、与各个可选服务之间的**边界**,以及每条边界的证据。只记别的文件
没有承载的**决定**与**限制**;代码能自证的不重复。

最后核对:**2026-12-05**,目标宿主 `@deepseek-ai/dsh` `0.2.2-rc.3`、`@deepseek-ai/schemastery` `3.18.4`。
本仓库版本:核心 `0.5.0` / 首页 `0.3.0` / 东财 `0.4.0` / Viben `0.2.0`。

> **路径约定(M0 起)**:核心包住在 [`packages/dsh-invest/`](./packages/dsh-invest),
> 所以本文里的 `src/...`、`scripts/...`、`lib/...`、`package.json` 一律相对**该目录**;
> workspace 清单、锁文件与本文这类仓库级文档在**仓库根**。

---

<a id="u-11"></a>
## 1 · 宿主兼容声明:本插件**有**准入门禁(2026-10 起)

这是本文件最要紧的一条。**它的结论在 2026-10 翻转了一次**，所以先读表、再读后面那段"为什么"。

harness 的插件兼容预检只审查 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 这两族
`peerDependencies`(证据:`packages/boot/app-boot/src/plugin-compatibility.ts`,semver +
`includePrerelease`)。它**只读版本范围** —— 不扫 import、不查包是否存在、
`dependencies` 与 `peerDependenciesMeta` 一个都不读。本插件的 `peerDependencies` 是:

| 依赖 | 是否被预检审查 | 为什么 |
|---|---|---|
| `@deepseek-ai/dsh-client-ui-primitives` | **是** | 关闭图标(`src/client/invest/window-layer.tsx`)、`Menu`(`src/client/components/trading-header.tsx`)、模态面 `Modal` / `useModalLayer`(`activity-dialog`、`preferences-dialog`、向导/启动器/编辑器、下单抽屉、账户编辑与连接弹层)与偏好卡片里的下拉(`Menu` + `Button` + chevron 图标)/ 开关 `Switch`(`src/client/components/settings-card.tsx`)的**真实 value import**。范围 `>=0.2.2-rc.1`、`optional` —— 核心代码只用到 `0.2.0-rc.2` 就有的面,地板取套件最高的那一段(见下条) |
| `@deepseek-ai/dsh-client-ui-dockkit` | **是** | 窗口停靠。范围 `>=0.2.2-rc.1`、`optional` —— 0.2.0-rc.2 的 dockkit/slots 把 cordis 钉在 `~4.0.4`,与 primitives 0.2.2-rc.5 的 `~4.1.0` 冲突,所以三个 peer 的地板一起抬 |
| `@deepseek-ai/dsh-client-ui-primitives`(资产插件) | **是** | 「打开实盘」失败的宿主 `Modal`(portal / 遮罩 / Esc / 焦点归还归宿主;正文是失败原文 + 重试 / 关闭)。范围 `>=0.2.2-rc.1`、`optional` —— 用到的 `Modal` API 在 `0.2.0-rc.2` 就有,地板跟套件其它包一致 |
| `@deepseek-ai/dsh-client-ui-primitives`(自选插件) | **是** | 行菜单 / 更多 / 筛选 / 行模式 / 分组新建 / 分享菜单都用宿主的 `Menu`;右键菜单靠 `contextual` + `anchorPoint` 定位,这两个 API 从 `0.2.2-rc.1` 才有。表格设置弹层用宿主的 `Modal`(headless,portal / 遮罩 / Esc / 焦点归还归宿主;`Modal` 本身早于这个版本)。自选包的 peer 是 `>=0.2.2-rc.1`、`optional`。**这条地板也是核心的**:npm 对 peer 只解析一个版本,而 `>=0.2.0-rc.2` 按 semver 的预发布规则匹配不到 `0.2.2-rc.x`,两段范围并存在空目录里直接 `ERESOLVE`;所以套件里声明这三个 peer 的可发布包(核心 / 首页 / AI / infoway / 自选 / 资产)统一写 `>=0.2.2-rc.1` |
| `@deepseek-ai/schemastery` | 否(不匹配 `dsh-*` 两族) | 提供 `Config` schema。同一实例要求 → 必须是 peer,而不是 dependency |
| `react` / `react-dom` | 否 | 浏览器半的平台种子模块,由宿主 loader 提供 |

**门禁的后果比"被审查"严重得多，这才是这一节真正要讲的事**：我们是 **bundle**
（`dsh.bundle.patch` + profile 的 `bundles` 列表里有 `dsh-invest`），所以 peer 不满足时
宿主走的是 `skippedBundles` —— **patch 层永不加载 ⇒ tab / 路由 / 设置卡片全没，
而文档原文说这种跳过 "nothing is printed"**。

⚠️ **因此"探不到原语就给升级提示"这种降级在结构上做不到**：那时候还没有任何我们的代码在运行。
能做的只有三件：① 范围下界选成"确实有这些原语的第一个版本"（套件里取最高那一段，`primitives` 是 `>=0.2.2-rc.1`）；
② 在这里与 README 里**写明**"低于该版本的宿主上本插件会静默不加载"（是宿主的行为，不是我们的）；
③ 巡检宿主发布，把范围维护当成例行事项。**用无上界的 `>=`，不要用 caret** ——
参照项目 `DSH-better-sidebar` 的 12 个 `^0.2.0-rc.2` 在下一列（`0.3.0-rc.1`）实测全为 false。

> **在这之前**（0.1.0 的前半程）本插件**没有任何 `dsh-*` 族的 peer**，所以预检无事可判、在任何
> dsh 版本上都放行。那次选择的理由是"不 value-import 任何 `dsh-*` 包、服务面全靠结构性重述"；
> 它被 2026-10 的取证推翻了（`U-11`，本节）——
> 我们**确实**有一个真实 value import，而"不声明 peer"并不能让那个 import 消失，
> 只会让它在宿主升版后静默失效。

> **⚠️ 一个上游打包缺陷（2026-10 实测，决定了我们的测试替身是必需的而不是偷懒）**：
> 发布到 registry 的 `@deepseek-ai/dsh-client-ui-primitives@0.2.0-rc.2` **没有声明任何
> `dependencies`**（只有 peer `@deepseek-ai/cordis`），但它的入口 `lib/index.js`
> **静态 import** 了 `clsx` / `shiki` / `simple-icons` / `mdast-util-*`。
> ⇒ 这个包**只能在 DSH 应用内部被加载**（那些依赖恰好在应用里被 hoist 到位），
> 任何独立进程直接 `import` 它都会 `ERR_MODULE_NOT_FOUND: clsx` —— vitest 在**收集阶段**
> 就红（736ms、0 用例），`scripts/verify.mjs` 的替身模块表同理。
> 这正是参照项目要维护证明替身（216 行）与手抄类型面（426 行）的**根因**，不是它们的洁癖。
> 我们的处境好一些：只用一个图标，所以替身 **59 行**、类型面靠 `skipLibCheck` + 真身的
> `.d.ts` 就够。但**"jsdom 走替身、生产走宿主模块表"这条分工是环境逼出来的，要写清楚**，
> 免得后人以为可以删掉替身。

**仍然成立的一半**：除了上面那两个 UI 包与 `schemastery`，其余宿主服务面**不** value-import，
而是把用到的每个面**结构性地重述**在 `src/client/types.ts` 里，并在使用点再证一次形状
（`src/client/services.ts`）。形状不符 = 当作没有这个能力，降级运行。
**所以门禁管的是"能不能装上"，形状再证管的是"装上了能不能用" —— 两件事，别互相替代。**

**`engines.dsh` 仍然没有用**：它在 manifest 类型里存在
(`packages/util/package-manifest/src/types.ts` 的 `DshEnginesManifest.dsh`),
但当前 dsh 树里**没有任何读者** —— 类型注释自己说 "DSH compatibility is declarative
until a reader enforces it"。所以本插件不声明它:声明一个没人读的字段只会让人
以为存在一扇门。

**要改这个范围时**：改 `package.json` 里那两条 `>=` 即可（**保持无上界**，
理由见上）。⚠️ 别再退回"用 caret 更严谨"的直觉 —— 实测 caret 在下一列就全 false，
而 false 的后果不是报错，是**整份插件静默消失**。

## 2 · 客户端模块依赖声明

`package.json` 的 `dsh.client.inject` 列出 `@deepseek-ai/dsh-client-locale` 与
`@deepseek-ai/dsh-client-ui-settings`。

该字段的语义是**包级到达顺序**,而且**只是信息性的**(上游类型注释逐字写着
"Informational package-name dependencies, **not Cordis service injection**",
`packages/util/package-manifest/src/types.ts:84`)。它只影响 factory 预取、prune 保留与
HMR 摘要;匹配方式是 `graphRows.get(包名)` **精确查表**,匹配不到**静默跳过**。
**服务注入只看源码的 `export const inject`** —— 两者别混。

⚠️ **所以列在里面的门槛是"值得预取",不是"用到了"**:两个包都是 DSH 客户端基线的一部分
(本来就会被加载),因此按 2026-10 的决定**不**为了"用到"而往这里加东西 ——
`@deepseek-ai/dsh-client-ui-sidebar-right`(提供我们用到的 `sidebarRightTabs`)
甚至那两个 UI 包都**不列**,加进去是噪音(`U-11` 的结论,见 §1)。

**但没有 locale / configForms 这两个服务时本插件也完整可用**:两者都走延迟 `ctx.inject`,
缺席时界面退化为英文 + 默认偏好(证据:`src/client/index.ts` 的三处 `ctx.inject`;测试
`tests/client/apply.spec.tsx` 的「没有语言插件时的界面」一节)。

## 2.1 · 日志与遥测的宿主面

| 宿主面 | 本插件怎么用 | 缺席时 |
|---|---|---|
| `ctx.logger` | cordis **内建**服务;`src/shared/log.ts` 只做结构探测,拿到就 `ctx.logger(name)`,拿不到退回 `console` | 功能不受影响,`/health.observability.capture = 'unavailable'` |
| exporter | `ctx.logger.exporter({ levels, export })`;注册随调用方的 fiber 清理 | 不落文件,内存环仍记录由 `telemetry.event` 产生的事件 |
| `ctx.otel` | **可选**服务;`telemetry='otlp'` 时按结构探测 `createEventReporter`,把结构化事件交给它 | 自动降级为 `local`,只落本机 |

**为什么 `@deepseek-ai/dsh-otel` 不进 `peerDependencies`**:兼容预检审查的是
`@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 两族(见 §1),`dsh-otel` 命中这一族。把它声明成
peer 会让**旧宿主整份 bundle 静默跳过**——代价远大于一条可选上报路径。所以这里只做
运行期探测,并把缺口写进日志。

**证据(0.2.2-rc.3)**:`references/deepseek-harness/vendor/cordis/src/logger.ts:191-263`
是内建 logger;`:235-241` 的 `exporter()` 用 `ctx.effect` 挂生命周期。
`references/deepseek-harness/packages/bundle/base/cordis.patch.yml:203-204` 里
`- id: otel` / `name: '@deepseek-ai/dsh-otel'`,说明 base bundle 挂了这个服务;旧宿主
可能没有,所以只能探测,不能假设。

**默认值**:`telemetry = 'local'`(只落本机)、`otlpEndpoint = ''`、`logLevel = 'info'`。
三个字段都是非 volatile 的 `Config` 字段,不出现在 Plugins 表单里。

## 2.2 · 插件更新(2026-11 新增)

首页头像右边的更新按钮与设置→关于共用一份状态:host 检查、浏览器半安装。

| 宿主面 | 本插件怎么用 | 缺席时 |
|---|---|---|
| `ctx.pluginManager.listBundles()` / `.listVersions(name)` | host 侧结构性重述(不 import 宿主包),`/dsh-invest/update-check` 用它回答「提供首页的 bundle 有没有新版、当前 DSH 接不接受」 | `check.state='unavailable', reason='host'`;按钮不画,关于页说「当前 DSH 不支持在线更新插件」 |
| `ctx.remote.pluginManager.updateBundle(name, version, { requestId })` | 浏览器半的安装动作;应答按 `{ok, value|error}` 包络与 `result.application` 再证形状 | 安装口 `canInstall()` 为 false;按钮不会出现(检查本身也走 host) |
| `plugin-manager/update-state` 事件 | 只认自己 `requestId` 的 `checking/removing/installing/restoring` | 少进度文字,安装照跑 |
| `ctx.remoteAccess.whenAccess('pluginManager/updateBundle', …)` | 只读 peer(liveshare 访客)拿不到安装权限时按钮不画 | 服务缺席时按有权限处理,真正的拒绝会以可读失败出现 |

**版本门槛**:`updateBundle` / `listVersions` 是 **DSH 0.2.2-alpha.2** 才加进插件管理器的
(0.2.0-rc.2 与 0.2.1 全系只有 `listBundles`;按仓库 tag 逐版本核对过:
`git show dsh-v0.2.1-rc.5:packages/boot/plugin-manager/src/index.ts` 里没有 `updateBundle`)。
所以**不写进 `peerDependencies`**(§1 的门禁会让旧宿主整份 bundle 静默跳过),只在运行期探测。

**证据(0.2.2-rc.3)**:`references/deepseek-harness/packages/boot/plugin-manager/src/index.ts:746`
是 `updateBundle`;`.../src/types.ts:107-112` 说明 `BundleInfo.update` 的两种取值(`registry` /
`git`,缺席即不可更新);`:171-176` 是 `ChangeResult.application` 的取值集合。更新要先读
`update: 'registry'`,而开发态的 `link:` / `file:` / git 分支安装没有这个字段 —— 本插件把它
折成 `unavailable/install`,按钮永久隐藏,不假装能更新。

## 3 · 语言

- 内置语言集合 `['zh', 'en']`(`src/shared/locale.ts` 的 `SUPPORTED_LOCALES`),
  字典键与之**逐字**对应 —— harness 的 `locale.register` 按 BCP 47 风格 id 索引。
- **回退链有两条,且必须给出同一结果**:
  - 装了语言插件:`ctx.locale` 的链(active → en → common → key);
  - 没装:`src/client/i18n.ts` 的 `fallbackTranslate`(默认语言 → key)。
  两条都在 `tests/client/i18n.spec.ts` 里对**整份字典**逐条比对。
- **`localizeText` 的数据侧不查字典**:阶段表自带两种语言,回退只发生在对象内部
  (缺语言时用英文)。这是它与界面装饰词的分工。

### 路由的 locale 协议(一个决定)

`GET /dsh-invest/stages` 返回的文案是**双语**的(`{zh, en}` 两个字段都在),
响应因此与语言无关:

- 消费者不需要协商语言,也不需要发 `Accept-Language`;
- 同一份响应能被不同语言的浏览器/进程共享缓存;
- 加一种语言是**纯增量**改动,不会改已有字段的类型(把 `title: '发现'` 改成按语言
  变化的值则会改)。

响应里的 `locales` 与 `defaultLocale` 声明了可用集合与兜底。**不提供 `?locale=`
解析视图**:那会引入第二种响应形状,而消费者自己做这一步只需要一次字段选择。

## 4 · 客户端席位契约

用到三个席位与一个注册表,都可选、都再证形状:

| 面 | 用途 | 缺席后果 |
|---|---|---|
| `ctx.slots`(静态 inject) | 外壳核心;正文/标题席位 | 插件直接返回(不可能缺席,但要防) |
| `ctx.sidebarRightTabs`(延迟) | `tabs.register` 声明 tab 类型 | 没有 tab |
| `ctx.locale`(延迟) | 注册字典、绑定翻译 | 界面走英文 |
| `ctx.configForms`(延迟) | 绑定偏好命名空间、注册设置卡片 | 偏好停在默认值,不出现设置卡片 |

**二次挂载**:`entrySeated` 读 `slots.entries(name)` 的**原始账本**,`options.id`
或 `options.key` 命中即判为已挂载(证据:`packages/client/ui-slots/src/index.ts` 里
`StoredEntry.options` 的形状)。失败开放。

## 5 · 配置

- schema 是 schemastery `Config`,被 cordis 的 Standard Schema 面校验,同时驱动
  Plugins 页的表单 —— 同一份对象,所以「界面能改什么」与「宿主接受什么」不可能漂移。
- 全部字段 `.volatile()`(在线改不重挂 entry)+ `.loose()`(过期值降级为默认)。
- `.volatile()` 特征探测(`src/config.ts` 的 `volatileField`):一个还没有该修饰符的
  schemastery 上,字段仍能被 `config:` 校验,只是不出现在表单里。
- **volatile 字段解析出来是 cosmokit `Volatile` 引用**,读当前值必须 `get()`。
  这是本仓库踩过的坑,`tests/host/config.spec.ts` 有一支专门的用例钉住它。
- 命名空间 = loader 行的 entry id = `dsh-invest` = 字典命名空间 = 席位 key
  (`src/client/constants.ts` 的 `NAMESPACE`)。`ctx.configForms.get()` 按 **entry id**
  取绑定,所以这个字符串改成别的值会拿到一个空表单。

## 6 · host 路由

- 前缀 `/dsh-invest`,`kind: 'prefix'`,只读。
- **访问门**:只允许 loopback(`127.0.0.1`、`::1`、`::ffff:127.0.0.1`、`::ffff:7f00:1`);
  读不到 `remoteAddress` 时**拒绝**,不做「读不到就放行」的降级。
- 方法门:非 `GET`/`HEAD` 一律 405。未知路由 404 并列出可用路由。
- `webServer` 走**可选注入**:拿不到只是没有 HTTP 接缝,右侧栏界面照常渲染。
- 出站值目前**没有 schema 校验**(它是静态常量表)。接上真实用户数据(持仓/成交)
  之前必须补上,并同时决定缓存语义(当前是 `no-store`)。

## 7 · 已接受的限制(刻意的,不是待办)

1. **没有「跳到设置」的入口**(对照物:`dsh-context` 的 `settingsJump.ts`)。它靠驱动
   宿主 DOM(按本地化文案找入口、轮询卡片开关)实现,而本仓库无法在 CI 里验证那条
   DOM 路径。发一个无法验证的脆弱驱动,比不发更糟。用户可以从 Plugins 页自己找到卡片。
2. **没有更新提示 / 升级门**(`latestVersion` + pill + modal)。预览版的版本噪音大于收益;
   设置卡片出现之后才有自然落点。
3. **没有兼容矩阵测试**(对照物:`tests/baselines.ts` + `tests/compat/`)。它需要拉真实
   dsh tag 并装依赖,成本由「支持多个宿主代际」这个需求证明;而本插件当前**没有**
   宿主依赖(见 §1),所以矩阵能覆盖的东西极少。加门禁时(§1 末尾)必须一起加。
4. **类型产物只覆盖公开入口**(`lib/index.d.ts`、`lib/client/service.d.ts`、
   `lib/identity.d.ts`、`lib/testing.d.ts` 与首页的 `lib/index.d.ts` /
   `lib/client/service.d.ts`)。`files` 收 `lib/**/*.d.ts`,所以消费者不必把源码目录
   当类型 ABI。**内部的 `lib/host/**` 声明只作为这些入口的依赖被带出去**,不是承诺:
   它们可能随小版本改形状,直接 import 内部路径不受兼容保护。
5. **没有投影单元 / 会话状态通道**。投资数据不是会话日志,`ctx.sessionProjections`
   不适用;数据通道是自建 HTTP 路由(§6)。
6. **没有 lint / 格式化闸门**。`ci.yml` 明确不跑源码卫生那一族(理由写在那个文件的注释里)。
   `dev:watch` + `test` + `verify` 是当前的护栏。
7. **`lib/*.map` 不进 npm 包**,但会生成(客户端 devtools 需要它;`files` 是显式白名单)。
8. **数据面还没接,所以「数据态」只有一条活路径**:偏好。宿主 `configForms` 的
   `loading` / `ready` / `unavailable` 三态已经按约定处理(展示面 fail open 到默认值、
   编辑面未读到就不画值行,约定与参考实现见 AGENTS.md 的「数据态约定」)。
   **行情/持仓的 loading / 空 / 陈旧三态还没有任何实现** —— 它们是写下来的契约,
   不是已验证的代码;接数据时按同一套办,并补上对应的可断言文本。
9. **存储 domain 的契约也是结构化重述的**(`src/host/storage/shape.ts`):我们不
   `import { defineDomain }`,而是重述 `DomainSpec` / `DomainTableSpec` 的形状并自己校验。
   两个理由:① 静态 import 失败会让**整个 host 插件加载不了**(dsh-git 的实测结论);
   ② 声明 `@deepseek-ai/dsh-storage-domain` 会让 harness 的兼容预检开始审查本插件,
   而那条门一旦跨过去就回不来(见 §1)。
   - **风险与它的边界**:宿主对记录 schema 的唯一交互是
     `tableSpec.valueSchema.parse(raw)`(`storage-domain/src/index.ts` 的 `parseRecord`),
     所以需要的运行期面只有 `parse` 一个方法。这条是**当前 checkout 的实测事实**,
     不是承诺 —— 若宿主改成 `safeParse` 或做 `instanceof` 判定,本层会失效。
   - **缓解**:`selfCheckDomain` 在模块加载期做往返自检(probe 全字段过一遍校验器并深比较),
     它抓的是"类型加了字段、校验器忘了加"这类**静默丢数据**,而不是宿主接口漂移。
     接口漂移的探测点只有一个:`open()` 之后的第一次读写。这是**已知且接受**的缺口。

## 8 · 手动核对记录

改这几处时必须重新核对,**不要**只信本文:

- 席位名 / 形状:`packages/client/ui-slots/src/index.ts`、`packages/client/ui-renderer/src/client/registry.ts`
- 右侧栏 tab 契约:`packages/client/ui-sidebar-right`
- 语言 `register`/`bind`/`getSnapshot`/`subscribe`:`packages/client/locale/src/client/index.ts`
- `configForms.get` / `whileServed`:`packages/client/ui-settings/src/client/config-form.ts`
- `Volatile` 与 `plainConfig`:`packages/util/cosmokit`、`packages/settings/settings/src/schema.ts`
- 插件兼容预检:`packages/boot/app-boot/src/plugin-compatibility.ts`
- 插件展示元数据(`icon` / `locale/*.json`):`packages/boot/app-boot/src/package-meta.ts`

## 9 · 0.4.0 的公开契约（dataset / 类型产物 / 首页）

本节记录 **0.4.0 相对 0.3.0** 的公开面变化。全部是**增量**:旧的 provider、子插件与
`ctx.invest` 形状都不动。

### 9.1 版本与依赖边

| 包 | 0.3.0 线 | 0.4.0 线 | 理由 |
|---|---|---|---|
| `dsh-invest` | `0.3.0` | `0.4.0` | 新公开面(dataset 契约、`ctx.invest.data`、`homeDir`、`features`) |
| `dsh-invest-home` | `0.1.0` | `0.2.0` | 发现页(卡片/布局/详情栈/搜索) |
| `dsh-invest-provider-eastmoney` | `0.2.0` | `0.3.0` | 首页七张卡 + 详情 + dataset/lake |
| `dsh-invest-provider-viben` | `0.1.0` | `0.1.0` | 0.1.0 从未发布:今天炒什么卡与旧 `discover` tab 删除都进这一版,不需要再升一个版本 |

子插件对核心/首页一律写 `workspace:^`(发布时替换成 `^<minor>`)。消费者升级到
核心 `0.4.x` 时,首页需要 `>=0.2.0`;东财的 peer 也随之上移。**`0.3.x` 的
子插件仍能装**,但它们拿不到新面(按 `features` / 形状再证降级)。Viben 是
`0.1.x`(从未发布):今天炒什么卡与旧 `discover` tab 删除都落在这一版里,所以不用
为了本版临时升一个版本。

### 9.2 新增的公开面

- **核心根导出**(`dsh-invest`):`DatasetProvider`、`DatasetEvent`、`DatasetInfo`、
  `DatasetReadContext`、`DatasetSubscribeContext`、`DatasetSubscription`(纯类型;
  `LocalizedText` 此前已从根导出,`shared/cards` 的 `HomeCardRegistration` 依赖它)。
- **`ctx.invest` 运行时面**:`provideDataset(provider)` /
  `provideDatasets(providers)` / `datasets()` / `homeDir: string`;`features` 尾部追加
  `datasets`(只增不减,不重排)。`datasetOf(id)` 刻意**不**进 seam —— 按 id 取
  provider 是宿主读路径的口子,不是注册面。
- **浏览器面**:`InvestDataApi`(`subscribe` / `refresh` / `peek` / `status`,
  **没有 `read`**),经 `InvestWorkbenchServiceLike.data` 暴露。
  没有 `read` 是**决定**:一旦有一次性读取,卡片会在「等推送」与「自己拉一次」之间
  分叉,前端轮询会以第二种形态长回来;宿主读路径只服务 WS Hub。核心以
  `tests/host/invest/datasets/*` 钉住这条。
- **HTTP**:`GET /dsh-invest/datasets`(目录投影)与 `GET /dsh-invest/datasets/:id`
  (读一份)。`/health` 带 dataset 计数。仍是 §6 的 loopback + 方法门。
- **首页包**:`exports["."]` 现在有 `types`;`exports["./client/service"].types` 指向
  **真实存在**的 `lib/client/service.d.ts`(0.2.0 之前指向一个不会产出的路径);`files`
  收 `lib/**/*.d.ts`。`scripts/build-types.mjs` 从 `src/index.ts` 与
  `src/client/service.ts` emit,依赖的 `shared/cards` / `host/registry` 随 import 一起
  带出。首页的声明**对着核心的已发布声明**编译(`tsconfig.dts.json` 的 `paths` 指
  `../dsh-invest/lib/index.d.ts`),不拿核心源码当类型 ABI。
- **首页席位**:`dsh-invest-home.tabs` / `.discover` / `.cards` / `.card-details`
  四个 list/single 席位名进入公开契约;`ctx.investHome.features` =
  `cards` / `cardDetails` / `surfaces` / `search` / `layout`。
- **首页 host 路由**:`/dsh-invest-home/*`(`PUT /layout`、`POST /reset`、
  `GET /layout`、`GET /health`)。访问门是**首页自己复制**的核心判据(loopback +
  方法门),它不 value-import 核心;两边改判据时必须一起改。

### 9.3 已知延期（不在 0.4.0 里）

本批把原先记在这里的两项落了地:首页「暗盘资金」的客户端组件已随东财 0.3.0 交付,
Viben 的旧 `discover` tab 已删除。首页目录的 10 个位置现在全是真卡(0 占位),
Viben 只注册关注 / 推荐 / 热榜三个 tab。

- 东财 dataset 的**市场级上/下/炸板统计**与**板块 `sort` 参数**:首批载荷只有
  `count + rows`(涨停)与行业板块的 `inflow`,留待数据扩展。
- **Viben 的 search provider**:协议已开,首页默认用核心目录索引兜底;社区来源需要时
  另开任务。

### 9.4 类型 ABI 的验证方式

`0.4.0` 的判据不是「`pnpm build` 绿」,而是**用已构建的包做一次消费方 typecheck**:
把东财的 `tsconfig` 里的 `paths` 去掉,让 `dsh-invest-home/client/service` 走
`package.json` 的 `exports.types` 解析到 `lib/client/service.d.ts`、`dsh-invest` 解析到
`lib/index.d.ts`,再 typecheck 东财的 `src/**`。这条在 Task 22 里跑过(退出码 0,
`--traceResolution` 确认命中 `lib/**` 而不是源码)。**重建首页时先重建核心**,否则
首页声明会对着一份旧的 `lib/index.d.ts` 编译。
