# 兼容性与已接受的限制

本插件与宿主、与各个可选服务之间的**边界**,以及每条边界的证据。只记别的文件
没有承载的**决定**与**限制**;代码能自证的不重复。

最后核对:**2026-10-14**,目标宿主 `@deepseek-ai/dsh` `0.2.0-rc.2`、`@deepseek-ai/schemastery` `3.18.4`。

---

## 1 · 宿主兼容声明:本插件**没有**准入门禁

这是本文件最要紧的一条,因为它是**刻意**的,而看起来像遗漏。

harness 的插件兼容预检只审查 `@deepseek-ai/dsh` 与 `@deepseek-ai/dsh-*` 这两族
`peerDependencies`(证据:`packages/boot/app-boot/src/plugin-compatibility.ts`,semver +
`includePrerelease`)。本插件的 `peerDependencies` 是:

| 依赖 | 是否被预检审查 | 为什么 |
|---|---|---|
| `@deepseek-ai/schemastery` | **否**(不匹配 `dsh-*` 两族) | 提供 `Config` schema。同一实例要求 → 必须是 peer,而不是 dependency |
| `react` / `react-dom` | 否 | 浏览器半的平台种子模块,由宿主 loader 提供 |

于是**本插件在任何 dsh 版本上都会被放行**。这是与代码结构一致的选择:本插件不
value-import 任何 `@deepseek-ai/dsh-*` 包,而是把用到的每个服务面**结构性地重述**
在 `src/client/types.ts` 里,并在使用点再证一次形状(`src/client/services.ts`)。
形状不符 = 当作没有这个能力,降级运行。

**代价(知情的)**:没有「低于某版本就不装」的表达能力。一个把
`sidebar.right.pane.tab` 席位改名/改形状的 dsh 版本不会拒绝本插件,只会让 tab
不出现。缓解手段是形状再证 + `console.warn`,不是版本门。

**`engines.dsh` 没有用**:它在 manifest 类型里存在
(`packages/util/package-manifest/src/types.ts` 的 `DshEnginesManifest.dsh`),
但当前 dsh 树里**没有任何读者** —— 类型注释自己说 "DSH compatibility is declarative
until a reader enforces it"。所以本插件不声明它:声明一个没人读的字段只会让人
以为存在一扇门。

**要改成有门禁时**:加上任意 `@deepseek-ai/dsh-*` 的 `peerDependencies` 范围即可
(例如 `@deepseek-ai/dsh-client-ui-slots: ">=0.1.7-rc.2"`)。那时本节的结论作废,
并且必须补一个低于基线时的降级路径(空面板 + 升级提示),否则用户在旧宿主上
看到的是**未解释的空白**。

## 2 · 客户端模块依赖声明

`package.json` 的 `dsh.client.inject` 列出 `@deepseek-ai/dsh-client-locale` 与
`@deepseek-ai/dsh-client-ui-settings`。

该字段的语义是**包级到达顺序**(客户端模块图里「这些包的 factory 必须先到」),
**不是** cordis 服务注入 —— 两者别混。它同时是「本插件会用到这两个包」的声明,
供部署诊断用。两个包都是 DSH 客户端基线的一部分。

**但没有它们本插件也完整可用**:两个服务都走延迟 `ctx.inject`,缺席时界面退化为
英文 + 默认偏好(证据:`src/client/index.ts` 的三处 `ctx.inject`;测试
`tests/client/apply.spec.tsx` 的「没有语言插件时的界面」一节)。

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
4. **没有类型产物**(`lib/index.d.ts`)。本包没有外部消费者;`tsconfig` 是 `noEmit`。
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

## 8 · 已接受的覆盖缺口

`vitest.config.ts` 的覆盖率阈值是**棘轮**(语句/行 100%,分支/函数 95%)。以下是分支
覆盖上**测不到**的两处,以及原因:

| 位置 | 缺口 | 为什么测不到 |
|---|---|---|
| `src/index.ts` | `typeof __BUILD_STAMP__ === 'string'` 的真分支 | 该标识符由 esbuild 的 `define` 注入。vitest 直接跑 `src/**`,标识符不存在,所以只有回退分支可达;反过来在 vitest 里注入 define 就只会覆盖到另一支 |
| `src/client/index.ts` | 同上 | 同上 |

两支都只是「有没有注入构建时间戳」,不影响任何行为分支。要真正覆盖需要跑一次
构建产物(那是 `scripts/verify.mjs` 的职责,而它在产物里看到的正是注入后的字符串)。

## 9 · 手动核对记录

改这几处时必须重新核对,**不要**只信本文:

- 席位名 / 形状:`packages/client/ui-slots/src/index.ts`、`packages/client/ui-renderer/src/client/registry.ts`
- 右侧栏 tab 契约:`packages/client/ui-sidebar-right`
- 语言 `register`/`bind`/`getSnapshot`/`subscribe`:`packages/client/locale/src/client/index.ts`
- `configForms.get` / `whileServed`:`packages/client/ui-settings/src/client/config-form.ts`
- `Volatile` 与 `plainConfig`:`packages/util/cosmokit`、`packages/settings/settings/src/schema.ts`
- 插件兼容预检:`packages/boot/app-boot/src/plugin-compatibility.ts`
- 插件展示元数据(`icon` / `locale/*.json`):`packages/boot/app-boot/src/package-meta.ts`
