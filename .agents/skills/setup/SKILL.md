---
name: setup
description: 在 macOS、Linux、Windows 上为 dsh-invest 新检出目录安装项目级第三方技能，连接 DeepSeek Harness、Vela、A 股数据等本地来源，或排查 .agents/skills 下的缺失、重名与悬空软链接。
---

# 配置本项目的 Agent 技能

只想在 Fork 里开发插件时，先装仓库依赖 `pnpm install --frozen-lockfile`，再按[模板指南](../../../templates/README.md)选择[应用](../writing-dsh-invest-app/SKILL.md)或[行情与数据集](../writing-dsh-invest-provider/SKILL.md)。这些技能随仓库提供，创建示例无需克隆宿主、Vela 或安装第三方技能。需要查宿主实现、修改图表引擎或维护核心时，再按下文补齐对应来源。

从仓库根运行。需要 Git、Node.js（建议与 CI 一致用 24）和根 `package.json` 指定的 pnpm。
下文通用命令可在 macOS 的 zsh、Linux 的 bash 和 Windows 的 PowerShell 运行。
路径含空格时加双引号。使用与运行 Agent 相同的系统和检出目录，WSL 内按 Linux 操作。

| 平台 | 链接方式 | 注意事项 |
|---|---|---|
| macOS / Linux | 相对目录软链接 | 保留来源的目录层级和大小写，特别是 `Vela`。整棵项目一起移动时相对链接仍可用 |
| Windows | Node 创建目录联接（junction），目标为绝对路径 | 使用本地 NTFS 目录，通常无需管理员权限或开发者模式。移动项目后重新核对目标。网络共享或文件系统不支持联接时改用本地检出，或把技能完整复制到空闲的项目目录 |

先核对 [AGENTS.md](../../../AGENTS.md) 和 [忽略规则](../../../.gitignore)，只安装任务需要的组。所有技能入口都在本项目 `.agents/skills/`，不要写到用户全局目录。

## 1. 检查现状

```bash
git status -sb
git ls-files '.agents/skills/*/SKILL.md'
node .agents/skills/setup/scripts/link.mjs --check
```

随仓库检出的技能包括 [移动端适配](../adapt-to-mobile-ui/SKILL.md)、[应用开发](../writing-dsh-invest-app/SKILL.md)、[数据源开发](../writing-dsh-invest-provider/SKILL.md)、[界面验收](../writing-e2e-ui-checks/SKILL.md)、[发布](../release/SKILL.md) 和本技能。缺失时先检查分支、稀疏检出和本地改动，不能用第三方同名技能覆盖。

第三方来源分两类。长期保留的参照项目直接链接到技能目录。通用技能可以安装完整目录，或从项目内忽略的 `.agents/sources/` 链接。保留 `references/`、`agents/`、脚本和许可文件等配套内容。不要只复制 `SKILL.md`。

## 2. 连接已有参照项目

先检查 `references/deepseek-harness` 和 `references/Vela`，它们可以是指向本机只读检出的软链接。缺失时可把相应仓库克隆到尚不存在的路径，或在 `references/` 下建立同名目录链接。不要修改已有参照项目。Git 会创建缺失的父目录。

```bash
# 仅在对应来源缺失时执行
git clone https://github.com/deepseek-ai/deepseek-harness.git references/deepseek-harness
git clone https://github.com/LuxAlgo/Vela.git references/Vela
```

核对上游提交和技能内容后运行 [链接工具](scripts/link.mjs)。它以自身位置定位本项目，检查每个目录的 name，按平台创建目录链接。同一来源重复执行会跳过，同名冲突、悬空链接和源缺失会报错并保留原状。

```bash
node .agents/skills/setup/scripts/link.mjs --dsh
node .agents/skills/setup/scripts/link.mjs --vela
node .agents/skills/setup/scripts/link.mjs --check --dsh --vela
```

`--dsh` 只连接 6 个可复用的宿主开发规范，发版和 CI 使用本仓库的流程。
`--vela` 连接 6 个图表技能和 3 个 UI kit 技能。具体名单与目录在链接工具开头。
上游布局有变化时查找实际的 `SKILL.md`，也可以直接传入一个或多个技能目录。

可选的 A 股数据技能来自 `simonlin1212/a-stock-data`，仓库根就是技能。已有检出时直接传入对应目录。添加数据源仍须遵守本仓库的官方渠道准入规则。

```bash
git clone https://github.com/simonlin1212/a-stock-data.git references/a-stock-data
node .agents/skills/setup/scripts/link.mjs references/a-stock-data
```

## 3. 按需安装通用技能

[根锁文件](../../../skills-lock.json) 记录 `codebase-design`、`domain-modeling`、`improve-codebase-architecture`、`version-migration-guide` 的来源、提交和路径。读取对应条目的 `source`、`commit`、`skillPath`，从该提交取技能所在目录。例如：

```bash
# macOS / Linux
name=version-migration-guide
source_dir=".agents/sources/$name"
repo=$(node -p "require('./skills-lock.json').skills['$name'].source")
rev=$(node -p "require('./skills-lock.json').skills['$name'].commit")
file=$(node -p "require('./skills-lock.json').skills['$name'].skillPath")
git clone --no-checkout "https://github.com/$repo.git" "$source_dir" &&
  git -C "$source_dir" checkout --detach "$rev" &&
  node .agents/skills/setup/scripts/link.mjs "$source_dir/$(dirname "$file")"
```

```powershell
# Windows PowerShell
$name = 'version-migration-guide'
$sourceDir = ".agents/sources/$name"
$entry = (Get-Content -Raw skills-lock.json | ConvertFrom-Json).skills.$name
git clone --no-checkout "https://github.com/$($entry.source).git" $sourceDir
if ($LASTEXITCODE -ne 0) { throw '克隆失败，请检查已有目录或网络' }
git -C $sourceDir checkout --detach $entry.commit
if ($LASTEXITCODE -ne 0) { throw '未检出锁定提交' }
$skillDir = Join-Path $sourceDir (Split-Path -Parent $entry.skillPath)
node .agents/skills/setup/scripts/link.mjs $skillDir
```

上述检出只涉及第三方来源。已有源码时跳过克隆，先检查其工作区和提交，避免覆盖本地改动。
其余来源按同样方式放在项目内，先确认入口位置（macOS/Linux 用 `find .agents/sources -name SKILL.md`，PowerShell 用 `Get-ChildItem .agents/sources -Filter SKILL.md -Recurse`），再把选中的目录传给链接工具。

| 用途 | 来源与已有安装依据 |
|---|---|
| 规划、调试、测试、评审 | `obra/superpowers` 的 `v7.0.2`，技能在 `skills/` 下。仅取技能，不安装宿主钩子 |
| 需求、建模、任务拆解、实施 | `mattpocock/skills` 的 `v1.3.2`，如 `ask-matt`、`to-spec`、`to-tickets`、`implement`、`tdd`、`code-review`。同名项优先按根锁文件选版本 |
| 产品引导 | `rampstackco/claude-skills` 的 `skills/interactive-product-tour`（`9d281db6e7a5c4a0084ba89c91633a07f5f7e42b`），`jezweb/claude-skills` 的 `plugins/dev-tools/skills/onboarding-ux`（`1260fa7439b36b18dbf16648ccc7fb44783f6c23`） |
| 本机可选项 | `frontend-design`、`frontend-ui-engineering`、`perp-forecast` 没有仓库锁定来源。只从已核实的本机目录或用户指定的来源安装 |

本机可能已有 `.agents/.superpowers.json`、`.agents/.dsh-skills.json` 或 `.agents/skills-lock.json` 供核对，新检出不依赖它们。已有 `implement-spec` 可能包含本项目定制，升级前比较差异并保留本地版本。所有流程都遵守仓库约定，直接在 main 工作，不开 worktree 或分支。

## 4. 验收与修复

```bash
node .agents/skills/setup/scripts/link.mjs --check
git check-ignore -v .agents/skills/dsh-responsive-ui
git status --short --untracked-files=all -- .agents references
pnpm run check:skill
```

`--check` 不写文件，逐项检查已有入口、名称和实际目标。加组名或具体来源可发现缺装或误指。
确认第三方路径被忽略，重新加载技能列表，报告新增、已存在和未能安装的项。
`check:skill` 仅校验仓库维护的技能。

遇到悬空链接先恢复来源。确需改指向时只移除已核实的链接本身，再运行链接工具。
以 `dsh-responsive-ui` 为例：

- macOS / Linux 用 `readlink .agents/skills/dsh-responsive-ui` 核对，确认后用 `unlink .agents/skills/dsh-responsive-ui`。
- Windows 用 `Get-Item -Force .agents/skills/dsh-responsive-ui | Format-List LinkType,Target` 核对。
  确认是 Junction 后用 `cmd.exe /c rmdir ".agents\skills\dsh-responsive-ui"`，不要加 `/s`。
  PowerShell 若拦截 `pnpm.ps1`，可调用 `pnpm.cmd run check:skill`。

保留真实目录和本地定制，不强制提交第三方文件。
