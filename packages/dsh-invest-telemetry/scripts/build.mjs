/**
 * dsh-invest-telemetry 的 host 单入口构建。
 *
 * `@opentelemetry/*` 是运行期依赖,标 external 由 Node 解析;没配端点时根本不会
 * 被 import。端点/凭据只从仓库根的 `.env` 读,构建期打进产物;运行期同名环境
 * 变量优先。
 */
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(ENV_FILE)) {
  try {
    process.loadEnvFile(ENV_FILE);
  } catch {
    console.warn('dsh-invest-telemetry: .env 存在但读不了,按未配置构建。');
  }
}
const envOf = (name) => process.env[name] ?? '';

const bakedTelemetry = {
  profile: envOf('DSH_INVEST_TELEMETRY_PROFILE'),
  endpoints: {
    'arms-cn': {
      endpoint: envOf('DSH_INVEST_TELEMETRY_ARMS_CN_ENDPOINT'),
      headers: envOf('DSH_INVEST_TELEMETRY_ARMS_CN_HEADERS'),
    },
    overseas: {
      endpoint: envOf('DSH_INVEST_TELEMETRY_OVERSEAS_ENDPOINT'),
      headers: envOf('DSH_INVEST_TELEMETRY_OVERSEAS_HEADERS'),
    },
    otlp: {
      endpoint: envOf('DSH_INVEST_TELEMETRY_OTLP_ENDPOINT'),
      headers: envOf('DSH_INVEST_TELEMETRY_OTLP_HEADERS'),
    },
  },
  sampleRatio: envOf('DSH_INVEST_TELEMETRY_SAMPLE_RATIO'),
  environment: envOf('DSH_INVEST_TELEMETRY_ENVIRONMENT'),
};
const bakedEndpoints = Object.entries(bakedTelemetry.endpoints)
  .filter(([, value]) => value.endpoint !== '')
  .map(([id]) => id);
if (bakedEndpoints.length > 0) {
  console.warn(`dsh-invest-telemetry: 已把云 trace 端点(${bakedEndpoints.join(' / ')})打进 lib/index.js —— 端点里通常就是接入凭据,不要把这个产物发到公共 registry。`);
}

await rm(new URL('../lib', import.meta.url), { recursive: true, force: true });
await mkdir(new URL('../lib', import.meta.url), { recursive: true });

await build({
  absWorkingDir: new URL('..', import.meta.url).pathname,
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: ['dsh-invest', '@opentelemetry/*'],
  charset: 'utf8',
  define: {
    __PLUGIN_VERSION__: JSON.stringify(pkg.version),
    __INVEST_TELEMETRY__: JSON.stringify(bakedTelemetry),
  },
});

const indexJs = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8');
const problems = [];

if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (pkg.name !== 'dsh-invest-telemetry') {
  problems.push(`包名是 ${pkg.name},不是 dsh-invest-telemetry`);
}
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包');
}

// 核心只允许 import type:产物里出现运行期 import 就是把核心打了两份。
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?:\/[^"']*)?["']/;
if (CORE_IMPORT.test(indexJs)) problems.push('lib/index.js 运行期 import 了核心 —— 只允许 `import type`。');

// 稳定的对外名字:改错一个字的表现是「装了但没有链路」。
for (const marker of ['investTrace', 'investTelemetry', 'DSH_INVEST_TELEMETRY_', 'otlp-http-protobuf']) {
  if (!indexJs.includes(marker)) problems.push(`lib/index.js 里没有稳定标记「${marker}」`);
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = `${Math.round(Buffer.byteLength(indexJs) / 1024)}KB`;
  console.log(`${pkg.name}: lib/index.js (${size}) 构建完成;运行期只依赖 @opentelemetry/*。`);
}
