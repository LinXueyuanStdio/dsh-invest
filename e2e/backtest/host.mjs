import { mkdtemp, mkdir, symlink, readFile, writeFile, readdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { startDsh, stopChild } from '../../scripts/e2e/dsh-process.mjs';

export function paperOptions(executorSessionId) {
  return { executorSessionId, accounts: [{
    executorId: 'paper:binance:linear-usdt', pluginId: 'binance', kind: 'perp', mode: 'paper',
    accountId: 'paper-a', venue: 'binance', accountRef: 'paper:a', initialCash: 1000, leverage: 20,
    instruments: [],
  }], riskMode: 'full-access' };
}

export async function paperHost(tls, scriptedModel, feed = 'public-feed.mjs') {
  const root = resolve(import.meta.dirname, '../..');
  const scratch = join(root, '.tmp/backtest');
  await mkdir(scratch, { recursive: true });
  const dshHome = await mkdtemp(join(scratch, 'external-'));
  const workspace = join(dshHome, 'workspace');
  const profile = join(dshHome, 'profiles/web');
  const modules = join(profile, 'node_modules');
  await mkdir(workspace);
  await mkdir(modules, { recursive: true });
  const dependencies = {};
  const plugins = ['packages/dsh-invest', 'integrations/dsh-invest-provider-binance'];
  if (feed === 'financial-feed.mjs') plugins.push('integrations/dsh-invest-provider-tencent-finance');
  for (const relative of plugins) {
    const source = join(root, relative);
    const { name, version } = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
    dependencies[name] = version;
    await symlink(source, join(modules, name), 'junction');
  }
  const bundles = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', ...Object.keys(dependencies)];
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'dsh-profile-web', private: true, dependencies, dsh: { profile: { bundles } },
  }));
  await writeFile(join(profile, 'cordis.yml'), '[]\n');
  const issuedKeys = new Map();
  const secrets = new Set();
  async function verifyLogs() {
    const logs = join(dshHome, 'invest/logs');
    const files = await readdir(logs).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return [];
    });
    for (const name of files) {
      if (!/\.(jsonl|log)(\.\d+)?$/.test(name)) continue;
      const data = await readFile(join(logs, name), 'utf8');
      if ([...secrets].some(secret => data.includes(secret))) throw Error('credential in host log');
    }
  }
  const env = { ...process.env,
    NODE_OPTIONS: '--import=' + pathToFileURL(join(import.meta.dirname, feed)).href };
  if (process.platform === 'win32' && !env.DSH_BIN) {
    env.DSH_BIN = join(dirname(process.execPath), 'node_modules/@deepseek-ai/dsh/lib/bin.js');
  }
  for (const name of Object.keys(env)) if (/^(BINANCE|EXECUTOR_SESSION_API_KEY|DSH_SESSION_ID|DSH_STRATEGY_SESSION_ID)/.test(name)) delete env[name];
  if (scriptedModel) {
    env.DEEPSEEK_BASE_URL = scriptedModel.url;
    env.DEEPSEEK_API_KEY = 'scripted-key';
  }
  let instance, origin, token, sessionCookie;
  const close = () => stopChild(instance.child);
  async function launch() {
    instance = startDsh({ dshHome, workspace, env, root, tls });
    const previous = origin;
    const launchUrl = new URL(await instance.url);
    if (scriptedModel) {
      launchUrl.pathname = '/connect';
      const login = await fetch(launchUrl, { redirect: 'manual' });
      sessionCookie = login.headers.get('set-cookie')?.split(';')[0];
      if (!sessionCookie || login.status !== 302) throw Error('isolated DSH connection rejected ' + login.status);
    }
    const endpoints = join(dshHome, 'invest/hosts');
    let endpoint;
    for (let attempt = 0; attempt < 200; attempt++) {
      const files = await readdir(endpoints).catch(() => []);
      for (const file of files) {
        const current = await readFile(join(endpoints, file), 'utf8').then(JSON.parse).catch(() => undefined);
        if (current?.origin && (current.origin !== previous || current.pid === instance.child.pid)) endpoint = current;
      }
      if (endpoint) break;
      await delay(100);
    }
    if (!endpoint) throw Error('host endpoint missing');
    ({ origin, token } = endpoint);
  }
  try {
    await launch();
    async function restart() {
      await close();
      await launch();
    }
    async function sessionRpc(method, request) {
      if (!sessionCookie) throw Error('missing test peer');
      const endpoint = 'session/' + method;
      const rpcId = crypto.randomUUID();
      const response = await fetch(origin + '/api/' + endpoint, {
        method: 'POST', headers: { cookie: sessionCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload: { args: { request } } }),
      });
      if (!response.ok) throw Error(endpoint + ' HTTP ' + response.status);
      const envelope = await response.json();
      if (envelope.rpcId !== rpcId || !envelope.result?.ok) {
        throw Error(endpoint + ' ' + JSON.stringify(envelope.result?.error).slice(0, 280));
      }
      return envelope.result.value;
    }
    async function action(name, args, sessionId) {
      const response = await fetch(origin + '/dsh-invest/actions/' + name, {
        method: 'POST', headers: { 'x-dsh-invest-token': token, 'content-type': 'application/json' },
        body: JSON.stringify({ args, cwd: workspace, sessionId }),
      });
      const payload = await response.json();
      if (!payload.ok) throw Error(name + ' ' + JSON.stringify(payload));
      return payload.result;
    }
    async function provision(executorSessionId) {
      const issued = await action('executor.api_key.create', { executorSessionId, name: 'Paper test' });
      if (!issued.apiKey || !issued.apiKeyId) throw Error('API key not issued');
      secrets.add(issued.apiKey);
      issuedKeys.set(issued.apiKey, { executorSessionId, apiKeyId: issued.apiKeyId });
      return issued.apiKey;
    }
    async function revoke(apiKey) {
      const entry = issuedKeys.get(apiKey);
      if (!entry || !(await action('executor.api_key.delete', entry)).deleted) throw Error('API key not revoked');
      issuedKeys.delete(apiKey);
    }
    async function create(executorSessionId) {
      return action('executor.create', paperOptions(executorSessionId));
    }
    async function dispose() {
      await close();
      await verifyLogs();
    }
    async function openApp(page) {
      await page.goto(await instance.url, { waitUntil: 'domcontentloaded' });
    }
    return { workspace, dshHome, openApp, close: dispose, restart, sessionRpc, create, provision, revoke, action, get origin() { return origin; } };
  } catch (error) {
    await close();
    throw error;
  }
}
