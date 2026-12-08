import { defineConfig } from "blume";

const base = process.env.DOCS_BASE ?? "/dsh-invest";
const site = (process.env.DOCS_SITE ?? "https://LinXueyuanStdio.github.io/dsh-invest").replace(/\/$/, "");
// Blume 把 base 拼在 site 之后；site 本身带项目路径时先剥掉，避免 /dsh-invest/dsh-invest。
const origin = base !== "/" && site.endsWith(base) ? site.slice(0, -base.length) : site;

export default defineConfig({
  title: "dsh-invest 文档",
  description: "dsh-invest 的安装、使用、扩展与参考文档。",
  content: {
    root: "content",
  },
  navigation: {
    sidebar: [
      { label: "上手", items: ["/", "/data-sources"] },
      { label: "使用", items: ["/charts", "/watchlist", "/trading", "/faq"] },
      {
        label: "扩展",
        items: [
          "/extend",
          "/provider-manifest",
          "/provider-catalog-history",
          "/provider-snapshot-detail",
          "/provider-streams",
          "/provider-execution",
          "/provider-lake",
          "/chart-provider",
          "/page-tabs",
          "/testing",
          "/publishing",
        ],
      },
      {
        label: "契约",
        items: ["/venues", "/provider-manifest-fields", "/actions", "/http-routes", "/config"],
      },
      { label: "关于", items: ["/privacy", "/compliance"] },
    ],
  },
  deployment: {
    site: origin,
    base,
  },
});
