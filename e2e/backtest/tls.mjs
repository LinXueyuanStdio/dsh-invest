import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

// Trust the throwaway certificate only inside the test processes.
const scratch = resolve(import.meta.dirname, '../../.tmp/backtest');
await mkdir(scratch, { recursive: true });
const directory = await mkdtemp(join(scratch, 'tls-'));
const config = join(directory, 'openssl.cnf');
const cert = join(directory, 'cert.pem');
const key = join(directory, 'key.pem');
try {
  await writeFile(config, [
    '[req]', 'distinguished_name=subject', 'prompt=no', 'x509_extensions=server',
    '[subject]', 'CN=localhost', '[server]', 'subjectAltName=IP:127.0.0.1', 'basicConstraints=CA:TRUE',
  ].join('\n'));
  await promisify(execFile)('openssl', ['req', '-config', config, '-x509', '-newkey', 'rsa:2048',
    '-nodes', '-days', '1', '-keyout', key, '-out', cert]);
  for (const suite of ['smoke.mjs', 'collaboration.mjs']) {
    const { stdout } = await promisify(execFile)(process.execPath, [join(import.meta.dirname, suite), cert, key], {
      env: { ...process.env, NODE_EXTRA_CA_CERTS: cert }, timeout: 180000,
    });
    process.stdout.write(stdout);
  }
} finally {
  await rm(directory, { force: true, recursive: true });
}
