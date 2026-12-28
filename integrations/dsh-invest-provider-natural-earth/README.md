<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-natural-earth/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-natural-earth</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-natural-earth"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-natural-earth?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-natural-earth/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

Natural Earth 的全球国界简化面：一条 dataset `natural-earth:countries`，供地球与国家地图按
World Bank 的 ISO3 国家代码着色。发布方是 Natural Earth，数据为 public domain；本包不下载
原始文件，只分发一份精简后的静态边界（保留 177 个国家 / 地区的轮廓，坐标保留两位小数）。

## Dataset

`natural-earth:countries` 没有参数，载荷形状：

```json
{
  "attribution": {
    "name": "Natural Earth",
    "url": "https://www.naturalearthdata.com/",
    "license": "Public Domain"
  },
  "countries": [
    {
      "id": "CHN",
      "iso2": "CN",
      "name": "China",
      "nameZh": "中国",
      "continent": "Asia",
      "subregion": "Eastern Asia",
      "labelRank": 2,
      "label": [103.819499, 35.000003],
      "geometry": { "type": "MultiPolygon", "coordinates": [] }
    }
  ]
}
```

- `id` 优先取 Natural Earth 的 World Bank 代码，其次 ISO3，最后 `ADM0_A3`；Kosovo 对齐为
  World Bank 的 `XKX`。没有 World Bank 对应经济体的区域（如 Antarctica、French Southern
  and Antarctic Lands、Somaliland）仍保留在边界目录里，但对着色时没有数据。
- 边界为 1:110m 比例尺，适合全球视图；不要拿它做精确的领土或海洋划界。
- `label` 是地图上的标注中心 `[经度, 纬度]`；`labelRank` 越小越优先显示。
- 载荷约 140 KiB，低于 dataset 的 512 KiB 上限。

## 注册

```ts
ctx.invest.provideDatasets(
  [{ ...naturalEarthCountriesDataset, plugin: 'dsh-invest-provider-natural-earth' }],
  'natural-earth:datasets',
);
```

## 数据来源与署名

Natural Earth 1:110m Admin 0 Countries：<https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/>。
上游仓库：<https://github.com/nvkelso/natural-earth-vector>。数据为 public domain；本包保留
Natural Earth 的名称与来源，生成的精简边界属于对原始数据的修改。

## 重新生成边界

```bash
pnpm --filter dsh-invest-provider-natural-earth run build:geometry
```

脚本读取仓库本地的 `ne_110m_admin_0_countries.geojson`（也可以通过
`NATURAL_EARTH_GEOJSON` 指定路径），输出 `src/shared/countries.generated.ts`。
