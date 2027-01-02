import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import {
  APP_CORE_TYPES_ONLY, CLIENT_EXTERNAL, CLIENT_FOOTER, clientBanner, forbiddenProviderCoreImport,
} from '../../../packages/dsh-invest/scripts/esbuild-config.mjs';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const app = Boolean(pkg.dsh.client);
const shared = { bundle: true, target: 'es2022', charset: 'utf8', plugins: app ? [APP_CORE_TYPES_ONLY] : [] };

await build({
  ...shared, entryPoints: ['src/index.ts'], outfile: 'lib/index.js',
  format: 'esm', platform: 'node', external: ['@deepseek-ai/*', 'dsh-invest'],
});
const forbidden = forbiddenProviderCoreImport(await readFile('lib/index.js', 'utf8'));
if (forbidden) throw new Error('运行时请通过工作台服务获取能力：' + forbidden);

if (app) {
  await build({
    ...shared, entryPoints: ['src/client/index.tsx'], outfile: 'lib/client.js',
    platform: 'browser', format: 'cjs', jsx: 'automatic', external: CLIENT_EXTERNAL,
    banner: { js: clientBanner(pkg.name) }, footer: { js: CLIENT_FOOTER },
  });
}
