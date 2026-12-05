# 兼容性与已接受的限制

本插件与宿主、与各个可选服务之间的**边界**,以及每条边界的证据。只记别的文件
没有承载的**决定**与**限制**;代码能自证的不重复。

最后核对:**2026-12-06**,目标宿主 `@deepseek-ai/dsh` `0.2.2-rc.3`、`@deepseek-ai/schemastery` `3.18.4`。
本仓库版本:核心 `0.5.0` / 首页 `0.3.0` / 东财 `0.4.0` / Viben `0.2.0`。

> **路径约定**:核心包住在 [`packages/dsh-invest/`](./packages/dsh-invest),
> 所以本文里的 `src/...`、`scripts/...`、`lib/...`、`package.json` 一律相对**该目录**;
> workspace 清单、锁文件与本文这类仓库级文档在**仓库根**。
> 证据里的 `references/deepseek-harness/...` 指该 checkout。

---

<a id="u-11"></a>
## 1 · 宿主兼容门禁

**预检怎么判**(0.2.2-rc.3):`engines.dsh` 在场时**单独**决定,`peerDependencies`
被整个忽略;不在场时才逐个检查 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 两族
peer,按 `includePrerelease: true` 比版本。`dependencies`、`peerDependenciesMeta`
与 import 一概不读(证据:`references/deepseek-harness/packages/boot/app-boot/src/plugin-compatibility.ts:51-97`)。

本插件**不声明** `engines.dsh`,所以门就是三条 `dsh-*` peer:

| 依赖 | 范围 | 用途 |
|---|---|---|
| `@deepseek-ai/dsh-client-ui-primitives` | `>=0.2.2-rc.1` | 关闭图标、`Menu` / `Modal` / `useModalLayer` / `Button` / `Switch` 的真实 value import;自选的 `contextual` / `anchorPoint` 抬高了共享地板 |
| `@deepseek-ai/dsh-client-ui-dockkit` | `>=0.2.2-rc.1` | 窗口停靠 |
| `@deepseek-ai/dsh-client-ui-slots` | `>=0.2.2-rc.1` | `ctx.slots`(静态 inject 的外壳核心服务)与席位注册 |

核心声明三条;首页声明 `primitives` + `slots`;AI、资产、自选、infoway 各声明
`primitives`。范围统一写 `>=0.2.2-rc.1` —— 三个地板必须一起抬:`0.2.0-rc.2` 的
dockkit/slots 把 cordis 钉在 `~4.0.4`,与 primitives `0.2.2-rc.5` 的 `~4.1.0`
冲突,而 npm 对 peer 只解析一个版本,两段范围并存在空目录里直接 `ERESOLVE`。
核心自己的 dev 仍钉 `0.2.0-rc.2`:核心用到的面更早就有了,地板由上游套件的
cordis 锁决定,不是核心代码的 API 上限。

`@deepseek-ai/schemastery`(`^3.18.2`)与 `react` / `react-dom` 不在预检范围:
前者不匹配 `dsh-*` 两族,后两者是宿主 loader 提供的平台种子模块。`optional`
只影响包管理器装不装,**不影响预检** —— 核心把 dockkit / primitives 标了 optional、
slots 没标,缺任何一条都同样被门挡下。

**门禁的后果**:本插件以 **bundle** 装载(`dsh.bundle.patch` + profile 的 `bundles`),
peer 不满足时宿主把整层放进 `skippedBundles` —— patch 不加载、tab / 路由 / 设置卡片
全没有。加载函数自己不打印,但 CLI 与 desktop launcher 会**每次启动打印一行**
(`reportSkippedBundles`;证据 `references/deepseek-harness/apps/cli/src/profile-boot.ts:197`
与 `packages/boot/app-boot/src/profile.ts:114-119`)。失效因此是可发现的,但那时
**没有任何我们的代码在跑**:探测原语、给升级提示这类降级在结构上做不到。

**维护规则**:① 下界取「确实有这些原语的最小版本」,套件里取最高的那个下界;
② 保持**无上界**,不要用 caret —— `^0.2.2-rc.1` 的上界把 `0.3.0-rc.1` 挡在外面,
而 `>=0.2.2-rc.1` 在 `includePrerelease` 下放行(实测:`0.3.0-rc.1` / `0.4.0-alpha.1`
均为 true);③ 改范围只改 `package.json` 里那几条,改完重跑一次装包预检。

**`engines.dsh` 有读者,本插件仍不用它**:它在 `plugin-compatibility.ts` 里优先于
peer,声明后三条 peer 会被忽略。继续走 peer 的理由是它同时表达「这些包要在运行时
被解析」;`schemastery` 也是同一逻辑下的 peer(要同一实例),而不是 dependency。

**门禁管「能不能装上」;装上了能不能用由形状再证回答**(`src/client/services.ts`
在使用点再证一次结构,不符就当没有这个能力)—— 两件事,别互相替代。

## 2 · 客户端模块依赖声明

`package.json` 的 `dsh.client.inject` 只列 `@deepseek-ai/dsh-client-locale` 与
`@deepseek-ai/dsh-client-ui-settings`。该字段是**包级到达顺序**,而且**只是信息性的**
(上游类型注释逐字写着 *"Informational package-name dependencies, **not Cordis service
injection"*,`references/deepseek-harness/packages/util/package-manifest/src/types.ts:90`);
匹配方式是 `graphRows.get(包名)` **精确查表**,匹配不到**静默跳过**。
**服务注入只看源码的 `export const inject`** —— 两者别混。

不往清单里加「用到了」的包:`@deepseek-ai/dsh-client-ui-sidebar-right`(提供
`sidebarRightTabs`)与两个 UI 包都是 DSH 客户端基线,本来就会被加载;列进去只影响
factory 预取、prune 保留与 HMR 摘要,不改变到达顺序。

**其余服务缺席时插件仍可用**:`sidebarRightTabs` / `locale` / `configForms` /
`uiWorkspace` / `connection` / `pluginNavigation` / `sessions` / `remote.pluginManager`
等都走延迟 `ctx.inject`(`src/client/index.ts`),拿不到就只少那一个能力 ——
没有 tab、界面走英文、偏好停在默认值、不注册设置卡片。测试钉在
`tests/client/apply.spec.tsx` 的「没有语言插件时的界面」。

**为什么测试与产物校验用替身**:发布到 registry 的
`@deepseek-ai/dsh-client-ui-primitives`(0.2.2-rc.5 实测)**没有 `dependencies`**,
入口却静态 import `clsx` 与 CSS module —— 只有 DSH 应用内部的 hoist 能让它加载,
独立进程直接 import 会 `ERR_MODULE_NOT_FOUND`。所以 vitest 与 `scripts/verify.mjs`
走替身模块表,生产走宿主模块表;替身不是偷懒。

## 2.1 · 日志与遥测的宿主面

| 宿主面 | 本插件怎么用 | 缺席时 |
|---|---|---|
| `ctx.logger` | cordis **内建**服务;`src/shared/log.ts` 只做结构探测,拿到就 `ctx.logger(name)`,拿不到退回 `console` | 功能不受影响,`/health.observability.capture = 'unavailable'` |
| exporter | `ctx.logger.exporter({ levels, export })`;注册随调用方的 fiber 清理 | 不落文件,内存环仍记录由 `telemetry.event` 产生的事件 |
| `ctx.otel` | **可选**服务;`telemetry = 'otlp'` 时按结构探测 `createEventReporter`,把结构化事件交给它 | 自动降级为 `local`,只落本机 |

**为什么 `@deepseek-ai/dsh-otel` 不进 `peerDependencies`**:它命中 `dsh-*` 族,
声明它会让旧宿主整份 bundle 静默跳过(§1),代价远大于一条可选上报路径。所以
只做运行期探测,缺口写进日志。

**默认值**:`telemetry = 'local'`(只落本机)、`otlpEndpoint = ''`、`logLevel = 'info'`。
三个字段**非 volatile**,只从 `cordis.yml` 配置、不出现在 Plugins 表单里。用户侧的
退出开关是 `experienceImprovement`(默认开):关掉后事件流与外发(含 provider 云 trace)
都停,本机日志照写。

**落盘**:host 日志 `$DSH_HOME/invest/logs/host-<pid>.jsonl`、事件
`telemetry-<pid>.jsonl`(各 8 MiB + 一份 `.1`);浏览器 `warn/error` 经
`POST /dsh-invest/client-log` 落 `<workspace>/.dsh/invest/client.log`(5 MiB + `.1`)。
`VITEST` 下不落盘。读取口是 `GET /dsh-invest/telemetry?limit=N`(默认 200、上限 500)。
细节与脱敏边界见 [`20-observability.md`](docs/architecture/20-observability.md)。

**证据(0.2.2-rc.3)**:`references/deepseek-harness/vendor/cordis/src/logger.ts:194-243`
是内建 logger 与 `exporter()`(`:236` 用 `ctx.effect` 挂生命周期);
`references/deepseek-harness/packages/bundle/base/cordis.patch.yml:202-203` 的
`- id: otel` 说明 base bundle 挂了该服务 —— 旧宿主可能没有,所以只能探测。

## 2.2 · 插件更新

首页头像右边的更新按钮与「设置 → 关于」共用一份状态:host 检查、浏览器半安装。

| 宿主面 | 本插件怎么用 | 缺席时 |
|---|---|---|
| `ctx.pluginManager.listBundles()` / `.listVersions(name)` | host 侧按形状读(不 import 宿主包),`/dsh-invest/update-check` 回答「提供首页的 bundle 有没有新版、当前 DSH 接不接受」 | `check.state = 'unavailable', reason = 'host'`;按钮不画,关于页说「当前 DSH 不支持在线更新插件」 |
| `ctx.remote.pluginManager.updateBundle(name, version, { requestId })` | 浏览器半的安装动作;应答按 `{ ok, value \| error }` 包络与 `result.application` 再证形状 | 安装口 `canInstall()` 为 false;按钮不会出现(检查本身也走 host) |
| `plugin-manager/update-state` 事件 | 只认自己 `requestId` 的 `checking` / `removing` / `installing` / `restoring` | 少进度文字,安装照跑 |
| `ctx.remoteAccess.whenAccess('pluginManager/updateBundle', …)` | 只读 peer(liveshare 访客)拿不到安装权限时按钮不画 | 服务缺席时按有权限处理,真正的拒绝以可读失败出现 |

**版本门槛**:`updateBundle` / `listVersions` 是 **DSH 0.2.2-alpha.2** 才进插件管理器的
(`dsh-v0.2.1-rc.5` 里没有,`dsh-v0.2.2-alpha.2` 起才有)。所以**不写进
`peerDependencies`**(那会让旧宿主整份 bundle 跳过),只在运行期探测。

**通道与缓存**:通道名就是 npm dist-tag(`latest` / `next`),偏好 `updateChannel` 每次
检查现读。host 侧 24h 内最多真查一次,缓存键含 `bundle@installed#channel`(换通道
即冷启动),手动检查带 `?force=1` 绕过;失败也缓存(临时结论)。浏览器半的 pending
先落 localStorage、结果落 sessionStorage 并在 `window` 上广播 —— 更新会重装整个
workbench,发起更新的组件会连同 state 一起消失。

**证据(0.2.2-rc.3)**:`references/deepseek-harness/packages/boot/plugin-manager/src/index.ts:680`
是 `listVersions`、`:738` 是 `updateBundle`;`.../src/types.ts:112` 说明 `BundleInfo.update`
的两种取值(`registry` / `git`,缺席即不可更新),`:174` 是 `ChangeResult.application`
的取值集合。更新要先读 `update: 'registry'`,而开发态的 `link:` / `file:` / git 分支
安装没有这个字段 —— 本插件把它折成 `unavailable/install`,按钮永久隐藏,不假装能更新。

## 3 · 语言

- 内置语言集合 `['zh', 'en']`(`src/shared/locale.ts` 的 `SUPPORTED_LOCALES`,
  默认 `en`),字典键与之**逐字**对应 —— harness 的 `locale.register` 按 BCP 47 风格 id 索引。
- **回退链有两条,且必须给出同一结果**:
  - 装了语言插件:`ctx.locale` 的链(active → en → common → key);
  - 没装:`src/client/i18n.ts` 的 `fallbackTranslate`(默认语言 → key)。
  两条都在 `tests/client/i18n.spec.ts` 里对**整份字典**逐条比对。
- **`resolveText` 的数据侧不查字典**:阶段表自带两种语言,回退只发生在对象内部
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

一个静态服务、三个延迟服务与一组席位:延迟的都可选、都再证形状,静态那个
不可能缺席(仍要防)。

| 面 | 用途 | 缺席后果 |
|---|---|---|
| `ctx.slots`(静态 inject) | 外壳核心;正文 / 标题 / 左栏 `main` + `sidebar.panellist` / `shell.overlay` 三席 / `plugins.bundle.config` | 插件直接返回(不可能缺席,但要防) |
| `ctx.sidebarRightTabs`(延迟) | `tabs.register` 声明 tab 类型 | 没有右侧栏 tab |
| `ctx.locale`(延迟) | 注册字典、绑定翻译 | 界面走英文 |
| `ctx.configForms`(延迟) | 绑定偏好命名空间、注册设置卡片 | 偏好停在默认值,不出现设置卡片 |

**二次挂载**:`entrySeated` 读 `slots.entries(name)` 的**原始账本**,`options.id`
或 `options.key` 命中即判为已挂载(证据:
`references/deepseek-harness/packages/client/ui-slots/src/index.ts:894` 的 `StoredEntry`
与 `:959` 的 `entries`)。tab 类型是**另一条账本**,由 `tabTypeSeated` 探
`tabs.entries()` —— 类型坐在宿主注册表里,正文席位塌掉时类型还在原处,只探席位会
重复 `register` 并抛错。两条探测都**失败开放**。

## 5 · 配置

- schema 是 schemastery `Config`,被 cordis 的 Standard Schema 面校验,同时驱动
  Plugins 页的表单 —— 同一份对象,所以「界面能改什么」与「宿主接受什么」不可能漂移。
- **volatile 字段**(可在线上改、出现在表单里):`colorScheme` / `panelSwitch` /
  `pinToSidebar` / `externalLinkOpening` / `updateChannel` / `experienceImprovement` /
  `injectInvestAction`。**非 volatile**(部署方开关,只从 `cordis.yml`):
  `logLevel` / `telemetry` / `otlpEndpoint` / `sceneSelection` / `restoreOnBoot`。
- 全部字段 `.loose()`(过期值降级为默认,而不是让 entry 加载失败)。
- `.volatile()` 特征探测(`src/config.ts` 的 `volatileField`):更老的 schemastery
  没有该修饰符时,字段仍能被 `config:` 校验,只是不出现在表单里。
- **volatile 字段解析出来是 cosmokit `Volatile` 引用**,读当前值必须 `get()`
  (`currentValue`)。这是本仓库踩过的坑,`tests/host/config.spec.ts` 有专门用例。
- 命名空间 = loader 行的 entry id = `dsh-invest` = 字典命名空间 = 席位 key
  (`src/client/constants.ts` 的 `NAMESPACE`)。`ctx.configForms.get()` 按 **entry id**
  取绑定,这个字符串改成别的值会拿到一个空表单。
- 字段名真源是 `PREF_FIELDS`(用户偏好)与 `AGENT_FIELDS`(`injectInvestAction`,
  只进插件详情页表单);`src/config.ts` 的 schema 字段逐个写出来,一致性由
  `tests/host/config.spec.ts` 比对。

## 6 · host 路由

- 前缀 `/dsh-invest`,`kind: 'prefix'`。清单的**真源**是 `scripts/http-routes.mjs`
  (当前 122 条,方法覆盖 `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE`,分组从 base 到 trading),
  生成物是 `src/generated/http-route-index.ts`;handler 里出现清单没有的字面量会让
  **构建失败**。404 响应从同一份清单列出可用路由。
- **访问门**:只允许 loopback(`127.0.0.1`、`::1`、`::ffff:127.0.0.1`、`::ffff:7f00:1`);
  读不到 `remoteAddress` 时**拒绝**(403),不做「读不到就放行」的降级。门排在方法与
  能力面之前,非本机调用方连「这个方法支不支持」都问不出来。
- **CLI 令牌门**:`GET /actions` 与 `POST /actions/:name` 另要
  `x-dsh-invest-token`(与端点记录里的 token 同值);没有配置令牌回 503,头不对回 403。
  动作名不认识或只在客户端执行时回 **200 + `action-unknown`**,不是 404 —— 404 在这套
  契约里只表示「宿主太旧」。
- **方法门**:各路由先做 `405`;`POST /actions/:name` 另要 `application/json`
  (否则 `415`)。读体上限 **1 MB**,超过回 `413 payload-too-large`。
- **写并发**:带 `x-dsh-invest-epoch` 的写请求若落后于该会话的活动页面,回
  `409 superseded`(值不是非负整数回 `400`),由页面重新取状态,而不是让旧页面
  覆盖新状态。epoch 高水位按会话分开。
- **缓存**:JSON 响应默认 `cache-control: no-store`;`/sources` 例外 —— 带 ETag 与
  `private, max-age=60`,按注册 revision 失效。
- **`webServer` 走可选注入**:拿不到只是没有 HTTP 接缝,右侧栏与左栏界面照常渲染。
  实时面在同一个 `webServer` 上用 `registerUpgrade` 注册 `/dsh-invest/mux`(唯一 WS),
  不在本清单里。路由只服务本机页面与 CLI,不是对外 API。

## 7 · 已接受的限制(刻意的,不是待办)

1. **没有「跳到宿主设置」的入口**(对照物:`dsh-context` 的 `settingsJump.ts`)。它靠
   驱动宿主 DOM(按本地化文案找入口、轮询卡片开关)实现,本仓库不发无法稳定验证的
   DOM 驱动。用户可以从 Plugins 页与设置卡片自己找到入口。
2. **没有兼容矩阵测试**(对照物:`dsh-context` 的 baselines + `git grep` needle)。它要
   拉真实 dsh tag、装依赖并逐代跑,成本由「支持多个宿主代际」证明;当前的 peer 门
   只回答「装不装得上」,不回答「装上后行为是否随代际变化」。加门禁时与 §1 一起加。
3. **类型产物只覆盖公开入口**:核心的 `.` / `client` / `client/service` / `identity` /
   `testing`,首页的 `.` / `card-id` / `client/service`(其余子插件按需声明)。`files`
   收 `lib/**/*.d.ts`,消费者不必把源码目录当类型 ABI。**内部的 `lib/host/**` 声明
   只作为这些入口的依赖被带出去**,不是承诺:它们可能随小版本改形状。
4. **没有投影单元 / 会话状态通道**。投资数据不是会话日志,`ctx.sessionProjections`
   不适用;数据通道是自建 HTTP 路由(§6)与 `/dsh-invest/mux` WS。
5. **`lib/*.map` 不进 npm 包,但会生成**:客户端 devtools 与 stack trace 需要它,
   而 map 里内嵌全部源码;`files` 是显式白名单,`verify:plugin` 检查包里没有 `.map`
   与 `src/**`。
6. **没有格式化闸门**。`lint.yml` 跑 oxlint(`type-aware`)与 jscpd,只守「新问题不增加」;
   没有 prettier / biome 之类的排版检查。
7. **存储 domain 的契约仍是结构化重述**(`src/host/storage/shape.ts` / `face.ts`):
   不 `import { defineDomain }`,而是重述 `DomainSpec` / `DomainTableSpec` 的形状并
   自己校验。D-17 已把「用户数据走 storageDomain」这条路线**裁定退役**(改存工作区 /
   全局文件,见 [`15-cache-and-architecture.md#d-17`](docs/architecture/15-cache-and-architecture.md#d-17)),
   但代码**尚未撤除**:`src/index.ts` 仍动态注入 `storageDomain`,`/health.storage`
   仍回报三态;撤除是 D-17 的落地待办,重述层在撤除前保留。
   - **风险与边界**:宿主对记录 schema 的唯一交互是 `tableSpec.valueSchema.parse(raw)`,
     所以需要的运行期面只有 `parse`。这是当前 checkout 的实测事实,不是承诺 ——
     若宿主改成 `safeParse` 或做 `instanceof` 判定,本层会失效。
   - **缓解**:`selfCheckDomain` 在模块加载期做往返自检,抓「类型加了字段、校验器
     忘了加」这类静默丢数据;接口漂移的探测点只有 `open()` 之后的第一次读写。

## 8 · 手动核对记录

改这几处时必须重新核对,**不要**只信本文:

- 席位名 / 形状:`packages/client/ui-slots/src/index.ts`(`StoredEntry` / `entries`)、
  `packages/client/ui-renderer/src/client/registry.ts`
- 右侧栏 tab 契约:`packages/client/ui-sidebar-right`
- 语言 `register` / `bind` / `getSnapshot` / `subscribe`:`packages/client/locale/src/client/index.ts`
- `configForms.get` / `whileServed`:`packages/client/ui-settings/src/client/config-form.ts`
- `Volatile` 与 `plainConfig`:`packages/util/cosmokit`、`packages/settings/settings/src/schema.ts`
- 插件兼容预检:`packages/boot/app-boot/src/plugin-compatibility.ts`
- 插件管理器(`listVersions` / `updateBundle` / `BundleInfo.update` / `ChangeResult.application`):
  `packages/boot/plugin-manager/src/index.ts`、`.../src/types.ts`
- logger 与 exporter:`vendor/cordis/src/logger.ts`
- 插件展示元数据(`icon` / `locale/*.json`):`packages/boot/app-boot/src/package-meta.ts`
