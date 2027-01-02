import fs from 'node:fs';
import path from 'node:path';

// 每个 spec 只属于一个套件。needs 是运行前提，env 是该套件的宿主配置。
// 所有套件独立 HOME、工作区与 Intent。缓存按允许复用的数据量从少到多排列。
const modes = ['cold', 'fresh-lake', 'shared-data'];
export const SUITES = [
  // apps/ —— 独立应用
  { path: "e2e/apps/dsh-invest-app-industry-chain", cache: "shared-data" },
  { path: "e2e/apps/dsh-invest-app-world", cache: "shared-data" },

  // packages/ —— 页面插件与核心面
  { path: "e2e/packages/watchlist", cache: "shared-data" },
  // 订阅平面的传输层判据:一页一条 /dsh-invest/mux、自选不再轮询报价。
  { path: "e2e/packages/core/mux", cache: "shared-data", env: { DSH_E2E_SCRIPTED_MODEL: "1" } },
  // 资产页:交易页建一条 paper Executor Session,再回投资导航组点「资产」;不依赖公网行情。
  { path: "e2e/packages/asset", cache: "shared-data" },
  // 行情页:消费 sina/tencent/eastmoney 的 dataset;不要求九个分区全绿。
  { path: "e2e/packages/market", cache: "shared-data" },
  { path: "e2e/packages/valuation", cache: "cold" },
  { path: "e2e/packages/calendar", cache: "shared-data" },
  { path: "e2e/packages/chart", cache: "shared-data" },
  // 交易故事里的 agent 那条走**脚本化模型**：只替换模型那一层，
  // 工具与订单门都是真的，因此不需要真实模型凭据。
  { path: "e2e/packages/executor-session", cache: "fresh-lake", env: { DSH_E2E_SCRIPTED_MODEL: "1" } },
  // 会话面板的空态分区:单独一套，保证工作区从空开始。
  { path: "e2e/packages/session-panel", cache: "shared-data", env: { DSH_E2E_SCRIPTED_MODEL: "1" } },
  // 页面级 tab 的故事：标的详情以 page.route 注入为主，不需要凭据。
  { path: "e2e/packages/stock-detail", cache: "shared-data" },
  // 合并推送：起一个只数 CONNECT 的本地代理，证明宿主只挂一条上游连接。
  { path: "e2e/packages/core/stream", cache: "shared-data" },
  // 核心插件详情页:通用/回放/代理分组、外部链接与应用内浏览器。
  { path: "e2e/packages/core/ui", cache: "shared-data" },
  // 下载链路的全形状：代表执行器的 1 年 / 全史 / 6 个月 / 多周期 / 多标的。
  // 默认矩阵只用 binance 公网 + ccxt mock 两个市场；DSH_E2E_DOWNLOAD_MARKETS 可扩。
  { path: "e2e/packages/download", cache: "fresh-lake" },
  // 首页:发现页卡片网格/详情栈/布局/搜索,与首次引导。
  { path: "e2e/packages/home", cache: "shared-data" },
  // 「我的」收口页与二级页:页头统一、深色底色、390px 窄屏。
  { path: "e2e/packages/me", cache: "shared-data" },
  // 自动化任务:发车板 → 详情页(执行历史)→ 编辑器;深色与 390px。
  { path: "e2e/packages/schedule", cache: "shared-data" },

  // integrations/ —— 每个 provider 一个文件夹、一个套件
  { path: "e2e/integrations/dsh-invest-provider-alpaca", cache: "shared-data", needs: ["APCA_API_KEY_ID", "APCA_API_SECRET_KEY"] },
  { path: "e2e/integrations/dsh-invest-provider-binance", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-ccxt", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-eastmoney", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-finnhub", cache: "shared-data", needs: ["FINNHUB_API_KEY"] },
  { path: "e2e/integrations/dsh-invest-provider-fmp", cache: "shared-data", needs: ["FMP_API_KEY"] },
  { path: "e2e/integrations/dsh-invest-provider-futu", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-infoway", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-kalshi", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-longbridge", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-massive", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-ths", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-polygon", cache: "shared-data", needs: ["POLYGON_API_KEY"] },
  { path: "e2e/integrations/dsh-invest-provider-polymarket", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-sse", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-szse", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-tdx", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-tencent-finance", cache: "shared-data" },
  { path: "e2e/integrations/dsh-invest-provider-tiingo", cache: "shared-data", needs: ["TIINGO_API_KEY"] },
  { path: "e2e/integrations/dsh-invest-provider-tushare", cache: "shared-data", needs: ["TUSHARE_TOKEN", "TUSHARE_E2E"] },
  { path: "e2e/integrations/dsh-invest-provider-twelvedata", cache: "shared-data", needs: ["TWELVEDATA_API_KEY"] },
  { path: "e2e/integrations/dsh-invest-provider-yahoo", cache: "shared-data" },

  // 跨包用户路径与文档配图
  { path: "e2e/journey/onboarding", cache: "cold" },
  { path: "e2e/journey/domestic", cache: "shared-data" },
  // 新用户路径:装包后的入口 → 首跑 → 看盘 → 自选 → 建策略 → 纸面盘 → 复盘。
  { path: "e2e/journey/workbench", cache: "shared-data", env: { DSH_E2E_SCRIPTED_MODEL: "1" } },
  // 递归自我改进闭环:Token Plan 登录 → 连接交易所 → 实盘会话 → Agent 联建/切模型/下单平仓 → 收益 → 续费。
  // Token Plan 与 ccxt 都是本地替身(见 e2e/fixtures),agent 的模型请求也发到替身。
  { path: "e2e/rsi", cache: "shared-data" },
  // 资源账单:启动 → 打开投资 tab 的 CPU/堆/DOM/网络,不设耗时阈值。
  { path: "e2e/performance", cache: "cold", env: { DSH_E2E_SCRIPTED_MODEL: "1" } },
  // 文档配图：每个 md 一条，本地批跑只写报告。
  { path: "e2e/docs", cache: "shared-data" },

  // 各安装方式需要独立的宿主和 profile。
  { path: "e2e/install/core", cache: "cold", env: { DSH_E2E_INSTALL: "core" } },
  { path: "e2e/install/upgrade", cache: "cold", env: { DSH_E2E_INSTALL: "versioned" } },
  { path: "e2e/install/platform", cache: "cold", env: { DSH_E2E_INSTALL: "local" } },
  { path: "e2e/install/mirror", cache: "cold", env: { DSH_E2E_INSTALL: "mirror" } },
];
export const suiteIdOf = (path) => path.replace(/^e2e\//, "").replaceAll("/", "-");
export const groupOf = (path) => path.split("/")[1];
export const ALL_IDS = SUITES.map((one) => suiteIdOf(one.path));
export const ALL_GROUPS = [...new Set(SUITES.map((one) => groupOf(one.path)))];

// Longbridge 有两条凭据路径：OAuth（token + client id）或 Legacy（access token）。
// 任意一条齐了就认为这个套件能跑。
const hasLongbridgeCredentials = (env) => {
  const filled = (name) => Boolean(env[name]?.trim());
  return (filled("LONGBRIDGE_OAUTH_TOKEN") && filled("LONGBRIDGE_CLIENT_ID")) || filled("LONGBRIDGE_ACCESS_TOKEN");
};
export const missingOf = (suite, env = process.env) => {
  if (suite.path.endsWith("/dsh-invest-provider-longbridge")) {
    return hasLongbridgeCredentials(env) ? [] : ["LONGBRIDGE_OAUTH_TOKEN+CLIENT_ID | LONGBRIDGE_ACCESS_TOKEN"];
  }
  return (suite.needs ?? []).filter((name) => name === "TUSHARE_E2E" ? env[name] !== "1" : !env[name]?.trim());
};

// 多个路径取最严格策略。未登记、正则或裸跑无法证明安全，一律冷启动。
export function cacheMode(paths) {
  if (!paths.length) return 'cold';
  let rank = modes.length - 1;
  for (const target of paths) {
    const matches = SUITES.filter(({ path }) =>
      target === path || target.startsWith(path + '/') || path.startsWith(target + '/'));
    if (!matches.length) return 'cold';
    for (const suite of matches) rank = Math.min(rank, modes.indexOf(suite.cache));
  }
  return modes[rank] ?? 'cold';
}

export function validateSuites() {
  if (new Set(ALL_IDS).size !== SUITES.length || SUITES.some(suite => !modes.includes(suite.cache))) {
    throw new Error('套件 ID 重复或缺少有效的缓存策略');
  }
  const specFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".spec.ts")) specFiles.push(full.split(path.sep).join("/"));
    }
  };
  walk("e2e");
  const missingDir = SUITES.filter((one) => !fs.existsSync(one.path));
  const emptySuite = SUITES.filter((one) => !specFiles.some((file) => file.startsWith(`${one.path}/`)));
  const covering = (file) => SUITES.filter((one) => file.startsWith(`${one.path}/`));
  const unregistered = specFiles.filter((file) => covering(file).length === 0);
  const duplicated = specFiles.filter((file) => covering(file).length > 1);
  if (missingDir.length > 0 || emptySuite.length > 0 || unregistered.length > 0 || duplicated.length > 0) {
    if (missingDir.length > 0) console.error(`清单里的套件没有对应目录: ${missingDir.map((one) => one.path).join(", ")}`);
    if (emptySuite.length > 0) console.error(`清单里的套件没有 *.spec.ts: ${emptySuite.map((one) => suiteIdOf(one.path)).join(", ")}`);
    if (unregistered.length > 0) console.error(`e2e/ 下有未登记的 spec: ${unregistered.join(", ")} —— 加进 scripts/e2e/suites.mjs`);
    if (duplicated.length > 0) console.error(`这些 spec 被多个套件的 path 同时覆盖: ${duplicated.join(", ")}`);
    throw new Error("请修正套件清单");
  }
  return specFiles;
}

export function selectSuites(selection = '') {
  const requested = selection.trim();
  const tokens = requested === "" || requested === "all"
    ? ["all"]
    : requested.split(/[,\s]+/u).map((one) => one.trim()).filter(Boolean);
  const ids = [];
  const unknown = [];
  for (const token of tokens) {
    if (token === "all") {
      for (const id of ALL_IDS) if (!ids.includes(id)) ids.push(id);
      continue;
    }
    const byId = ALL_IDS.filter((id) => id === token);
    const byGroup = SUITES.filter((one) => groupOf(one.path) === token).map((one) => suiteIdOf(one.path));
    if (byId.length === 0 && byGroup.length === 0) {
      unknown.push(token);
      continue;
    }
    for (const id of [...byId, ...byGroup]) if (!ids.includes(id)) ids.push(id);
  }
  if (unknown.length > 0) {
    throw new Error(`不认识的套件或分组: ${unknown.join(", ")}。可用分组: ${ALL_GROUPS.join(", ")}；可用套件: ${ALL_IDS.join(", ")}`);
  }
  if (!ids.length) throw new Error('未选择任何套件');
  return SUITES.filter(suite => ids.includes(suiteIdOf(suite.path)));
}
