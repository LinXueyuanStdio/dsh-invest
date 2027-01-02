---
title: 发布插件
description: 选择正式版或候选版通道，按依赖顺序打包并验证安装和镜像。了解如何检查发布计划、处理同版本内容冲突，以及将已验证的候选版本晋升为正式版。
---

只想安装或更新工作台，请看[快速开始](/)和[常见问题](/faq)。

## 先判断要发布哪个包

[模板生成的插件](/starters)默认设置 `private: true`。本地开发只需在 DSH 中加载构建过的包目录，无需发布。

如果要独立分发自己的插件，先确认 npm 包名、作者、仓库链接和数据许可，核对插件 ID 与包名。独立项目中的依赖要能从公开仓库安装，把 `workspace:` 版本和指向核心源码的路径改为已发布版本和公开导出。在独立目录验证类型检查、构建和测试，再用 `pnpm pack` 生成压缩包，在干净的测试环境核对安装与卸载。确认分发范围后再决定是否移除私有标记。

以下命令供 **dsh-invest 仓库发布维护者** 按依赖顺序发布多个包。独立开发者无需运行这些命令。

## 选择发布通道

`latest` 是正式版，`next` 是候选版。检查包的 `version`、`publishConfig.access` 和 `dsh.releaseChannels`。未声明通道的包默认参加两个通道，仅发布候选版的包填 `["next"]`。

每个运行时依赖都必须覆盖当前包的发布通道。例如只有 `next` 的组件不能成为正式版组合包的安装依赖。要把插件加入工作台，还要同步修改 [<img class="package-icon" src="/blume-assets/content/_/618cb9d67442be76.svg" alt="" width="20" height="20" />工作台组合包](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-workbench)的 [`package.json`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/apps/dsh-invest-workbench/package.json) 和 `cordis.patch.yml`。

## 先检查计划

在仓库根目录运行以下只读命令，确认成员和安装顺序。这里以候选版为例。

```bash
node scripts/release.mjs order --channel next
```

依赖应排在使用它的包之前。若命令报告循环依赖、私有包、通道不匹配或 `workspace:` 协议错误，先修清单。只检查指定包时可以加 `--only dsh-invest-provider-cninfo`。

## 构建并验证安装

完成[插件验收](/testing)，准备好本次发布成员的构建产物，再运行以下命令。两个安装验证都需要网络。

```bash
node scripts/release.mjs pack --channel next
node scripts/release.mjs verify-installed --channel next
node scripts/release.mjs verify-mirror --channel next
```

`pack` 在 `dist/npm/next/` 写入 tarball、`publish-order.txt` 和 `channel.json`。`verify-installed` 检查临时消费者能否安装，`verify-mirror` 通过 npmmirror 检查依赖安装与锁文件复用。只发布部分包时，`order` 和 `pack` 使用相同的 `--only`，后续操作读取打包目录。

## 发布与同步

**以下操作会更改公开 registry。** 在 GitHub Actions 中使用 Release 工作流时，可以先开启 `dry_run` 查看计划。确认通道、版本、发布权限和打包目录后再执行正式发布。本地发布需要 npm 和相应的登录凭据。

```bash
node scripts/release.mjs publish --channel next
node scripts/release.mjs sync-mirror --channel next
```

发布脚本使用验证过的 tarball。若中途失败，先确认打包目录未变。同版本且内容校验值一致的包可跳过，校验值不同时应核对版本号和构建内容。

## 正式版与候选版晋升

直接发布 `latest` 时，正式版号不能带预发布后缀。涉及核心的正式发布要求提交在 `main` 上，标签为 `v<核心版本>`。只发布组合包或单独组件时，标签规则见[仓库发布指南](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/CONTRIBUTING.md)。

已经验证并发布到 `next` 的产物可通过 `node scripts/release.mjs promote --from dist/npm/next` 晋升。这个操作会核对远端完整性并移动发布标签。请先确认依赖也已准备好晋升。需要重新构建时，应按新版本走完整验证流程。

**查看界面示例 · 插件更新通道与版本检查**

![插件更新通道与版本检查](/blume-assets/content/content/_screenshots/17-publishing.png)
