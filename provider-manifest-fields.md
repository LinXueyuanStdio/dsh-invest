---
title: VenueManifest 字段
description: 查阅 VenueManifest 的必填项和可选字段，核对来源标识、市场键、默认标的、资产类别和能力声明，了解仓库契约测试的额外要求。
---

{/* 由 scripts/gen-reference.mjs 生成，不要手改 */}

在提供商的注册入口构造 `VenueManifest`。最小实例见[注册数据源](/provider-manifest)，各来源已实现的能力见[数据源清单](/venues)。

下表按 TypeScript 接口区分必填和可选字段。仓库的 `describeVenue` 测试还要求提供商显式声明 `assetClass` 和 `marketType`。

## 必填字段

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `id` | `VenueId` | 来源的唯一标识，用于标的解析与路由。 |
| `display` | `LocalizedText` | 界面显示名称，zh 和 en 均须非空。 |
| `markets` | `readonly MarketDecl[]` | 市场键不能重复。仅提供 detail 时允许空数组。 |
| `facets` | `Facets` | 该来源实现的能力及其处理函数。 |

## 可选字段

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `plugin` | `string` | 提供该来源的 npm 包名，用于插件页和 provider-status 的归属统计。 |
| `description` | `LocalizedText` | 中英文来源简介。 |
| `icon` | `PluginIcon` | 来源图标。 |
| `links` | `readonly PluginLink[]` | 与来源相关的链接，如官网和文档。 |
| `symbolIcon` | `string` | 标的图标 URL 模板，占位符 `{ticker}` / `{base}`；缺省无图标。 |
| `requiresApiKey` | `boolean` | 这条源是否需要宿主按工作区注入凭据（`HistoryQuery.credentials`）。 |
| `assetClass` | `'crypto' \| 'equity' \| 'etf' \| 'fund' \| 'index' \| 'bond' \| 'convertible' \| 'future' \| 'option' \| 'fx' \| 'macro' \| 'prediction'` | 用于展示和筛选的资产类别，与 markets 中的市场分类分开。 |
| `marketType` | `'spot' \| 'perp' \| 'future' \| 'option' \| 'stock' \| 'fx'` | 展示用的市场类型，具体可用市场由 markets 声明。 |
| `order` | `number` | 来源排序值。 |
| `dynamicScreen` | `boolean` | 标识该来源是否支持动态选股。 |
| `defaultInstrument` | `DefaultInstrument` | 该来源的默认标的。 |
| `aliases` | `readonly string[]` | 该来源可识别的其他名称。 |
| `defaultMarket` | `MarketKey` | 未限定市场时用哪个市场解析 `VENUE:TICKER`；缺省 = 唯一匹配（多匹配则 bad-args）。 |

## 选择能力

`facets` 的键决定宿主能调用哪些方法。按需实现[目录和历史](/provider-catalog-history)、[快照、报价与详情](/provider-snapshot-detail)、[实时订阅](/provider-streams)、[历史回填](/provider-lake)或[交易执行](/provider-execution)。

**插件页可以核对提供包和组件。**

![插件页可以核对提供包和组件。](/blume-assets/content/content/_screenshots/19-provider-manifest-fields.png)
