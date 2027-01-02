// 只允许明确的前置条件。矩阵 needs、脚本模型及运行中的服务错误均不能在这里豁免。
const optional = new Map();
function allow(files, reason, variable, category = '可选开关') {
  for (const file of files) optional.set(file + '.spec.ts', { reason, variable, category });
}

allow(['integrations/dsh-invest-provider-ccxt/data/04-real-ccxt'],
  'set DSH_E2E_REAL_CCXT=1 to hit real exchanges', 'DSH_E2E_REAL_CCXT');
allow(['integrations/dsh-invest-provider-finnhub/data/22-finnhub-premium'],
  '需要 FINNHUB_PREMIUM=1', 'FINNHUB_PREMIUM');
allow(['packages/chart/15-prediction-live'],
  '需要 DSH_E2E_LIVE_POLYMARKET=1 才访问真实 Gamma / CLOB', 'DSH_E2E_LIVE_POLYMARKET');
allow(['packages/executor-session/33-ashare-real-data'], '真实行情 e2e 需 DSH_E2E_REAL_DATA=1', 'DSH_E2E_REAL_DATA');
allow(['packages/market/12-live-supply', 'packages/market/18-global-insights'],
  '需要 DSH_E2E_MARKET_LIVE=1', 'DSH_E2E_MARKET_LIVE');
allow(['packages/market/14-activity'], '设置 DSH_E2E_ACTIVITY_DAY 为预期交易日 YYYY-MM-DD', 'DSH_E2E_ACTIVITY_DAY');
allow(['packages/market/16-a-share-signals'], '需要 DSH_E2E_SIGNAL_LIVE=1', 'DSH_E2E_SIGNAL_LIVE');
allow(['packages/market/13-offline-supply'], '仅隔离的离线行情宿主提供这组东财响应', 'DSH_E2E_MARKET_OFFLINE');
allow(['07-real-provider', '13-crypto-info', '14-binance-live'].map(name => 'packages/stock-detail/' + name),
  '需要 DSH_E2E_REAL_DETAIL=1 与公网', 'DSH_E2E_REAL_DETAIL');
allow(['packages/home/16-news-live'], '需要访问两家公开 RSS', 'DSH_E2E_REAL_DETAIL');
allow(['packages/watchlist/12-dynamic-model-cycle', 'packages/watchlist/13-dynamic-prompt-cases'],
  '需要真实模型凭据;设置 DSH_E2E_REAL_MODEL=1', 'DSH_E2E_REAL_MODEL');
allow(['packages/watchlist/14-dynamic-web-tools'], '需要真实模型与 web 凭据;设置 DSH_E2E_REAL_MODEL=1', 'DSH_E2E_REAL_MODEL');
allow(['integrations/dsh-invest-provider-massive/data/23-massive'], '需要 MASSIVE_API_KEY', 'MASSIVE_API_KEY', '可选凭据');
allow(['01-ths', '02-research', '03-period-returns'].map(name => 'integrations/dsh-invest-provider-ths/ui/' + name),
  '需要 HITHINK_FINANCE_API_KEY', 'HITHINK_FINANCE_API_KEY', '可选凭据');
allow(['packages/home/10-scene-second-sources'], '同花顺官方涨停池需要 API Key', 'HITHINK_FINANCE_API_KEY', '可选凭据');
allow(['packages/executor-session/09-exchange-key'],
  'set DSH_E2E_BINANCE_KEY_FILE to a Binance credentials json', 'DSH_E2E_BINANCE_KEY_FILE', '可选凭据');
allow(['docs/25-starters'], '先生成并构建三个示例包，再单独运行此文件', 'DSH_E2E_STARTERS_LOADED');

function classify({ file, title, skipReason, attempts, errors }, env) {
  if (!attempts) return '未执行';
  if (attempts !== 1 || errors.length) return '执行异常后跳过';
  if (!skipReason?.trim()) return '未说明';
  if (file === 'install/platform/02-windows-paths.win.spec.ts' && ['linux', 'macos'].includes(env.E2E_PLATFORM)
    && skipReason === '只在 Windows 上验证盘符路径') return '平台不适用';
  const rule = optional.get(file);
  if (rule?.reason === skipReason) {
    if (file === 'packages/home/10-scene-second-sources.spec.ts' && !title.endsWith('← ths:api-limit-up')) {
      return '未列入白名单';
    }
    const value = env[rule.variable]?.trim();
    if (rule.category === '可选凭据' ? !value : value !== '1') return rule.category;
    return '已配置却跳过';
  }
  if (/公开服务不可达|HTTP\s*\d{3}|upstream-error|rate-limited|已提供重试|可重试|权限不足|额度不足|Gamma 没有返回|腾讯(日线|目录)没有/.test(skipReason)) return '上游异常';
  if (/凭据|API_KEY|TOKEN|SECRET_KEY/.test(skipReason)) return '缺少必需凭据';
  return '未列入白名单';
}

export function emptyCounts() {
  return { total: 0, passed: 0, restricted: 0, failed: 0, skipped: 0, flaky: 0 };
}

export function evaluate(summary, env = process.env) {
  const issues = [];
  const skipped = [];
  const counts = emptyCounts();
  if (!Array.isArray(summary?.tests) || !Array.isArray(summary.errors) || !summary.tests.every(t =>
    typeof t?.title === 'string' && typeof t.file === 'string' && Array.isArray(t.titlePath)
    && (t.skipReason === undefined || typeof t.skipReason === 'string')
    && Array.isArray(t.errors) && t.errors.every(error => typeof error === 'string')
    && Number.isInteger(t.attempts) && t.attempts >= 0
    && (t.restrictions === undefined || (Array.isArray(t.restrictions) && t.restrictions.every(r => typeof r === 'string')))
    && ['passed', 'restricted', 'failed', 'skipped', 'flaky'].includes(t.outcome))) {
    return { issues: ['Playwright 结果缺失或格式无效'], skipped, invalid: true };
  }
  for (const test of summary.tests) {
    counts.total++;
    counts[test.outcome]++;
    if (test.outcome === 'skipped') {
      const category = classify(test, env);
      const allowed = ['平台不适用', '可选凭据', '可选开关'].includes(category);
      skipped.push({ test, category, allowed });
    }
    if (test.outcome === 'restricted' && (!test.restrictions?.length || test.restrictions.some(r => !r.trim()))) {
      issues.push('受限记录缺少原因');
    }
    if (test.outcome === 'passed' && test.restrictions?.length) issues.push('首次通过记录含受限标记');
    if (['passed', 'restricted'].includes(test.outcome) && (test.attempts !== 1 || test.errors.length)) {
      issues.push('通过记录包含异常或重试');
    }
  }
  if (counts.total === 0) issues.push('无用例');
  if (Object.keys(counts).some(key => counts[key] !== summary.counts?.[key])) issues.push('汇总计数与用例明细不符');
  if (summary.status !== 'passed' || counts.failed || summary.errors.length) issues.push('测试或运行器失败');
  const unexpected = skipped.filter(row => !row.allowed).length;
  if (unexpected) issues.push('非预期跳过 ' + unexpected);
  if (counts.flaky) issues.push('重试后通过 ' + counts.flaky);
  return { issues: [...new Set(issues)], skipped, unexpected, counts };
}
