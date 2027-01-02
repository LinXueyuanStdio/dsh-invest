---
name: release
description: 在 dsh-invest 仓库准备 npm 发版、升版本、写发布说明、演练或执行 latest / next、晋升候选包，或排查 tag、依赖顺序、打包、镜像和发布失败时使用。
---

# 发布 dsh-invest

在仓库根操作。先从用户要求确定通道、包集合、是否只演练。**准备版本、创建远端 tag、发布 npm 和晋升是不同操作**，只执行已获授权的步骤。普通开发提交到此为止，无需发版。

## 1. 确定范围

读 [发布入口](../../../scripts/release.mjs) 和 [工作流](../../../.github/workflows/release.yml)。
用根 `package.json` 的 `packageManager` 版本运行 pnpm。先检查 `git status -sb` 和 `git log -1`，确认在 main，其他人的改动不要混入提交或打包。

```bash
node scripts/release.mjs order --channel latest
node scripts/release.mjs order --channel next
# 单包示例。传 npm 包名，多个用逗号分隔
node scripts/release.mjs order --channel latest --only dsh-invest-workbench
```

- 成员取自 workspace 和各包的 `dsh.releaseChannels`，缺省两条通道。以 [计划](../../../scripts/release/plan.mjs) 输出为准。
- `dependencies` 和 `optionalDependencies` 决定安装顺序。依赖必须覆盖使用者的所有通道，npm 版本范围可能跨 dist-tag 解析。只发子集时也要确认未选中的依赖版本已可安装。
- `latest` 只接受没有预发布后缀的版本。`next` 的新版本要高于 `latest`，已发布在别处且未挂 `next` 的成员会跳过。已发候选转正见第 5 节。

### latest 的 tag

[来源校验](../../../scripts/release/source-tag.mjs) 根据**实际打包成员**按下表从上到下判断。即使只演练，HEAD 也必须恰好带相应 tag 且是 main 的祖先或当前提交。本地有 `origin/main` 时优先用它校验。

| 目录成员 | tag |
|---|---|
| 含核心 `dsh-invest` | `v<核心版本>` |
| 无核心，含 workbench | `dsh-invest-workbench-v<组合包版本>` |
| 只有一个其它包 | `<包名>-v<该包版本>` |
| 其余多包组合 | 不能用包级 tag 一次发，拆分发布 |

## 2. 版本与说明

1. 对照上次发布提交检查实际会打进包的内容。核心按变更定版本，子包独立计版。`workspace:^` 会被 pnpm 改写，核心升版也可能改变子包清单。全量发版可参考最近一次 release 提交，逐包核实，别遗漏依赖变化或误升仅属另一通道的包。
2. 更新对应 CHANGELOG。已有 `Unreleased` 时整理为本次版本和日期。按仓库约定同步锁文件，检查差异，避免带入无关依赖升级。
3. **仅整批 latest（工作流 only 留空）** 从 [模板](../../../.github/release-notes/TEMPLATE.md) 创建 `.github/release-notes/v<核心版本>.md`。保留「这次发布、亮点、破坏性变更、升级、修复」五节。写用户能观察的变化和迁移步骤，空节写「无」。安装命令、包清单和变更链接由 render 追加。

```bash
tag="v$(node -p "require('./packages/dsh-invest/package.json').version")"
node scripts/release/notes.mjs check --tag "$tag"
node scripts/release/notes.mjs render --tag "$tag" --out .tmp/release-notes.md
```

审阅后只提交本次改动。发版前在目标提交上执行仓库发布检查 `pnpm run check:all`，其中包含构建。日常小改只跑对应测试。发布失败时先定位具体包和命令，不要为通过检查放宽基线。

## 3. 打包与演练

以下以整批 latest 为例。切换通道时整段使用同一个 `channel`。单包在 `order` 和 `pack` 加同一个 `--only 包名`。后续验证与上传按目录读，`publish` 不接受 `--only`。

```bash
channel=latest
node scripts/release.mjs order --channel "$channel"
node scripts/release.mjs pack --channel "$channel"
node scripts/release.mjs verify-installed --channel "$channel"
node scripts/release.mjs verify-mirror --channel "$channel"
```

检查 `dist/npm/<channel>/` 的 `channel.json`、`publish-order.txt` 和 tarball。自定义目录用 `pack --out`，其余命令用同一 `--from`。
`verify-installed` 在临时消费者里验证安装和加载，`verify-mirror` 在镜像上安装并复验冻结锁文件。镜像缺版本时核对上游清单、同步状态及 `minimumReleaseAge`，不要临时关闭供应链检查。

latest 先确认目标提交已推到 main、tag 指向该提交。仅在授权范围内创建缺少的 tag，先查本地和远端是否已存在，冲突时停下核对，不移动已发布的 tag。next 免 tag 校验。

```bash
node scripts/release.mjs publish --channel "$channel" --dry-run
```

演练会读 registry 并校验来源，不验证写权限。检查将上传、跳过和被拒绝的包。修改产物后重新打包验证。

## 4. 执行发布

**正式上传 latest 前必须通过 GitHub Actions 全量 E2E（含单包）。** Release 自动调用同一提交的 [E2E 工作流](../../../.github/workflows/e2e.yml)，运行 Linux、macOS、Windows 全部套件和打包安装验证。核对 plan 的平台、套件与跳过清单。缺凭据导致缺套件、空矩阵、失败或非预期取消都要先解决；只有完整跑完的一轮能作为验收。演练和 next 不触发这轮检查。

核对各 job 摘要里的非预期跳过和重试后通过，两项都必须为零。公开服务受限、凭据失效、失败后跳过都要先处理。允许的前置条件见 [E2E 跳过规则](../../../scripts/e2e/policy.mjs)。

若在本机上传 latest、晋升到 latest，或目标 tag 仍使用旧版 Release 工作流，先对待发布的确切提交手动触发 E2E，使用 `-f suites=all -f platforms=all -f require_full=true`，不传 grep 或 real_ccxt 过滤条件。旧工作流不支持 require_full 时省略该参数，逐项核对跳过与重试。核对 headSha、完整矩阵及成功结论后再继续。

**修 E2E 失败时别反复重发 Release。** Release 调用的矩阵 job 以 `github.workflow`（即 `Release`）和 ref 作并发键，同一 ref 上再次触发 Release 会取消上一轮还在跑的 E2E，只剩一串取消记录。让当轮 E2E 跑完（`fail-fast: false`），一次收齐所有失败再统一修；需要边改边验证时可以额外手动触发 [E2E 工作流](../../../.github/workflows/e2e.yml)，用 `suites` / `platforms` / `grep` 只跑要修的套件 —— 手动运行属于 `E2E` 并发键，不会取消 Release 里的 E2E。同一 ref 上别重复触发同一「套件 × 平台」的手动运行（它们会互相取消）。局部运行只证明对应范围，失败全部修完、提交后再重新发起一次完整验收。

优先使用手动触发的 **Release** 工作流。推送 tag 不会自动发版。latest 在 Actions 的 “Use workflow from” 选准确 tag，CLI 用 `--ref "$tag"`。单填 `tag` 输入框不会改变 checkout 的提交。next 选目标 ref，例如 main。

```bash
# 整批 latest 演练。子集另加 -f only=包名
gh workflow run release.yml --ref "$tag" -f channel=latest -f dry_run=true
gh run list --workflow release.yml --event workflow_dispatch --limit 5 --json databaseId,headSha,headBranch,status,conclusion
```

核对 SHA、ref、时间和触发人后，用 `gh run watch <run-id> --exit-status` 跟到结束。演练通过且已授权正式发布时，用相同 ref 和输入把 `dry_run` 改为 `false` 再执行。工作流从 `secrets.NPM_TOKEN` 取认证，真正上传后由独立的 finalize job 同步镜像，并仅对整批 latest 创建 GitHub Release；finalize 失败时用 `gh run rerun <run-id> --failed` 只重跑它，不重新构建已发布内容。

若明确要求本机发布，使用已验证的同一目录执行 `node scripts/release.mjs publish --channel "$channel"`，成功后执行 `node scripts/release.mjs sync-mirror --channel "$channel"`。不要另行 `pnpm publish` 重打包，也不要让本机和 CI 重复上传。需要 GitHub Release 时另用已渲染的说明。

## 5. 晋升 next

沿用当时发布的 `dist/npm/next`，先核对 [晋升逻辑](../../../scripts/release/promote.mjs)。来源 tag 先按整个目录校验，再按 `--only` 筛选。仅晋升已在 next 上、无预发布后缀、integrity 一致的版本。依赖先于使用者晋升。

```bash
node scripts/release.mjs promote --from dist/npm/next --only "$pkg" --dry-run
```

授权执行时去掉 `--dry-run`。该命令把 latest 指到候选版本并移除 next，不重新上传。中断导致两条 tag 同指一版时，核对 registry 后用 promote 收尾。

## 6. 失败与验收

| 现象 | 核对和处理 |
|---|---|
| tag 或来源失败 | 用 `git tag --points-at HEAD`、`git merge-base --is-ancestor HEAD origin/main` 和打包目录核对，确保远端 main 已更新 |
| 同版本内容不同 | 对比本地与 registry 的 integrity。找回原始 tarball 或为变更升版，不覆盖已发布版本 |
| 上传中断 | 先查 [通道规则](../../../scripts/release/channels.mjs) 和 [发布判据](../../../scripts/release/publish.mjs)。同通道同版本且内容一致可跳过，先确认失败点再重跑 |
| npm 401 / 403 | 本机用 `npm whoami --registry=https://registry.npmjs.org` 检查身份，CI 单独检查 secret、有效期与包写权限。不要输出 token 或复制配置到日志 |
| npm 已有版本，镜像缺包 | 查看同步步骤，针对原目录重试 `sync-mirror`，不为镜像延迟重复发布 |
| workflow 失败 | `gh run view <run-id> --log-failed` 定位具体步骤。区分上传、镜像和 GitHub Release 创建失败，按已成功的步骤恢复 |
| Release 的 E2E 被取消 | 同一 ref 上重发 Release 会经并发键取消在跑的 E2E。别为修失败反复重发：等当轮跑完统一修，局部验证用额外的手动 E2E，修完再完整跑一轮 |

如果 npm 已接受上传但镜像同步超时，先查 registry，再从原目录补同步和缺失的 GitHub Release。重新构建同版本可能得到不同字节。刚发布时若清单可见但 tarball 仍返回 404，短暂等待后有限次重试，仍失败则记录包名、版本和失败步骤。

发布 workbench 后，核对已发布清单中的依赖范围，在空目录使用独立 npm 缓存安装目标版本，保留默认 peer 解析。确认用户能装上后再报告完成。

结束前逐包核对 `npm view "$pkg" dist-tags --json --registry=https://registry.npmjs.org` 及镜像上的版本，整批 latest 再核对 GitHub Release 的 tag、提交和正文。向用户报告通道、范围、版本、运行链接与未完成项，明确区分演练和实际发布。
