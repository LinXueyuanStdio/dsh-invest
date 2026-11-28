# 发布通道：latest 与 next（npm dist-tag）

Status: implemented（2026-11-28，一次实现完，无分期）

## 0. 问题

插件更新只有一条路：`host/update` 问 `ctx.pluginManager.listVersions()`，再按
「第一个稳定、未弃用、声明 bundle、兼容」挑版本（`pickUpdateTarget`）。由此：

- 没有「正式版 / 候选版」之分：预发布版本一律被跳过，想试候选版只能手动 `pnpm add`；
- 一个人装了候选版之后，检查结果仍按正式版规则挑，看不出自己到底在哪条通道上；
- npm 上的 tag 归属（`latest` / `next` …）已经被插件管理器读出来了
  （`PluginVersion.tags`），但本仓库的 `versionOf` 把它丢掉了；
- 发版脚本的 `--dist-tag` 是一次性的手工参数，没有「正式版只能从 main 的 tag 出」、
  「同一版本不能同时占两个通道」、「晋升」这些约束。

## 1. 目标

1. 两条通道：`latest`（正式版，npm 的默认 tag）与 `next`（候选版），包名不变。
   **通道名就是 dist-tag**，界面上也直接写这两个词，不再另起「正式版 / 预览版」
   之类需要二次翻译的说法。
2. 发版脚本按通道决定前置条件；`latest` 只从 main 的 tag 出；`next` 可以
   直接从任意已提交状态出；同一版本同一时刻只占一个 tag，**晋升**是唯一的例外，
   且晋升在一条命令里完成。
3. `update-check` 认通道：`latest` 只返回正式版本，`next` 返回候选版本；
   正式用户在任何界面上都看不到只存在于候选通道的版本号。
4. 设置 → 关于显示当前通道，可切换；切换落盘成功后立刻清掉 24h 缓存并重查一次。

非目标：

- 不引入降级：插件管理器只列「比已装版本新」的版本，换到目标版本更旧的通道时
  界面只说「没有更新的版本」，不会把用户往回装。
- 不改 DSH 插件管理器的安装语义：安装仍是精确版本，官方 bundle 仍不参与更新检查。
- 不改首页头像旁的更新按钮（它读同一份 store，通道变化自然生效）。

## 2. 官方设计依据

`references/deepseek-harness`（该 checkout 的 `@deepseek-ai/dsh-base` = 0.2.1-rc.3）。

**发版侧：dist-tag 由版本语义决定**

- `scripts/release/families.ts:308-311`：`distTagForVersion(version)` —— 带 `-` 的
  预发布一律 `next`，正式版返回 `undefined`（npm 默认 `latest`）。
- `scripts/release/families.ts:380-385`：dsh 家族把 `alpha` / `canary` 映射到同名
  tag，其余预发布（包括 `rc`）映射到 `next`。
- `scripts/release/publish.ts:219`：上传时用
  `distTag ?? family.distTagForVersion(version)`；没有「人随手挑一个 tag」的默认路径。
- `scripts/release/bump.ts:349-351`：`--prerelease` 的彩排版本「never takes the
  stable dist-tag」。
- `.agents/notes/implemented/process/2026-08-10-npm-release-sequences.md:35`：
  「maps `alpha` and `canary` to their matching npm dist-tags, maps other
  prereleases including `rc` to `next`, and leaves stable versions to npm's
  `latest` default」。
- 同文件 `:37`：「npm dist-tags are mutable aliases and do not participate in
  version precedence」—— 所以「通道」和「版本大小」是两件事，脚本必须分别判。

**发版侧：已发布版本不能被顺手绑到新 channel**

- `scripts/release/publish.ts:91-95`：dist-tag 的形态校验（空、`-` 开头、需编码字符、
  版本范围都拒绝）。
- `scripts/release/publish.ts:98-126` `verifyDistTag`：显式 tag 已绑在别的版本上 → 拒绝；
  版本已发布却不带这个 tag → 拒绝，原文 *"this run cannot bind an existing version
  to a new channel"*。
- 同文件 `:193-195`：整批成员在**任何上传之前**一起做 tag 预检。
- 发布序列说明 `:79`、`:81`：「Skipped versions are never retagged」「The preflight
  does not reserve npm tags atomically」。
- `:185`：官方已知风险是重跑旧产物可能把 `latest` 往回挪；它只靠「彩排用预发布
  版本」规避，没有做版本先后比较。

**消费侧：插件更新没有通道，只有「显示预发布」开关**

- `packages/boot/plugin-manager/src/versions.ts:4-8`：`pnpm view <name> versions
  time dist-tags` 是版本列表的唯一来源；`:44`、`:53` 把每个版本命中的 dist-tag
  （`tags`）与 semver 预发布标记一起给出。
- `packages/boot/plugin-manager/src/types.ts:287-289`：`PluginVersion.tags` /
  `.prerelease` 就是这两个字段。
- `packages/client/ui-plugin-manager/src/client/versions.tsx:141` 预发布标一个 tag，
  `:192-193` 默认过滤掉预发布，勾选 "Show prereleases" 才显示。
- `packages/client/ui-plugin-manager/src/client/manager-store.ts:346-352`：默认更新
  目标是「最新、非弃用、非预发布」的那一个。
- `packages/boot/plugin-manager/README.md:58`：列表只含比已装版本新的版本；官方
  bundle 跟随 DSH 版本，不参与列表。

**通道这个概念，官方只用在桌面应用更新上**

- `apps/desktop/src/update-channel.ts:12`：通道是安装身份（打包时写死，缺省
  `nightly`），非法显式值直接拒绝。
- `apps/desktop/src/update-settings.ts:26-46`：用户选择存 shell 设置文件；缺文件用
  打包默认，非法值**挂起更新**而不是猜默认。
- `packages/client/ui-settings-general/src/client/DesktopChannelRow.tsx:26-46`：设置页
  一行 `role="group"` + `Menu` 两个选项 + 忙碌态 + 失败 `role="alert"`。
- `packages/client/ui-settings-general/src/client/locales.ts:5-15`：渠道行、切换成功、
  保存失败、配置异常的文案。
- `apps/desktop/src/main.ts:919-941`：切换动作 = 校验 → **先落盘再切 feed** →
  成功后 `mandatoryPolicy.check('channel-change', true)`（强制绕过周期重查一次）。
- `apps/desktop/src/update-coordinator.ts:118-150`：`switchChannel` 的次序是
  「持久化失败就不动旧通道 → 作废旧目标 → 切 feed → 重查」。
- `apps/desktop/src/update-schedule.ts:59-62`：周期检查可被手动 / 强制绕过，
  与本文的「切换后重查一次」同一套语义。
- 验收样本：`apps/web/tests/desktop-channel.e2e.ts`（切通道 → 读设置文件 → 断言
  toast 与 aria 快照）。

**结论**：官方插件更新没有通道，但它的数据面已经给出 `tags`；桌面通道给出了
「通道是持久化偏好 + 切换即强制重查」的完整形态。本文把两者接起来：
**dist-tag 是通道的唯一真源，界面只读它的归属，不按版本号后缀猜通道。**

## 3. 设计

### D1 通道模型

```ts
export const UPDATE_CHANNELS = ['latest', 'next'] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];
export const UPDATE_CHANNEL_TAGS = { latest: 'latest', next: 'next' } as const;
```

- `latest`：npm 的默认 tag，也是 `npm install` 不带 tag 时的落点 —— 正式版只发到这里。
- `next`：候选通道。

候选通道**不占用 npm 的 `latest`**：否则 `npm install dsh-invest-workbench`
会默认装到候选版。通道名与 tag 同名之后，设置页、发版脚本与
`npm dist-tag ls` 三处用的是同一组字面量。

候选版本使用**正常版本号**（例如 `0.6.0`），不加 `-rc` 后缀：晋升就是把同一个
版本从 `next` 搬到 `latest`，搬完之后正式用户拿到的仍是正常版本号。

### D2 发版脚本

新增 `scripts/release/channels.mjs`，把判据做成纯函数（可注入、可单测）：

| 判据 | 规则 |
|---|---|
| 通道 → tag | 见 D1；未知通道直接拒绝 |
| `latest` 版本形态 | 打包目录里每个版本都不得带 semver 预发布后缀 |
| `latest` 来源 | `HEAD` 必须正好打在一个 tag 上，且 tag 名等于 `v<核心包版本>`；`HEAD` 必须是 `main`（优先 `origin/main`）的祖先 |
| `next` 来源 | 任意已提交状态；版本必须**高于**当前 `latest` 指向的版本 |
| 同一版本不跨通道 | 该版本已被另一个通道的 tag 命名时拒绝；只有 `promote` 能搬 |
| 已发布版本不加新 tag | registry 已有该版本而目标 tag 尚未命名它 → 拒绝，提示用 `promote`（沿用官方 `publish.ts:119` 的判据） |
| 不往回挪 | 目标 tag 当前指向更高版本时拒绝（补上官方 `:185` 记录的缺口） |
| 晋升 | 只接受非预发布版本；该版本必须正被 `next` 命名；`npm dist-tag add <pkg>@<ver> latest` 之后在同一命令里 `npm dist-tag rm <pkg> next`；`--dry-run` 只打印计划；晋升同样要求 main 上的 tag |
| 晋升字节 | 用打包目录里的 tarball 与 registry 的 integrity 对照，不重新打包 |

`promote` 是独立子命令，因为 `publish` 的判据明确禁止「给已发布版本挂新 tag」；
把这件事塞进 publish 会让「重跑安全」这条性质失效。

CLI：

```
node scripts/release.mjs publish --channel latest|next [--dry-run]
node scripts/release.mjs promote [--from dist/npm] [--dry-run]
```

`--dist-tag` 保留为低级逃生口（既有测试与文档依赖它），与 `--channel` 互斥。
`--channel latest` / `promote` 隐式执行原来的 `--require-tag` 且更严。

### D3 消费侧契约

`shared/update.ts`：

- `InvestUpdateVersion` 增加 `tags: readonly string[]`；
- `InvestUpdateSnapshot` 增加 `channel`；
- `pickUpdateTarget(versions, channel)`：只接受 `UPDATE_CHANNEL_TAGS[channel]` 命名的
  版本，再走既有的 `bundle` / `deprecated` / `incompatible` 判据；正式通道额外防御性
  跳过预发布版本号。

`host/update`：

- 构造参数增加 `channel: () => UpdateChannel`，每次检查时**现读**（配置是 volatile，
  改了不重挂）；
- 缓存键变成 `<bundle>@<installed>#<channel>`：换通道必然冷启动，等价于「清 24h 缓存」；
- `versionOf` 解析 `tags`（非字符串、空串丢掉）；
- 每个结论都带上产生它的 `channel`。

`client/update`：

- 面新增 `channel`、`channelWritable`、`channelSwitching`、`channelFailure`、
  `setChannel(channel)`；
- `setChannel` = 乐观显示 → 等偏好落盘 → 读回确认 → `check({ force: true })`；
  落盘失败保留旧通道并给出 `channelFailure`；
- 切换前先 `await` 进行中的检查，避免旧通道的结论落到新通道上；
- 偏好被别处（Plugins 表单）改动时，通过端口订阅同步。

### D4 偏好的落点

通道是**安装级**偏好，走既有偏好通道：`PREF_FIELDS` 增加 `updateChannel`，
`src/config.ts` 增加一个 `.volatile().loose()` 字段，`resolvePrefs` / 新增的
`resolveUpdateChannel` 都用 `currentValue()` 读 `Volatile` 引用。于是：

- 宿主 `update-check` 读的是同一份配置，客户端不需要在请求里带通道（不能由请求
  自行宣称自己是正式版）；
- 切换是一次普通的偏好写入，不重挂 entry；
- 老部署/只读部署：`channelWritable` 为 false，关于页的通道选择禁用。

### D5 关于面板

在「设置 → 关于」的更新区加一行，形态照官方 `DesktopChannelRow`：

- `role="group"` + 标签「更新通道」+ 宿主 `Menu`；
- 菜单项就是 `latest` / `next`，当前项 `selectedId`；
- `next` 通道下，更新按钮/确认文案带 `（next）` 标记；
- `latest` 下，界面只有正式版本号（当前已装版本、可更新版本）；
- 切换失败用 `role="alert"` 显示一句可重试的失败说明。

同一行也出现在**插件详情页 → 通用**分区（`plugins.bundle.config` 卡片），右侧是
更新按钮 + 通道下拉：按钮在读状态，有可装版本时先弹确认再 `update.start()`，否则
强制检查一次。两个入口共用同一个 `ctx.invest.update` store，不各存一份状态。

### D6 验收

1. 发布一个正式版 `0.5.0`、一个候选版 `0.6.0`：
   - `npm dist-tag ls dsh-invest-workbench` → `latest: 0.5.0`、`next: 0.6.0`；
   - 关于页选 `latest`：可更新版本为 `0.5.0`（或已是最新）；
   - 切到 `next`：可更新版本为 `0.6.0`。
2. `latest` 用户（已装 `0.5.0`）：`update-check` 返回 `up-to-date`，
   界面上不出现 `0.6.0` 这个数字；把它写进快照断言。
3. 切换后立刻重查：缓存键含通道，`listVersions` 被再调一次；同通道再查走缓存。
4. 发版脚本单测：正式版拒绝预发布版本 / 非 tag / 非 main；候选版拒绝低于
   `latest` 的版本；已发布版本不能借 publish 挂新 tag；`promote` 搬 `latest` 并删
   `next`；搬完再跑一次 publish 是幂等的。

对应到用例：

| 验收 | 用例 |
|---|---|
| 正式用户看不到只存在于候选通道的版本 | `tests/host/update/update.spec.ts` 的「正式通道看不到只存在于 next 的版本」、`pickUpdateTarget` 的通道用例 |
| 切换后清缓存重查一次 | 同文件「缓存按通道隔离」;`tests/client/update/store.spec.ts` 的「切换通道:先落盘,再强制重查一次」 |
| 关于页显示通道、可切换、带 tag 名 | `tests/client/chart/preferences.spec.tsx` 的三条关于页用例 |
| 发版脚本的通道与晋升判据 | `scripts/release/channels.test.mjs`、`promote.test.mjs`、`publish.test.mjs` |

## 3.5 实现后的实际接线

- `InvestUpdateSnapshot` 带 `channel`;客户端 `createUpdateRequest` 认它,老宿主没有这个
  字段时按 `latest`。
- `channelPublishProblem` / `promoteProblem` / `dualOccupancyProblem` 在
  `scripts/release/channels.mjs`;`publishRelease` 收 `channel`,正式通道在任何上传之前
  先拒绝预发布版本号并逐成员做通道预检;`promoteRelease` 在 `scripts/release/promote.mjs`。
- `publishRelease` 的通道预检还拒绝已处于「两个 tag 同名」状态的包(上次 `promote` 搬到
  一半),提示先跑 `promote` 收尾。
- `scripts/release.mjs`:`publish --channel latest|next`;`promote` 子命令。
  `--channel latest` 与 `promote` 共用 `requireLatestSource`(HEAD 的 tag == `v<核心版本>`
  且在 `origin/main` / `main` 上)。`--dist-tag` 保留为低级逃生口,与 `--channel` 互斥。
- `.github/workflows/release.yml` 新增 `channel` 选择(默认 `latest`):`latest` 保留 tag
  校验并建 GitHub Release;`next` 跳过这两步。
- 关于面板与插件详情页「通用」分区各有一行更新通道，直接显示 `latest` / `next`；
  `next` 通道下更新按钮与确认文案带 `（next）` 标记。插件详情页那行右侧是更新按钮 +
  通道下拉，和关于页共用同一个更新 store。
- 宿主缓存键 = `<bundle>@<installed>#<channel>`;`setChannel` 先 `await` 进行中的检查,
  再落盘、确认、`check({ force: true })`,所以不会出现「旧通道的结论挂在新通道上」。

## 4. 改动清单

| 面 | 文件 |
|---|---|
| 契约 | `packages/dsh-invest/src/shared/update.ts` |
| 宿主检查 | `packages/dsh-invest/src/host/update/index.ts`、`packages/dsh-invest/src/index.ts` |
| 偏好 | `packages/dsh-invest/src/shared/prefs.ts`、`packages/dsh-invest/src/config.ts`、`packages/dsh-invest/src/client/settings.ts` |
| 浏览器半 | `packages/dsh-invest/src/client/update/{types,store,request}.ts`、`packages/dsh-invest/src/client/index.ts` |
| 关于面板 / 插件详情页 | `packages/dsh-invest/src/client/components/{preferences-dialog,settings-card}.tsx`、`client/plugin-page.tsx`、`i18nZh.ts`、`i18nEn.ts`、`styles.ts` |
| 发版 | `scripts/release.mjs`、`scripts/release/channels.mjs`、`scripts/release/publish.mjs`、`scripts/release/promote.mjs` |
| 测试 | `packages/dsh-invest/tests/host/update/`、`packages/dsh-invest/tests/client/update/`、`packages/dsh-invest/tests/client/chart/preferences.spec.tsx`(关于页)、`scripts/release/{channels,promote,publish}.test.mjs` |
| CI | `.github/workflows/release.yml` 的 `channel` 输入 |

## 5. 后果与限制

- **不降级**：`listVersions` 只列比已装版本新的版本，切到目标版本更旧的通道时只能
  回答「没有更新的版本」，不会把用户装回去。界面文案按「没有更新的版本」措辞，
  不声称「已是最新」。
- **正式用户可能仍看到已装的候选版本号**：如果用户曾经在候选通道装过 `0.6.0`，
  切回正式通道后「当前版本」仍是 `0.6.0` —— 那是已装事实，不是候选通道的报价。
  验收口径是「不出现只存在于候选通道的可更新版本」。
- **候选通道可能为空**：晋升会删掉 `next`，下一个候选发布之前 `npm dist-tag ls`
  里没有 `next`；关于页显示「没有更新的版本」。
- **旧宿主没有 `tags`**：该版本不属于任何通道，界面回到「没有更新的版本」；
  这是有意的严格判据（不拿版本号后缀猜通道）。
- **tag 预检不是原子的**（官方同样的限制）：并发发布仍可能把 tag 挪到别处；
  发布序列本身已在 `check:all` 里串行化。

## 7. 相关设计

- 只在预发布通道发布的应用级包（canvas 独立成包、通道成员与按通道打包）见
  [2026-11-28-experimental-channel-package-design](2026-11-28-experimental-channel-package-design.md)。
