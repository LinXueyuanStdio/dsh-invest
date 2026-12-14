# Changelog

## 0.1.3 - 2026-12-14

- **xlsx 改为打进 `lib/index.js`**：SheetJS 0.20.3 从运行期依赖移到 devDependencies，
  发布清单里不再有 URL 子依赖 —— pnpm 11 默认会拒绝它（`ERR_PNPM_EXOTIC_SUBDEP`），
  导致本包随 workbench 从 registry 安装时失败。

## 0.1.0

- 首个版本：东京证券交易所（JPX）的上市名录与日线。
- 目录来自官方「上場銘柄一覧」xlsx（免 Key）；日线来自 J-Quants（需要 `JQUANTS_API_KEY`，免费档延迟 12 周）。
- 上游读按 12.5 秒摊平，429 折成 `rate-limited`。
