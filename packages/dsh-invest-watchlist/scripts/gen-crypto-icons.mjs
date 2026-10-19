/**
 * 从 cryptocurrency-icons(CC0)生成内联的 token logo data URI。
 *
 * 运行时不能依赖 node_modules 里的 SVG 文件(插件包只分发 lib/),所以只把
 * 自选常见的 token 在构建前固化成一个 TS 常量。未收录的 token 仍回退到字母色块。
 */
import { access, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const PKG = new URL('../node_modules/cryptocurrency-icons/svg/color/', import.meta.url);
const OUT = new URL('../src/client/crypto-icons.ts', import.meta.url);
const SYMBOLS = [
  'btc', 'eth', 'sol', 'bnb', 'xrp', 'ada', 'doge', 'dot', 'avax', 'link',
  'matic', 'ltc', 'bch', 'usdt', 'usdc', 'dai', 'atom', 'near', 'apt', 'arb',
  'op', 'sui', 'ton', 'trx', 'shib', 'uni', 'aave', 'etc', 'fil', 'icp',
];

const entries = [];
const dataEntries = [];
for (const symbol of SYMBOLS) {
  const file = new URL(`${symbol}.svg`, PKG);
  try {
    await access(file);
  } catch {
    continue;
  }
  const svg = await readFile(file, 'utf8');
  entries.push(`  ${JSON.stringify(symbol.toUpperCase())}: ${JSON.stringify(svg)},`);
  const data = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  dataEntries.push(`  ${JSON.stringify(symbol.toUpperCase())}: ${JSON.stringify(data)},`);
}
const body = `/**
 * 常见加密货币 logo(内联 SVG),来源 \`cryptocurrency-icons\`(CC0-1.0)。
 *
 * 由 \`scripts/gen-crypto-icons.mjs\` 生成,不要手改;新增 token 时改生成脚本再跑它。
 * 未收录的 token 由调用方回退到字母色块。
 */
export const CRYPTO_ICON_SVG: Readonly<Record<string, string>> = {
${entries.join('\n')}
};

/** Grid 的 formatter 只能保留一小撮属性(内联 <svg> 会被 Highcharts 解析器丢掉),
 *  所以表格里的 logo 走 CSS background-image;React 侧仍可直接用上面的 SVG。 */
export const CRYPTO_ICON_DATA_URI: Readonly<Record<string, string>> = {
${dataEntries.join('\n')}
};
`;
await writeFile(OUT, body, 'utf8');
console.log(`crypto icons: ${entries.length} -> ${fileURLToPath(OUT)}`);
