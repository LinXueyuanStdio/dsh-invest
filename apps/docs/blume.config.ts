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
      { label: "开始使用", items: ["/", "/workspace", "/faq"] },
      { label: "看盘与研究", items: ["/data-sources", "/venues", "/watchlist", "/charts"] },
      { label: "提醒与交易", items: ["/automation", "/trading"] },
      { label: "数据与隐私", items: ["/privacy", "/compliance"] },
      { label: "开发插件", items: ["/extend", "/page-tabs", "/chart-provider", "/data-flow"] },
      {
        label: "接入数据源",
        items: [
          "/provider-manifest",
          "/provider-catalog-history",
          "/provider-snapshot-detail",
          "/provider-streams",
          "/provider-lake",
          "/provider-execution",
        ],
      },
      { label: "测试与发布", items: ["/testing", "/publishing"] },
      { label: "接口参考", items: ["/provider-manifest-fields", "/actions", "/http-routes", "/config"] },
    ],
  },
  deployment: {
    site: origin,
    base,
  },
});
