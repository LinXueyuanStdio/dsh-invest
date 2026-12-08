# 开源发布：阻塞项与工作清单

Status: draft（2026-12-09）

## 范围

- 仓库 `github.com/LinXueyuanStdio/dsh-invest` 由私有转公开。
- npm 上的 `dsh-invest` 等包已经是公开包（MIT，除 pine 为 AGPL-3.0-only），这次改的是源码仓库。
- 不进入公开仓库的内容：`references/`（19 个参照项目的 symlink）、`.env`、`.agents/`、`.superpowers/`、`.scratch/`、`.tmp/`、`artifacts/`、`logs/`、用户数据与行情湖。

## 一、公开前必须完成

### 1.1 许可证

- 根目录没有 `LICENSE`。GitHub 会把仓库显示成无许可证，未声明的文件默认保留所有权利。
  - 加根 `LICENSE`，与现有 68 份 MIT 许可一致；版权人写谁由作者定。
  - 在根 `LICENSE` 或 `NOTICE` 里写明例外：`packages/dsh-invest-pine` 及其打包的 `pinets`、`@luxalgo/vela-pinets` 是 AGPL-3.0-only。
  - 19 个 private 包没有 `license` 字段（`packages/core/*`、`packages/session/*`、`packages/client/*`、`packages/api/*`、`packages/dsh-invest-executor-paper`、`apps/docs`）。根 `LICENSE` 要覆盖它们，或逐个补字段。
- 现有包内 `LICENSE` 与 `THIRD-PARTY-NOTICES.md` 完整，Vela 的 attribution 没有关掉，继续保留。

### 1.2 第三方素材

- `README.md` / `README.en.md` 的交易所表与 ccxt README 同源，保留了 ccxt 的邀请/返佣参数与「给我们发送邮件」文案（84 条带 `ref=` / `referral` / `invite` / `share` 的链接）。公开前删表改成 ccxt 文档链接，或按 MIT 署名并清掉返佣参数与错误文案。
- `docs/watchlist/demos/` 内有 7.1MB vendor 代码：Highcharts Grid v3.2.0（文件头写明可能需要商业许可）、ag-grid、perspective、glide，且没有随附许可与来源说明。Highcharts 那份不能随公开仓库分发；整个目录移出公开树最省事。
- `packages/dsh-invest/tests/host/feed/fixtures/localhost-key.pem` 是真实格式的私钥（测试用）。GitHub secret scanning / push protection 会把它报成私钥，改成测试启动时生成。
- 21 个 fixture 与若干 `seed.generated.ts` 来自上游（如上交所每日交易信息、Nasdaq Trader / HKEX / 腾讯目录）。逐项确认再分发条款；新闻类 fixture 只留标题与摘要。

### 1.3 数据源与交易合规

- 54 个 provider 里，tencent / eastmoney / sina / ths / cninfo / tdx 等建在无文档接口上（`AGENTS.md` 已写明）。公开仓库等于公开这些取数实现。
  - 补一份数据源合规页：逐源标注官方 / 转口 / 需 Key / 无 SLA，写明使用者自行确认上游条款，项目收到通知可移除。
  - Polymarket / Kalshi 与部分 CCXT 交易所有地区限制，加司法辖区提示。
- README 的「创造财富」「资本永不眠」「赚到超过 token 费的钱」属于收益承诺式表达，与「不构成投资建议」并置会被理解为招揽。收敛成能力描述，并把风险提示提到首屏。
- 写明项目不是 DeepSeek 官方项目，DeepSeek / DSH 只作指名使用。

### 1.4 遥测与隐私

- `dsh-invest-telemetry` 的公开构建默认向 `telemetry.dsh-invest.com` 上报，用户可在「体验改善计划」里退出。公开前补隐私政策页：收集项、用途、保留期、处理者、联系方式、退出路径；并决定是否改为首次运行选择加入。
- Token Plan（`ai.dsh-invest.com`）是付费外部服务；README 与文档要说明它可选，不属于开源代码。

### 1.5 安全

- 补 `SECURITY.md`：支持版本、私密报告入口、范围（凭据、loopback 路由、下单门、插件信任边界）。
- GitHub 开启 private vulnerability reporting。`.github/ISSUE_TEMPLATE/config.yml` 已指向它，但仓库设置里要真开。
- 开启 secret scanning 与 push protection；先处理测试私钥。
- 加 Dependabot（当前没有），把 `pnpm audit` 纳入 CI 或定期任务。
- 发布链：公开后 provenance 自动生效（`release.yml` 已判断 `repository.private`）；`NPM_TOKEN` 收进 environment 与 tag 保护，或改用 npm trusted publishing。

## 二、仓库与发布工程

- 清理分支：`origin/copilot/...`、`origin/imgbot` 等合并或删除。
- 历史：4029 个提交、`.git` 162MB，历史上有 663 个图片 blob，`lib/*.map` 也进过历史。决定保留完整历史（先审计历史图片与旧文档）还是重开一条干净历史。
- 干净目录验证：`git archive HEAD` → `pnpm install --frozen-lockfile` → `pnpm build:all` → `pnpm check:all`；确认不依赖 `references/`、`.agents/`、`docs/`、`.env`。
- 根 `CHANGELOG.md` 缺失，README 两份的链接是坏的；补文件或改链接。
- 更新过时数量：`README.md` 的「四个包」、`CONTRIBUTING.md` 的「四个包」、`ROADMAP.md` 的「45 个 provider」（实际 54）。
- 仓库设置：description、topics、homepage（`docs.dsh-invest.com`）、social preview；main 分支保护要求 CI / lint；Dependabot alerts；Discussions 分类；确认 Pages 源与 CNAME。
- e2e 在 fork PR 上会跳过需要凭据的套件（`e2e.yml` 已处理）；确认无凭据的 PR 也能绿。

## 三、文档与社区

- `docs/` 现在整目录被 `.gitignore` 忽略（新文件要 `git add -f`），386 篇已跟踪、22MB；`apps/docs/AGENTS.md` 明确它是内部设计库。公开前决定范围：建议只保留 `docs/architecture`、`docs/agents` 与 `apps/docs`，把 `docs/superpowers`（236 篇过程稿）、`docs/mvp*`、`docs/watchlist/demos` 移出。
- 相应改 `.gitignore`：只忽略草稿目录，不要整目录忽略，否则外部贡献者的文档改动会静默丢失。
- `AGENTS.md` 与 docs 里大量 `references/<project>/path:line` 本地路径，公开后无法验证；改成上游仓库 + commit 的永久链接。`AGENTS.md` 开头「直接在 main 干活、不开分支」是维护者约定，要标明适用范围。
- `CONTRIBUTING.md` 增加：贡献以 MIT 授权、DCO 或 CLA 选择、SECURITY 链接、最小验证命令；补 `CODE_OF_CONDUCT.md`、`CODEOWNERS`。
- 文档站目前是中文单语（`apps/docs/AGENTS.md` 明确不做英文路由）；若目标包含海外用户，再决定是否补英文。
- 英文 README 与中文同步：返佣表、过时数字、风险表述一起改。

## 四、公开后

- 发开源首发版本（GitHub Release + npm provenance），release notes 写清许可证、遥测、数据源合规。
- 观察 secret scanning / Dependabot / issue 反馈；准备数据源与商标的下架流程。
- 视情况加 OpenSSF Scorecard、CodeQL、SBOM。

## 需要拍板

1. 根许可证用 MIT（与现有包一致）还是 Apache-2.0？版权人写兮尘、真名还是组织？
2. `docs/` 公开到哪一层：architecture + agents + apps/docs，还是连 superpowers 过程稿一起？
3. 遥测默认保持开启并补隐私政策，还是首次运行选择加入？
4. 保留 4029 条完整历史，还是重开干净历史？
5. 54 个 provider 原样公开，还是先把无文档接口的源移出默认 workbench 并标成非官方？
6. README 的收益承诺式文案是否收敛？
