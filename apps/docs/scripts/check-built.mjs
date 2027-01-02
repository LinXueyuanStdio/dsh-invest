// 在构建产物上检查读者实际使用的搜索索引、网页和 Markdown 镜像。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

const dist = new URL("../dist/", import.meta.url);
const read = (file) => readFileSync(new URL(file, dist), "utf8");
const pages = JSON.parse(read("blume-search.json"));
const routes = new Set(pages.map((page) => page.route));
assert.ok(routes.has("/"), "搜索索引缺少首页");
for (const { route, locale } of pages) {
  assert.equal(locale, "zh", route + " 未启用中文分词");
  const slug = route.slice(1) || "index";
  const html = read(route === "/" ? "index.html" : slug + "/index.html");
  assert.match(html, /<html\b[^>]*\blang="zh"/, route + " 缺少中文语言标记");
  assert.ok(!html.includes("Could not generate a type table"), route + " 类型表生成失败");
  assert.ok(!read(slug + ".md").includes("<AutoTypeTable"), route + " 的 Markdown 含未解析的类型表");
}
assert.ok(read("provider-catalog-history/index.html").includes("notCoveredStatus"), "HistoryCaps 字段未渲染");
assert.ok(read("charts.md").includes("chart.run_script"), "图表页缺少供 Agent 阅读的动作说明");
assert.ok(!read("charts/index.html").includes("chart.run_script"), "图表动作说明不应出现在操作指南中");

// 折叠条目需要保留网页锚点，Markdown 镜像也要能直接复制调用与 schema。
const reference = readFileSync(new URL("../content/actions.mdx", import.meta.url), "utf8");
const actionIds = (source) => [...source.matchAll(/\bid="(action-[^"]+)"/gu)].map((match) => match[1]);
const ids = actionIds(reference);
assert.ok(ids.length > 0 && new Set(ids).size === ids.length, "动作锚点缺失或重复");
assert.deepEqual(actionIds(read("actions/index.html")), ids, "网页缺少动作条目");
const blocks = (source) => [...source.matchAll(/^```(?:json|text)\r?\n([\s\S]*?)^```/gmu)].map((match) => JSON.parse(match[1]));
assert.deepEqual(blocks(read("actions.md")), blocks(reference), "Markdown 中的调用或 schema 与参考页不符");

// 同一个包可提供多条来源。逐行核对链接及实际发布的 SVG，兼容根路径和项目子路径部署。
const repo = "https://github.com/LinXueyuanStdio/dsh-invest";
for (const slug of ["packages", "venues"]) {
  const html = read(slug + "/index.html");
  const markdown = read(slug + ".md");
  const rows = [...html.matchAll(/<tr>\s*<td>([\s\S]*?)<\/tr>/gu)];
  assert.ok(rows.length > 0, slug + " 缺少包列表");
  for (const [, row] of rows) {
    const directory = row.match(/href="[^"]+\/tree\/main\/([^"]+)"/u)?.[1];
    assert.ok(directory && row.includes(`href="${repo}/tree/main/${directory}"`), slug + " 缺少源码链接");
    const root = new URL("../../../" + directory + "/", import.meta.url);
    const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
    const link = pkg.private ? `${repo}/blob/main/${directory}/package.json` : `https://www.npmjs.com/package/${pkg.name}`;
    assert.ok(row.includes(`href="${link}"`) && markdown.includes(link), pkg.name + " 包链接不匹配");
    const icon = row.match(/<img\b[^>]*src="[^"]*?\/(blume-assets\/content\/[^"]+\.svg)"/u)?.[1];
    assert.ok(icon && markdown.includes(icon), pkg.name + " 缺少本地图标");
    assert.equal(read(icon), readFileSync(new URL("icon.svg", root), "utf8"), pkg.name + " 图标不匹配");
  }
}

// Blume 以 TypeScript 源码导出搜索实现。Node 不自动剥离 node_modules
// 下的类型，加载时只处理 blume/search 下的模块，不引入另一套搜索逻辑。
const searchDir = new URL(".", import.meta.resolve("blume/search/orama-index.ts")).href;
const hook = registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith(searchDir) || !url.endsWith(".ts")) return nextLoad(url, context);
    const source = stripTypeScriptTypes(readFileSync(new URL(url), "utf8"));
    return { format: "module", source, shortCircuit: true };
  },
});
const { buildOramaIndex, queryOramaIndex } = await import("blume/search/orama-index.ts");
hook.deregister();

const db = await buildOramaIndex(pages, "zh");
const queries = [
  ["安装", "/"],
  ["包目录", "/packages"],
  ["行情", "/workspace"],
  ["数据源", "/data-sources"],
  ["K 线", "/charts"],
  ["K线图", "/charts"],
  ["图表", "/charts"],
  ["自选", "/watchlist"],
  ["选股", "/watchlist"],
  ["价格预警", "/automation"],
  ["回测", "/trading"],
  ["模拟盘", "/trading"],
  ["执行会话", "/trading"],
  ["备份", "/privacy"],
  ["VenueManifest", "/provider-manifest-fields"],
  ["invest_action", "/invest-action"],
  ["pinToSidebar", "/config"],
];
for (const [term, route] of queries) {
  const [first] = await queryOramaIndex(db, term, 100, { locale: "zh" });
  assert.equal(first?.route, route, "搜索首条结果不符，查询词为「" + term + "」");
}
console.log("check-built: %d 页、%d 个搜索词验证通过", routes.size, queries.length);
