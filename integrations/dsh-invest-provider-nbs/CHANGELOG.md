# Changelog

## 0.1.0

- 首个版本：dataset `nbs:pmi` —— 最新一期制造业 / 非制造业 / 综合 PMI 与大中小型企业分档。
- 上游是国家统计局「数据发布」栏目里的 HTML 文章，无鉴权、无 API。
- 第一页列表没有 PMI 时读 `index_1.html`；两页都没有才报 `upstream-error`。
- 正文的 `（ PMI ）为 49.4%` 会被标签切出空格：先删掉全部空白再匹配。
- 分档兼容统计局用过的三种版式；解析不到留 `null`，三个主指标缺失则报 `upstream-error`。
- 编码先严格 UTF-8、失败再 GBK；拿原始字节自己解。
