// node --experimental-transform-types scripts/tools/dataset-credentials.mjs
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { csvOf, splitCsvLine } from '../../packages/dsh-invest/src/host/lake/csv.ts';

const integrations = new URL('../../integrations/', import.meta.url);
const tempDir = tmpdir();
export const loadCore = path => import(`../../packages/dsh-invest/src/${path}.ts`);

export function readAudit() {
  const text = readFileSync(new URL('dataset-audit.csv', integrations), 'utf8');
  const [header, ...rows] = text.trim().split(/\r?\n/).map(splitCsvLine);
  return rows.map((row, index) => {
    assert.equal(row?.length, header.length, `清单第 ${index + 2} 行格式有误`);
    return Object.fromEntries(header.map((key, i) => [key, row[i]]));
  });
}

const noop = () => {};
const blocked = async () => { throw new Error('离线读取禁止真实出站'); };

// 部分老入口的冷却窗口跨注册实例，独立样本间需复位。
export async function resetProvider(provider) {
  if (provider === 'eastmoney') {
    (await import('../../integrations/dsh-invest-provider-eastmoney/src/host/pacing.ts')).resetPacing();
  }
  if (provider === 'tencent-finance') {
    (await import('../../integrations/dsh-invest-provider-tencent-finance/src/host/kline-hosts.ts')).resetKlineHostsForTests();
  }
}

// 提取实际注册项。凭据只通过替身传入，宿主出站端口由调用方在 Reader 上提供。
export const loadProvider = (provider, options) => loadPlugin(`integrations/dsh-invest-provider-${provider}`, options);

export async function loadPlugin(path, { credentials = { resolve: async () => undefined }, homeDir, config = {} } = {}) {
  assert.match(path, /^(integrations|packages|apps)\/dsh-invest-[a-z0-9-]+$/);
  const name = path.split('/')[1];
  const { apply } = await import(new URL(`../../${path}/src/index.ts`, import.meta.url));
  const datasets = [];
  const bindings = [];
  const scenes = [];
  const cleanups = new Set();
  const save = cb => {
    if (typeof cb === 'function') cleanups.add(cb);
    return cb;
  };
  const root = homeDir ?? mkdtempSync(join(tempDir, 'invest-provider-'));
  function dispose() {
    for (const off of Array.from(cleanups).reverse()) off();
    cleanups.clear();
    if (homeDir === undefined) rmSync(root, { recursive: true, force: true });
  }
  const invest = {
    credentials, homeDir: root, fetchBytes: blocked,
    features: ['datasets', 'scenes', 'venues', 'execution', 'fetchBytes', 'lake', 'catalog', 'history', 'detail', 'stream'],
    provideDatasets(items) { datasets.push(...items); return noop; },
    provideDataset(item) { datasets.push(item); return noop; },
    provideSceneBinding(item) { bindings.push(item); return noop; },
    provideScene(item) { scenes.push(item); return noop; },
    provideVenues: () => noop, provideVenue: () => noop,
    provideProviderConfig: () => noop, credentialStore: () => ({ read: async () => undefined }),
  };
  const services = {
    invest, credentials, investHomeCards: { register: () => noop }, investMarket: { catalog: noop },
    investReads: { dataset: blocked, hasDataset: () => true },
  };
  const ctx = {
    ...services, baseDir: root, homeDir: root, fiber: { name },
    logger: () => ({ info: noop, debug: noop, warn: noop, error: noop }),
    get: key => services[key],
    inject(keys, cb) { if (keys.every(key => services[key])) return save(cb(ctx)); },
    effect: cb => save(cb()), provide: noop, on: noop,
  };
  try {
    save(await apply(ctx, config));
    return { datasets, bindings, scenes, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

const refs = {
  coinglass: ['COINGLASS_API_KEY', '套餐覆盖的指标、交易所和时间粒度'],
  finnhub: ['FINNHUB_API_KEY', '逐端点授权、历史深度与原始字段'],
  fmp: ['FMP_API_KEY', '成分、持仓或涨跌榜的方案权限与时效'],
  infoway: ['INFOWAY_API_KEY', '金银报价权限与实时性'],
  lixinger: ['LIXINGER_TOKEN', '按接口与财务口径核对授权及历史深度'],
  massive: ['MASSIVE_API_KEY', '按资产类别核对方案、延迟和查询窗口'],
  ths: ['HITHINK_FINANCE_API_KEY', '官方条目权限、日额度和数据时间'],
  tushare: ['TUSHARE_TOKEN', '逐接口核对积分、频次和历史深度'],
  coingecko: ['COINGECKO_API_KEY', '匿名路径可独立验收，Demo Key 仅用于额外身份与额度验证'],
};

export function classify({ dataset, provider }) {
  if (provider === 'baostock') return ['非密钥条件', '匿名 TCP', '匿名握手、分页与退出'];
  if (provider === 'sec') return ['非密钥条件', '内置联系邮箱 UA', '公开 XBRL 的访问策略与返回值'];
  if (dataset === 'yahoo:finance-news') return ['非密钥条件', 'DSH_INVEST_YAHOO_PRIVATE_RSS=1', '私人非商业场景的可选 RSS'];
  if (provider === 'natural-earth') return ['无需', '', '包内静态数据，不依赖上游'];
  if ((provider === 'ths' && !dataset.startsWith('ths:api-')) || !Object.hasOwn(refs, provider)) {
    return ['无需', '', '公开入口的连通性、发布时点及额度'];
  }
  return [provider === 'coingecko' ? '可选' : '必需', ...refs[provider]];
}

const sample = 'test-key-not-real';
const alternate = 'unused-env-not-real';

async function probe(row, mode, homeDir) {
  const { provider, dataset } = row;
  const [kind, key] = classify(row);
  const usesKey = kind === '必需' || kind === '可选';
  const expectedAuth = usesKey && mode !== 'empty';
  await resetProvider(provider);
  const lookups = [];
  const credentials = {
    async resolve(ref, workspace) {
      lookups.push([ref, workspace]);
      return mode === 'seam' ? { value: sample } : undefined;
    },
  };
  let http = 0;
  let tcp = 0;
  let sent = false;
  let wrongKey = false;
  const { createDatasetReader } = await loadCore('host/invest/datasets/read');
  const reader = createDatasetReader({
    port: {
      async fetchJson(url, init) {
        http++;
        const request = JSON.stringify([url, init]);
        if (request.includes(sample)) sent = true;
        if (request.includes(alternate)) wrongKey = true;
        return { status: 401, body: sent ? { message: sample } : {}, bytes: new Uint8Array() };
      },
      async openTcp() {
        tcp++;
        throw new Error('离线 TCP');
      },
    },
  });
  if (expectedAuth) process.env[key] = mode === 'env' ? sample : alternate;
  const registration = await loadProvider(provider, { credentials, homeDir });
  try {
    const entry = registration.datasets.find(item => item.id === dataset);
    assert.ok(entry, dataset);
    const result = await reader.read(entry, JSON.parse(row.测试参数), { workspace: homeDir, force: true });
    const code = result.ok ? 'ok' : result.error.code;
    assert.ok(!JSON.stringify(result).includes(sample), dataset + ' 不能回显替身凭据');
    assert.ok(!wrongKey, dataset + ' 凭据解析结果应优先于裸环境变量');
    assert.equal(sent, expectedAuth, dataset + ' 替身凭据');
    if (usesKey) {
      assert.ok(lookups.length, dataset);
      for (const lookup of lookups) assert.deepEqual(lookup, [key, homeDir], dataset + ' 工作区凭据');
    } else assert.equal(lookups.length, 0, dataset);
    if (provider === 'natural-earth') {
      assert.deepEqual([code, http, tcp], ['ok', 0, 0], dataset);
      return '本地成功';
    }
    assert.equal(result.ok, false, dataset);
    if (provider === 'baostock') {
      assert.ok(tcp > 0 && !http, dataset);
      return '匿名 TCP 替身';
    }
    if (kind === '必需' && !expectedAuth) {
      assert.deepEqual([code, http, tcp], ['unconfigured', 0, 0], dataset);
      return 'unconfigured，零出站';
    }
    assert.ok(http > 0 && !tcp, dataset);
    assert.equal(code, sent ? 'unconfigured' : 'upstream-error', dataset + ' HTTP 401 分类');
    return (sent ? '携带替身' : '无需凭据') + '，模拟 401 → ' + code;
  } finally {
    if (expectedAuth) delete process.env[key];
    reader.dispose();
    registration.dispose();
  }
}

async function runAudit(homeDir) {
  let attempts = 0;
  globalThis.fetch = Socket.prototype.connect = () => {
    attempts++;
    throw new Error('禁止真实传输');
  };
  process.env = { DSH_HOME: homeDir };
  syncBuiltinESMExports();
  const yahoo = await loadProvider('yahoo', { homeDir });
  assert.ok(!yahoo.datasets.some(item => item.id === 'yahoo:finance-news'));
  yahoo.dispose();
  process.env.DSH_INVEST_YAHOO_PRIVATE_RSS = '1';
  const output = [csvOf(['provider', 'dataset', '凭据分类', '配置项', '无凭据探测', '替身凭据探测', '待实测', '代码依据'])];
  const counts = new Map();
  for (const [provider, rows] of Map.groupBy(readAudit(), row => row.provider)) {
    const registered = await loadProvider(provider, { homeDir });
    assert.deepEqual(registered.datasets.map(item => item.id).sort(), rows.map(row => row.dataset).sort(), provider);
    registered.dispose();
    for (const row of rows) {
      const [kind, key, todo] = classify(row);
      const empty = await probe(row, 'empty', homeDir);
      const keyed = await probe(row, 'seam', homeDir);
      if (kind === '必需' || kind === '可选') {
        assert.equal(await probe(row, 'env', homeDir), keyed, row.dataset);
      }
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      let file = 'index.ts';
      if (kind === '必需' || kind === '可选') file = provider === 'ths' ? 'host/api-client.ts' : 'host/auth.ts';
      if (provider === 'baostock') file = 'host/client.ts';
      if (provider === 'sec') file = 'shared/descriptor.ts';
      const evidence = `dsh-invest-provider-${provider}/src/${file}`;
      assert.ok(existsSync(new URL(evidence, integrations)), evidence);
      output.push(csvOf([provider, row.dataset, kind, key, empty, keyed, todo, evidence]));
    }
  }
  assert.equal(attempts, 0);
  const target = new URL('dataset-credentials.csv', integrations);
  const csv = output.join('\n') + '\n';
  if (process.argv.includes('--write')) writeFileSync(target, csv);
  else assert.ok(readFileSync(target, 'utf8').replaceAll('\r\n', '\n') === csv, '凭据清单与当前探测结果不一致');
  console.log(Object.fromEntries(counts));
}

if (import.meta.main) {
  const root = mkdtempSync(join(tempDir, 'invest-credentials-'));
  try {
    await runAudit(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
