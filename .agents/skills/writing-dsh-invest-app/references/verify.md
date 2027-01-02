# 定向验证与排障

按改动选择测试。用仓库锁定的 pnpm，从根按包、文件或用例名过滤。实现阶段不跑全量测试、根 `check:all` 或发布。下面以世界页为例，替换为正在改的包和文件。

```sh
pnpm --filter dsh-invest-app-world exec vitest run tests/client/use-dataset.spec.tsx tests/client/prewarm.spec.ts
pnpm --filter dsh-invest-app-world exec vitest run tests/host/actions.spec.ts
pnpm --filter dsh-invest-app-world run typecheck
pnpm --filter dsh-invest-app-world run build
pnpm --filter dsh-invest-app-world run verify
pnpm --filter dsh-invest-app-world run verify:plugin
```

`tests/` 从 `src` 导入，用返回值、状态、注册表、订退次数和可见行为断言。`verify` 用替身宿主跑本包 `lib`，检查注册和撤销。`verify:plugin` 查实际打包清单与安装依赖。构建后才验证产物。新增业务订阅可单跑 `pnpm --filter dsh-invest exec vitest run tests/build/application-dataset-ids.spec.ts`，再人工确认没有旁路请求。

## 针对高风险行为造证据

| 变化 | 试验与预期 | 仓库参照 |
|---|---|---|
| 注入、生命周期 | 先挂页面后到服务，撤下再注入，重复挂载、部分失败。注册只留一份，卸载全释放，可选服务缺失不影响其余入口 | [应用接线](../../../../apps/dsh-invest-app-world/tests/client/apply.spec.tsx) |
| 新增或复用 scene | 两种加载顺序，错版本、未覆盖、未配置、错误单位、合法空。对同组参数检查候选和真实帧 source。测有旧值和无旧值两种失败、pin、排除、预算不足、推送停止 | [选源](../../../../packages/dsh-invest/tests/host/scenes/runtime.spec.ts)、[Hub](../../../../packages/dsh-invest/tests/host/invest/datasets/hub-scene.spec.ts) |
| 浏览器缓存 | 两组件订同键合并，卸载一个另一个仍更新，最后一个退出越过宽限才停。重建 store 并阻断新帧，等 ready 后只用同参数 IDB 旧值，再开放新帧。补测迟到 ready、旧版本、损坏或无 IDB | [账本](../../../../packages/dsh-invest/tests/client/dataset-store.spec.ts)、[应用 hook](../../../../apps/dsh-invest-app-world/tests/client/use-dataset.spec.tsx) |
| 宿主恢复 | 真实订阅后等批写，重建宿主并隔离浏览器缓存，断上游。核对同版本 SQLite 首帧标旧且保留原时间，恢复后新帧替换。升版不重放旧结构 | [快照恢复](../../../../packages/dsh-invest/tests/host/invest/datasets/hub-snapshot.spec.ts) |
| 行情 | 换行、换列、同 ticker 不同市场、全帧后空增量、跳号、切周期退订、历史回填慢于实时报价。隐藏后不再发起新需求 | [历史库](../../../../packages/dsh-invest/tests/client/history/)、[mux](../../../../packages/dsh-invest/tests/client/mux/) |
| 页面 | 冷开、热开、切筛选 A→B→A、断线、局部重试、合法空、切语言、返回后保留上下文。错误可恢复，不遗留重复监听 | [世界页](../../../../apps/dsh-invest-app-world/tests/client/world-page.spec.tsx) |

## 真实 DSH + Playwright

按[界面验收技能](../../writing-e2e-ui-checks/SKILL.md)和[套件规则](../../../../e2e/README.md)实施。

1. 新建 `e2e/apps/dsh-invest-app-<slug>/NN-场景.spec.ts` 时，在 [run.mjs](../../../../scripts/e2e/run.mjs) 按 `DSH_E2E_PATH` 将本地应用及必需 provider 加入隔离 profile。核对默认已安装的包，避免重复。登记 [CI 计划](../../../../.github/workflows/e2e.yml)、总索引与套件 README。共用导航与启动门处理放 `e2e/support/`。
2. 从 [世界故事](../../../../e2e/apps/dsh-invest-app-world/01-world-globe.spec.ts)看两类证据。稳定交互可在打开页面前用 [routeDataset](../../../../e2e/support/dataset-fixture.ts) 按 **scene id 和 params** 返回业务 payload，其他请求返回 `undefined` 放行。它拦截 mux，不能证明实际选源或上游可用。另走真实供数，核对 `key.scene`、参数、实际来源、时间和业务值。缺 provider、参数错误、未订上不能凭出现重试按钮就通过。
3. 用 `appUrl()` 和已有 helper 进入工作台，处理首次引导。通过可访问角色、名称或稳定 testid 点击导航 → 等业务文本 → 改条件 → 检查内容和状态变化 → 打开详情 → 返回。覆盖受影响的左右席位和窄屏。验证等待、错误与重试时控制故障和恢复，不用固定睡眠等数据。
4. 提前构建改过的包并确认隔离宿主需要的其他包已有产物。按文件串行跑。以下是 PowerShell 示例，进程结束后还原之前的过滤条件。
   ```powershell
   $previousPath = $env:DSH_E2E_PATH
   try {
     $env:DSH_E2E_PATH = 'e2e/apps/dsh-invest-app-world/01-world-globe.spec.ts'
     pnpm run e2e:run
   } finally {
     $env:DSH_E2E_PATH = $previousPath
   }
   ```
5. 先断言再 `await page.screenshot({ path: testInfo.outputPath('overview.png'), animations: 'disabled' })`。在 `artifacts/e2e` 按本次故事名、文件名和时间找到图片，实际打开。量窄屏溢出和点击区，核对滚动、遮挡、焦点、明暗对比、图形是否真的画出。发现问题修复后重跑该故事。不要把带 token 的地址、私密账户或未脱敏图片贴进报告。

## 按症状定位

- **入口消失**。核对 profile 和本地包路径、patch、banner、实际构建产物、注入时序、nav id 冲突与导航偏好。测试环境另查 runner 是否装包。
- **一直等数据**。先看是否有匹配 scene 的 mux sub 和 ack，再查场景声明、版本、绑定、dataset 是否加载、配置、参数覆盖与校验。GET 能出数据无法证明订阅已接通。
- **切条件闪旧数据或重开白屏**。对照 seed、最新帧、ready 和历史回填的身份与到达顺序，再查快照大小、版本和转换。隔离两端缓存分别复现，避免清空用户数据。
- **重复请求或切页仍在更新**。核对规范参数、预热是否释放、隐藏页实际可见性、退订宽限期和重挂清理，按逻辑订阅及真实上游调用分别计数。

交付列出改动、实际命令与结果、截图位置和未验证原因。涉及数据按 [D1–D9](../../writing-dsh-invest-provider/references/10-checklists/06-dataset-and-config.md)记录通过、未通过、未验证或不适用。区分夹具、实测与已有测试。只提交自己的改动，不自动 push 或发布。
