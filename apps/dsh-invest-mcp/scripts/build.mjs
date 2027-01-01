import { chmod } from 'node:fs/promises';
import { build } from 'esbuild';
import manifest from '../package.json' with { type: 'json' };

const outfile = manifest.bin['dsh-invest-mcp'];
await build({
  entryPoints: ['src/main.ts'],
  outfile,
  bundle: true,
  external: Object.keys(manifest.dependencies),
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: '#!/usr/bin/env node' },
});
await chmod(outfile, 0o755);
