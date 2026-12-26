import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { clientBanner, CLIENT_EXTERNAL, CLIENT_FOOTER } from '../../dsh-invest/scripts/esbuild-config.mjs';
import pkg from '../package.json' with { type: 'json' };

await rm('lib', { recursive: true, force: true });
const common = { bundle: true, charset: 'utf8', target: 'es2022' };
await build({ ...common, entryPoints: ['src/index.ts'], platform: 'node', format: 'esm', outfile: 'lib/index.js' });
await build({
  ...common, entryPoints: ['src/client/index.tsx'], outfile: 'lib/client.js', jsx: 'automatic',
  platform: 'browser', format: 'cjs', external: [...CLIENT_EXTERNAL, 'dsh-invest/client'],
  banner: { js: clientBanner(pkg.name) }, footer: { js: CLIENT_FOOTER },
});
