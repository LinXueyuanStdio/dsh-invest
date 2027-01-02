---
title: 从模板创建插件
description: 用 dsh-invest 编程技能自带的模板，在自己的项目里创建市场情绪应用、带日线的离线行情源或月度数据集。在本地构建、加载并验证插件，再用 AI 编程技能扩展功能。
search:
  keywords: [开发者入门, 二次开发, 脚手架, 应用模板, provider, dataset, Agent Skills, dsh-invest-skills, 独立插件]
---

选一个你想看到的结果。三个示例彼此独立，都无需交易账户或私人密钥。

| 想做什么 | 使用哪个模板 | 验证结果 |
| --- | --- | --- |
| 用已有数据做一页看板 | [应用](/starters#app) `app` | 打开「市场情绪」，切换指数的时间范围 |
| 给工作台添加可搜索的标的 | [行情源](/starters#provider) `provider` | 搜索 `DEMO:SAMPLE`，查看模拟日线 |
| 接入没有证券代码的统计序列 | [数据集](/starters#dataset) `dataset` | 查询 `macro:sample`，读到三个月的示例数据 |

## 准备本地环境

在自己的项目目录安装 [dsh-invest Agent Skills](https://github.com/LinXueyuanStdio/dsh-invest-skills)。每份技能都自带模板、生成脚本和参考资料，无需 Fork 或克隆工作台。下面用 Node.js 24 和 pnpm 11.8.0。开发应用选第一条，行情源和数据集选第二条。

```sh
npx skills add LinXueyuanStdio/dsh-invest-skills --skill writing-dsh-invest-app
npx skills add LinXueyuanStdio/dsh-invest-skills --skill writing-dsh-invest-provider
```

安装后，可以直接告诉编程助手「用 writing-dsh-invest-app 创建 sentiment 应用并跑通本地检查」。手动创建时，以下命令以技能安装在 `.agents/skills` 为例。其他位置请将路径换成对应 `SKILL.md` 所在目录。

在主仓库中贡献插件时，另见[工作区创建命令](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/templates/README.md)。

先在测试环境[安装工作台](/)。命令以 Web 版的 `web` 配置为例。如果用了其他配置，请把 `web` 换成运行工作台的配置名。桌面版使用自己的插件列表，在应用内添加构建后的包目录。

每个示例都从安装技能的项目目录开始。创建后进入生成的插件目录，执行 `pnpm install` 和 `pnpm run check:all`，检查构建、类型、行为和打包内容。**检查通过后**，在同一插件目录添加本地包。试下一个示例前用 `cd ..` 返回项目目录。

创建命令最后的短名会进入包名。请使用 1 到 32 个字符，以小写字母开头，后续可用小写字母和数字，单词之间可用单个连字符。行情源和数据集共用 `dsh-invest-provider-` 前缀，给它们取不同的名字。改用其他短名时，同步替换命令里的包名和路径。已有目录不会被覆盖，继续修改时直接编辑生成的文件。

## 用应用模板做市场情绪看板 [#app]

1. **创建应用并检查安装包**

    ```bash
    node .agents/skills/writing-dsh-invest-app/scripts/create.mjs app sentiment
    cd dsh-invest-app-sentiment
    pnpm install
    pnpm run check:all
    ```

    在 `dsh-invest-app-sentiment/` 中，`src/index.ts` 把场景 `sentiment:sentiment` 绑定到 [Alternative.me](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-alternative-me) 的 `alternative-me:fear-greed` 数据集。`src/client/index.tsx` 在工作台导航栏注册页面。

2. **加载页面，切换时间范围**

    ```bash
    dsh plugin --profile web add .
    ```

    重启 DSH 并刷新浏览器，打开 **投资 → 市场情绪**。这个示例使用工作台内置的公开数据源，首次读取需要联网。核对指数值、分类和 UTC 日期。从 **7 日** 切到 **90 日**，检查走势和区间高低值是否随窗口更新。

    ![市场情绪应用的最新读数、时间范围和历史走势](/blume-assets/content/content/_screenshots/25-starters.png)

    在同一页面比较不同时段的加密恐慌贪婪指数。

    有页面却没有读数时，先确认 Alternative.me 插件已启用，再[排查数据源与网络](/data-sources#troubleshoot)。读数为零与缺少数据是两种状态。

3. **增加一个区间统计**

    在 `src/client/page.tsx` 中用当前窗口的首尾两个读数计算变化点数。只有一个读数时显示数据不足。检查 `src/client/use-sentiment.ts` 如何通过 `invest.data.scene` 订阅和释放数据。增加这项统计只需复用当前序列，无需发起新请求。

    重跑本包的 `check:all` 并刷新页面。要继续做国家详情页，可以跟读[世界应用](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-world)的 `world:snapshot` 和[页面栈](/page-tabs)。需要组合多种数据时，参考[产业链应用](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-app-industry-chain)的 `chain:members`。

## 用行情源模板添加可搜索的标的 [#provider]

`SAMPLE` 是虚构股票。目录、报价和日线均由模板在本地生成，仅供开发验证。

1. **创建并检查行情源**

    ```bash
    node .agents/skills/writing-dsh-invest-provider/scripts/create.mjs provider demo
    cd dsh-invest-provider-demo
    pnpm install
    pnpm run check:all
    ```

    打开 `dsh-invest-provider-demo/src/shared/manifest.ts`，找到来源 ID、可用市场和示例代码。对照 `tests/conformance.spec.ts` 检查声明，再看 `tests/index.spec.ts` 如何验证返回的数据。

    行情源的短名含有连字符时，包名保留连字符，来源 ID 使用下划线。例如 `my-demo` 的包名是 `dsh-invest-provider-my-demo`，搜索时输入 `MY_DEMO:SAMPLE`。

2. **搜索标的并核对日线**

    ```bash
    dsh plugin --profile web add .
    ```

    重启 DSH 并刷新浏览器。在 **投资 → 图表** 搜索 `SAMPLE`，选择 `demo` 来源（完整代码 `DEMO:SAMPLE`），切到不复权日线。确认能看到多根 K 线，移动光标核对相邻两天的价格。示例中后一天的开盘价等于前一天的收盘价。找不到代码时，先按[目录注册步骤](/provider-manifest)检查来源归属和搜索结果。

3. **添加第二个代码**

    在同一份声明中，把 `SAMPLE2` 加入 `symbols` 和 `catalog.list` 的返回值，更新静态目录版本 `staticRevision`。让报价和历史查询都能识别第二个代码，并给它一组不同的价格。为两个代码分别补测试，确认切换后不会沿用上一个代码的结果。重跑本包检查，重启 DSH 后再次搜索。

    接入实际数据时，先核对数据发布方的官方渠道、授权、配额与时间单位，再按[目录与历史行情](/provider-catalog-history)和[报价与详情](/provider-snapshot-detail)逐项替换样例。完整实现可参考[腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance)。

## 用数据集模板查询月度序列 [#dataset]

1. **创建并检查数据集**

    ```bash
    node .agents/skills/writing-dsh-invest-provider/scripts/create.mjs dataset macro
    cd dsh-invest-provider-macro
    pnpm install
    pnpm run check:all
    ```

    `dsh-invest-provider-macro/src/index.ts` 注册 `macro:sample`。`src/host/dataset.ts` 用本地示例值返回按月份升序排列的序列。它只给宿主提供数据，安装后不会增加导航入口。

2. **在宿主上读取三个月的数据**

    ```bash
    dsh plugin --profile web add .
    ```

    重启 DSH。在运行服务的机器上打开已登录的 DSH Web 页面，从该页面的浏览器开发者工具控制台查询[诊断路由](/http-routes)。下面的请求只读取当前服务的数据，无需手工填写令牌。

    ```js
    await fetch('/dsh-invest/datasets/macro%3Asample?params=' +
      encodeURIComponent(JSON.stringify({ limit: 3 }))).then(response => response.json())
    ```

    预期 `ok` 为 `true`，`data.unit` 为 `points`，`data.rows` 中 2025 年 10、11、12 月的数值依次为 110、111、112。把 `limit` 改为 1，应该只得到最后一个月。参数范围为 1 至 12 的整数，省略时取 3。

    查不到数据集时，先在本机请求 `GET /dsh-invest/datasets`，确认当前服务注册了 `macro:sample`。若返回 401 或 403，请检查是否使用本机回环地址访问 DSH 并已登录。

3. **把月度数据放上页面**

    在应用宿主端为月度序列声明场景，校验 `unit`、`rows` 和每行的 `month`、`value`，再将场景绑定到 `macro:sample`。页面按月份展示点数，切换窗口时传新的 `limit`。即使只有一个来源，页面也通过[场景订阅](/data-flow)读取数据。要接入实际宏观指标，可参考 [World Bank](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-worldbank)。

## 用 AI 编程技能扩展插件 [#skills]

用支持 Agent Skills 的编程助手打开安装技能的项目目录。[应用技能](https://github.com/LinXueyuanStdio/dsh-invest-skills/tree/main/skills/writing-dsh-invest-app)负责页面和订阅，[提供商技能](https://github.com/LinXueyuanStdio/dsh-invest-skills/tree/main/skills/writing-dsh-invest-provider)负责行情、数据集和外部接口。助手无法自动发现技能时，可以直接让它读取相应目录的 `SKILL.md`。

已创建市场情绪应用和月度数据集后，可以让助手在现有页面增加独立的月度数据区，并验证两个数据源互不影响。

**复制到编程助手，将月度示例接入已有应用**

> 请读取 writing-dsh-invest-app 和 writing-dsh-invest-provider 技能。在 dsh-invest-app-sentiment 内新增月度统计，绑定已有的 macro:sample，通过场景订阅展示最近三个月的月份、数值和单位。区分示例数据和真实指数，保留原来的情绪走势。月度来源不可用时，情绪指数仍应可用。补齐中英文文案、窄屏布局和卸载清理。运行受影响的测试，给出本地加载和验证步骤。

## 完成第一次修改后

重新构建后，浏览器端改动刷新页面即可，宿主端改动还需要重启 DSH。验证插件停用后，新增入口或数据来源消失，重新启用时只注册一次。

生成的包默认是私有包，可以一直在本地使用。准备分享前，先完成[测试与验收](/testing)，再按[发布说明](/publishing)区分独立分发和仓库发布。
