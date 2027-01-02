---
title: 测试与验收
description: 从仓库现有的定向测试入手，验证数据源声明、上游响应解析、页面注册和插件卸载。使用固定输入重现异常，并在发布前检查构建产物与安装包。
search:
  keywords: [验收, 测试, describeVenue, vitest]
---

先按改动选择测试。以下命令在仓库根目录运行，使用各包自己的 Vitest 和配置。环境准备见[插件开发入口](/extend)。

## 检查来源声明

在提供商的 `tests/conformance.spec.ts` 中调用 `dsh-invest/testing` 导出的 `describeVenue`。它返回一组带名称和执行函数的检查项。多来源插件要让每次检查都看到注册到当前来源之前的那份列表。

以下代码使用[<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance)包内的工厂，放在该包的 `tests/` 下即可解析相对路径。

```ts tests/conformance.spec.ts lineNumbers
import { it } from 'vitest';
import { describeVenue, type ExistingVenue } from 'dsh-invest/testing';
import { tencentManifests } from '../src/shared/manifest.ts';

const existing: ExistingVenue[] = [];
for (const manifest of tencentManifests()) {
  for (const check of describeVenue(manifest, { existing: [...existing] })) {
    it(`${manifest.id} · ${check.name}`, check.run);
  }
  existing.push({ id: manifest.id, markets: [] });
}
```

```bash
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/conformance.spec.ts
```

成功时可以看到该文件通过。失败时按来源 ID 和检查名定位市场键、周期、通道或能力声明。通过契约检查只能说明声明满足约束，仍需单独验证取数结果。

## 用固定响应检查行为

```bash
pnpm --filter dsh-invest-provider-cninfo exec vitest run tests/detail.spec.ts
pnpm --filter dsh-invest-provider-longbridge exec vitest run tests/client.spec.ts
```

第一组使用固定响应区分空公告、未覆盖和上游故障。第二组替换图表注册表，验证注册内容和卸载。为新功能增加测试时，按下表选择断言。

| 改动 | 固定输入 | 检查结果 |
| --- | --- | --- |
| 上游解析 | 正常响应、空集、限流、字段缺失 | 字段单位、空集与错误码 |
| 历史分页 | 固定时间窗口、跨页重复记录 | 时间边界、去重、下一页游标 |
| 实时连接 | 模拟连接、两组订阅、断线 | 帧的归属、退订与关闭 |
| 界面组件 | jsdom、服务晚到、切换语言 | 可见内容、用户操作和清理结果 |

测试直接导入 `src/`，用注入的请求接口和时钟控制结果。观察返回值和状态变化，避免依赖公网行情或日志文案。

## 检查安装包

各包的验证脚本可能不同。巨潮资讯包用 `verify:pack` 检查打包内容。

```bash
pnpm --filter dsh-invest-provider-cninfo run build
pnpm --filter dsh-invest-provider-cninfo run verify:pack
```

构建后应生成 `lib/index.js`，打包检查应成功退出。需要检查页面时，在测试环境安装该包，重启宿主，确认组件出现并能打开目标内容。卸载后入口应消失，再启用时只出现一次。发布前继续做[安装验证](/publishing)。

**查看界面示例 · 插件详情中的组件状态**

![插件详情中的组件状态](/blume-assets/content/content/_screenshots/16-testing.png)
