import { defineConfig } from "blume";

const base = process.env.DOCS_BASE ?? "/dsh-invest";
const site = (process.env.DOCS_SITE ?? "https://LinXueyuanStdio.github.io/dsh-invest").replace(/\/$/, "");
// Blume 把 base 拼在 site 之后；site 本身带项目路径时先剥掉，避免 /dsh-invest/dsh-invest。
const origin = base !== "/" && site.endsWith(base) ? site.slice(0, -base.length) : site;

export default defineConfig({
  title: "dsh-invest 文档",
  description: "在 DeepSeek Harness 中查看行情、管理自选、设置预警、回测策略，或开发自己的投资插件。",
  i18n: {
    defaultLocale: "zh",
    locales: [{ code: "zh", label: "简体中文" }],
    hideDefaultLocalePrefix: true,
  },
  logo: { image: "/icon.svg", text: "dsh-invest" },
  theme: {
    accent: { light: "#3855d7", dark: "#99adff" },
    background: { light: "#ffffff", dark: "#101422" },
  },
  seo: {
    og: {
      logo: "/icon.svg",
      palette: {
        accent: "#7dd3a0",
        background: "#0f172a",
        foreground: "#f8faff",
        muted: "#c2d0ee",
        border: "#344775",
      },
    },
  },
  github: { owner: "LinXueyuanStdio", repo: "dsh-invest", dir: "apps/docs" },
  footer: {
    links: [
      { label: "常见问题", href: "/faq" },
      { label: "反馈问题", href: "https://github.com/LinXueyuanStdio/dsh-invest/issues" },
      { label: "AI 阅读索引", href: "/llms.txt" },
    ],
  },
  search: {
    popular: [
      { href: "/", label: "安装工作台", icon: "download" },
      { href: "/data-sources", label: "排查行情缺失", icon: "database" },
      { href: "/watchlist", label: "按条件选股", icon: "list-filter" },
      { href: "/automation", label: "设置价格预警", icon: "bell" },
      { href: "/trading", label: "开始第一次回测", icon: "history" },
      { href: "/starters", label: "从模板创建插件", icon: "blocks" },
      { href: "/provider-manifest", label: "接入新数据源", icon: "plug" },
    ],
  },
  content: {
    root: "content",
  },
  navigation: {
    sidebar: [
      { label: "开始使用", icon: "rocket", items: ["/", "/workspace", "/packages", "/faq"] },
      { label: "看盘与研究", icon: "chart-candlestick", items: ["/data-sources", "/venues", "/watchlist", "/charts"] },
      { label: "提醒与交易", icon: "bell", items: ["/automation", "/trading"] },
      { label: "数据与隐私", icon: "shield-check", items: ["/privacy", "/compliance"] },
      { label: "开发插件", icon: "blocks", items: ["/extend", "/starters", "/page-tabs", "/chart-provider", "/data-flow"] },
      {
        label: "接入数据源",
        icon: "plug",
        items: [
          "/provider-manifest",
          "/provider-catalog-history",
          "/provider-snapshot-detail",
          "/provider-streams",
          "/provider-lake",
          "/provider-execution",
        ],
      },
      { label: "测试与发布", icon: "flask-conical", items: ["/testing", "/publishing"] },
      { label: "接口参考", icon: "book-open", items: ["/provider-manifest-fields", "/invest-action", "/actions", "/http-routes", "/config"] },
    ],
  },
  deployment: {
    site: origin,
    base,
  },
});
