---
title: 注册数据源
description: 用一个不依赖网络的股票目录示例，定义数据源标识、市场和可搜索的标的。通过宿主服务注册插件，运行契约检查并验证卸载后能清理注册。
search:
  keywords: [注册数据源, 开发 provider, provideVenues]
---

## 目标

需要完整包时，先用[行情源模板](/starters#provider)创建带示例报价和日线的 `demo` 来源。以下教程把范围缩小到目录注册。两者使用相同的来源 ID，请勿同时加载。

让宿主识别一个来源和一条可搜索的目录记录。一个提供商插件（provider）可以注册多个来源（venue） (可独立寻址的数据来源。宿主按来源 ID 和市场选择处理请求的接口。)，每个来源用自己的 `id` 区分。比如一个包可以同时提供股票和指数目录。

下面的 `demo` 只用于本地测试，返回固定的虚构标的。它没有历史行情，也不需要外部接口。接入真实数据前，请确认发布方、授权和接口用途。仓库新增来源采用数据发布方自己的官方渠道。

## 要改哪些文件

以 [<img class="package-icon" src="/blume-assets/content/_/9d6859a1a213ec40.svg" alt="" width="20" height="20" />`integrations/dsh-invest-provider-cninfo/`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-cninfo) 为宿主插件的结构示例。新插件使用独立的包名、构建配置和测试。

- dsh-invest-provider-demo/
  - package.json
  - cordis.patch.yml
  - src/
    - shared/
      - manifest.ts
    - index.ts
  - tests/
    - conformance.spec.ts

在 `package.json` 中将包名设为 `dsh-invest-provider-demo`，入口指向 `./lib/index.js`，通过 `dsh.bundle.patch` 指定 `cordis.patch.yml`。补丁中 `insert` 项的 `id` 和 `name` 都要与包名一致。

## 契约

在 `src/shared/manifest.ts` 中定义可独立测试的工厂。`markets` 描述能识别哪些标的，`facets` 列出实际实现的能力。这里的 `catalog` 用于搜索。仓库的契约检查还要求显式填写 `assetClass` 和 `marketType`。

先复制来源声明，再切换到注册入口。这个示例需要两个文件。

```ts src/shared/manifest.ts lineNumbers
import type { VenueManifest } from 'dsh-invest';

export function demoManifest(): VenueManifest {
  return {
    id: 'demo',
    assetClass: 'equity',
    marketType: 'stock',
    display: { zh: '示例目录', en: 'Demo catalog' },
    markets: [{
      family: 'stock',
      display: { zh: '示例股票', en: 'Demo stocks' },
      symbols: ['SAMPLE'],
    }],
    facets: {
      catalog: {
        caps: { names: true },
        async list() {
          return [{ ticker: 'SAMPLE', description: '示例股票' }];
        },
      },
    },
  };
}
```

```ts src/index.ts lineNumbers
import type { InvestHostCtx } from 'dsh-invest';
import { demoManifest } from './shared/manifest.ts';

export const name = 'dsh-invest-provider-demo';
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues([ // [!code highlight]
    { ...demoManifest(), plugin: name },
  ]), 'demo:venues');
}
```

宿主入口必须注入 `invest`。`provideVenues` 一次注册一批来源，返回的清理函数由 `ctx.effect` 管理。单独注册并需要运行时替换时可用 `provideVenue` 返回的句柄。其他选项见 [VenueManifest 字段](/provider-manifest-fields)。

## 失败与重试

- `invalid-manifest`　检查 ID、双语名称和市场。只有仅提供 `detail` 的来源可以写 `markets: []`。
- `capability-conflict`　核对同一来源里的市场键是否重复，以及能力声明是否超出了市场范围。
- `unsupported-feature`　检查能力名称和已安装核心版本。

某个成员注册失败时，宿主回滚这一批已经挂载的成员。修正声明后重新加载插件，无需对同一批声明循环重试。

## 验证

在示例包的 `tests/conformance.spec.ts` 添加以下用例。`describeVenue` 检查声明，最后一个用例确认目录实际返回了预期代码。

```ts tests/conformance.spec.ts
import { expect, it } from 'vitest';
import { describeVenue } from 'dsh-invest/testing';
import { demoManifest } from '../src/shared/manifest.ts';

const manifest = demoManifest();
for (const check of describeVenue(manifest)) it(check.name, check.run);

it('lists SAMPLE without network access', async () => {
  const rows = await manifest.facets.catalog!.list('stock', {
    fetchJson: async () => { throw new Error('unexpected request'); },
  });
  expect(rows.map(row => row.ticker)).toEqual(['SAMPLE']);
});
```

如果还没有创建自己的包，先用仓库现有的详情源验证同一套检查。

```bash
pnpm --filter dsh-invest-provider-cninfo exec vitest run tests/conformance.spec.ts tests/index.spec.ts
```

在自己的包目录里运行 `pnpm exec vitest run tests/conformance.spec.ts`。安装后，通过 `GET /dsh-invest/provider-status` 检查来源归属，再从标的搜索查找 `SAMPLE`。目录能搜到代码后，再接[历史 K 线](/provider-catalog-history)。

**查看界面示例 · 提供商配置表单，只有提供配置功能的插件才会出现**

![提供商配置表单，只有提供配置功能的插件才会出现](/blume-assets/content/content/_screenshots/08-provider-manifest.png)
