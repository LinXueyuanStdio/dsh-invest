// Runs only the external-executor acceptance matrix. Build the CLI, core and Binance first.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join, resolve } from 'node:path';

for (const suite of ['smoke', 'collaboration', 'tls', 'nautilus', 'jointquant', 'jointquant-direct']) {
  const child = spawn(process.execPath, [join(import.meta.dirname, suite + '.mjs')], {
    cwd: resolve(import.meta.dirname, '../..'), stdio: 'inherit',
  });
  const [code, signal] = await once(child, 'exit');
  if (code !== 0) throw Error(suite + ' failed ' + (signal ?? code));
}
