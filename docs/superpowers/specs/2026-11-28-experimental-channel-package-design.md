# 预发布专属包：canvas 独立成包（通道成员与按通道发版）

Status: proposed（2026-11-28；未实现，待确认后开工）

## 0. 问题

`dsh-invest-canvas` 会是一个实验式的应用级包：只在预发布通道发，本地用来开发调试；
正式版本里不能出现它。当前发版链做不到这件事：

- `--channel` 只决定上传时打哪个 dist-tag；`order` / `pack` / `verify-installed` /
  `publish` / `promote` 的成员集合都是「workspace 里全部可发布包」
  （`scripts/release/plan.mjs:22`、`pack.mjs:78`、`publish.mjs:220`）。
- `dsh-invest-workbench` 的 `dependencies` 与 `cordis.patch.yml` 是**每个版本一份**
  （`apps/dsh-invest-workbench/package.json`、`cordis.patch.yml`），与通道无关。
- 后果一：`publish --channel next` 会把全量成员带进预检；只要某个成员当前版本
  已发布、又不在 `next` 上，`channels.mjs:125` 就整批拒绝 —— 「只把 canvas 发到
  next」做不到，除非所有包一起升版本。
- 后果二：`publish --channel latest` 会把 canvas 一并打到 `latest`。

已确认的形态：**canvas 独立发布、本地独立安装，不挤进 workbench 的组件列表。**

## 1. 目标

1. canvas 是独立的 app bundle：有自己的 `dsh.bundle` patch 与依赖，只发 `next`；
   workbench 的依赖与 patch 完全不动。
2. 发版链按通道选包：每个通道有自己的成员集合与打包目录。
3. 通道成员是**清单事实**（`package.json` 声明），并由 `order` 静态守卫：
   任何 `latest` 成员都不得依赖仅 `next` 的成员。
4. 本地默认安装 canvas（`next`）不影响 workbench（`latest`）；两者可同时装在
   一个 profile 里。
5. 毕业路径明确：canvas 先 `promote` 到 `latest`，之后是否并入 workbench 是另一件事。

非目标：

- 不让 canvas 成为 workbench 的组件行（选定形态；插件页里它是独立 bundle）。
- 不做「同一版本两套依赖声明」的按通道清单改写：npm 版本不可变，发出去的字节必须
  就是验过的那份。
- 不给 canvas 另做一套更新检查 UI（见 D6）。

## 2. 决策

### D1 canvas 独立成包

- 新增 `apps/dsh-invest-canvas`：无运行期代码，内容是一份 `cordis.patch.yml`
  （插入它自己的行，`id = 包名`）与 `dependencies`（核心 `dsh-invest` + 它真正
  需要的包）。**不依赖** `dsh-invest-workbench`，也**不被** workbench 依赖。
- 本地安装：
  - 开发（link）：`dsh plugin --profile web add <repo>/apps/dsh-invest-canvas`；
  - 预发布（registry）：`dsh plugin --profile web add dsh-invest-canvas@next`。
- 它不提供投资首页，所以 `pickInvestBundle`（`packages/dsh-invest/src/host/update/index.ts:40`）
  与首页/关于页的更新检查都不变 —— 仍然只针对提供首页的 workbench。

### D2 通道成员声明

- `package.json` 增加 `dsh.releaseChannels: ('latest' | 'next')[]`；缺省 = 两条都发。
  canvas 写 `["next"]`。
- `order` 校验：
  - 值域合法、非空、不重复；
  - **依赖守卫**：`latest`-eligible 成员的 install / peer 依赖闭包里不得出现
    `next`-only 成员。
- 这条守卫是「stable 用户不会被动装上实验包」的唯一防线。npm 的**版本范围跨 tag
  解析**：canvas 即使只在 `next` 上，只要某个 stable 包声明了 `canvas@^x`，
  `npm install` 依然会装上它。tag 不是隔离边界，依赖边才是。

### D3 按通道打包

- 目录：`dist/npm/<channel>/`，内含 `publish-order.txt` 与新增的
  `channel.json`（`{ channel, members, excluded }`：这条通道的成员与这次被排除的包）。
- `pack --channel <c>`：只打该通道的成员，按该子集的拓扑顺序（canvas 在它的依赖之后）。
- `pack` 不带 `--channel` 时报错，避免两个集合混进同一目录；根脚本给 `latest` 默认。
- `publish` / `promote` 校验 `channel.json` 与 `--channel` 一致，防混目录。

### D4 按通道发布

成员集合来自打包目录（不重新读 workspace）。预检对每个成员给一个决定：

| 情况 | `latest` | `next` |
|---|---|---|
| 目标 tag 已指向该版本 | skip（幂等） | skip |
| 已发布、目标 tag 未指向它 | **refuse**（换通道必须 `promote`） | **skip**（滚动线，不重绑） |
| 目标 tag 指向更高版本 | refuse | refuse |
| 版本同时被另一个 tag 命名 | refuse | refuse |
| 版本带预发布后缀 | refuse | 允许 |
| 版本不高于 `latest` | — | refuse |
| 依赖闭包含 next-only 成员 | **skip**（守卫，log 明说） | — |

- 整批先预检再上传；出现 `refuse` 仍然一个包都不发。
- `next` 是滚动线：已发布但不在 `next` 上的成员**跳过**，不报错 —— 这是让
  「只发 canvas + 其它真正变了的成员」可行的关键。
- `latest` 的严格性保留：已发布版本不能借发布挂新 tag（官方 `publish.ts:119` 的判据）。

### D5 promote 按子集

- `promote --from dist/npm/next` 只从 `next` 的候选目录搬；目录里不在 `next` 上的
  成员**跳过**（一个目录通常含全量成员）。
- `--only pkg,...` 把范围再收窄；被点名却不在 `next` 上时**拒绝**，不静默跳过。
- 守卫：被晋升成员的直接依赖若仍在 `next` 上，先晋升依赖，否则拒绝。
- 晋升后删掉 `next` tag；已经指向 `latest` 的成员幂等跳过。

### D6 更新检查

- canvas 不提供投资首页 → 首页按钮与「设置 → 关于」的更新检查仍只针对 workbench；
  canvas 的版本走宿主插件页（registry 安装自带 Versions/Update）或手动
  `dsh plugin` 更新。
- 若将来要让关于页也管理 canvas，需要「每个 bundle 各自的通道」；不在本次范围。

### D7 本地与毕业

- 本地：`workbench@latest` + `canvas`（link 或 `@next`）同时装在 profile 里；
  两个 bundle 的 patch 各自生效，互不改写。
- 毕业：先把 canvas `promote` 到 `latest`；之后再决定是否把它并入 workbench 的
  `dependencies` + patch（那是一次新的组合变更，不属于本设计）。
- 毕业前 `latest` 上没有 canvas 版本，stable 用户任何安装路径都拿不到它。

## 3. 发版流程

```bash
# 正式通道
node scripts/release.mjs order --channel latest
node scripts/release.mjs pack --channel latest --out dist/npm/latest
node scripts/release.mjs verify-installed --channel latest --from dist/npm/latest
node scripts/release.mjs publish --channel latest --from dist/npm/latest

# 预发布通道
node scripts/release.mjs pack --channel next --out dist/npm/next
node scripts/release.mjs verify-installed --channel next --from dist/npm/next
node scripts/release.mjs publish --channel next --from dist/npm/next
```

`next` 只发版本变了的成员，其余 skip；`latest` 的目录里没有 canvas。

## 4. 验收

1. `order --channel latest` 在有人把 canvas 加进某个 stable 成员的依赖时失败，
   并指出是哪条依赖边。
2. `pack --channel latest` 的产物里没有 canvas；`pack --channel next` 有 canvas，
   且顺序在它的依赖之后。
3. 其余包都已发布时，`publish --channel next` 成功并只上传新版本（canvas 等），
   不因「已发布但没有 next」而整批失败。
4. `publish --channel latest` 不上传 canvas；把 next 目录传给 `--channel latest` 被拒。
5. `verify-installed --channel latest` 的安装树里没有 canvas；
   `--channel next` 的树里有。
6. `promote` 跳过目录里不在 next 上的成员；`--only` 点名时拒绝；依赖仍在 next 上时拒绝。
7. 本地同时装 workbench@latest 与 canvas@next：插件页两个 bundle，
   workbench 的组件列表里没有 canvas。

## 5. 改动清单

| 面 | 文件 |
|---|---|
| 通道成员与决定 | `scripts/release/channels.mjs`、`plan.mjs`、`pack.mjs`、`publish.mjs`、`promote.mjs`、`verify-installed.mjs` |
| CLI | `scripts/release.mjs`（`order/pack/verify-installed/publish` 的 `--channel`） |
| 新包 | `apps/dsh-invest-canvas`（另一次变更；本设计只定契约） |
| 测试 | `scripts/release/*.test.mjs`（成员过滤、next 滚动线、latest 守卫、混目录、子集 promote） |
| 文档 | `CONTRIBUTING.md`、`packages/dsh-invest/README.md`、release skill |

## 6. 风险与限制

- **版本范围跨 tag**：隔离只靠 D2 的依赖守卫；新增 stable 依赖时必须过 `order`。
- **两个目录混用**：`channel.json` 拦截；`--channel` 与目录不一致直接拒绝。
- **`next` 整批 skip**：没有新版本时发布退出 0 并说明「无可发布」，不是错误。
- **canvas 不出现在 workbench 组件列表**：这是选定形态；用户要单独在插件页看到它。
- **CI**：`release.yml` 已有 `channel` 输入；还需把 `pack` / `verify-installed` /
  `publish` 三步都带上同一个 channel 与对应目录。
