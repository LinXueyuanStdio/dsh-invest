import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import manifest from '../package.json' with { type: 'json' };

// 产物验证覆盖真实 stdin/stdout 和自动发现。隔离 DSH_HOME，不能碰开发者的工作台。
const home = await mkdtemp(join(tmpdir(), 'invest-mcp-'));
const client = new Client({ name: 'verify', version: '1' });
const transport = new StdioClientTransport({
  command: process.execPath, args: [resolve(manifest.bin['dsh-invest-mcp']), '--workspace', home],
  env: { DSH_HOME: home, DSH_INVEST_URL: '', DSH_INVEST_TOKEN: '' },
});
const errors = [];
client.onerror = error => errors.push(error);
const token = 'verify-stdio-host';
const action = { name: 'data.sample', title: '测试', side: 'host', args: { type: 'object' }, idempotency: 'pure' };
const host = createServer(async (req, res) => {
  if (req.headers['x-dsh-invest-token'] !== token) return res.writeHead(403).end();
  if (req.method === 'GET' && req.url === '/dsh-invest/actions') {
    return res.end(JSON.stringify({ apiVersion: 1, actions: [action] }));
  }
  if (req.method === 'POST' && req.url === '/dsh-invest/actions/data.sample') {
    let body = '';
    for await (const chunk of req) body += chunk;
    return res.end(JSON.stringify({ ok: true, result: JSON.parse(body).cwd }));
  }
  res.writeHead(404).end();
});

try {
  host.listen(0, '127.0.0.1');
  await once(host, 'listening');
  const dir = join(home, 'invest', 'hosts');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, process.pid + '.json'), JSON.stringify({
    pid: process.pid, token, workspace: home, origin: 'http://127.0.0.1:' + host.address().port,
  }));
  await client.connect(transport);
  assert.equal(client.getServerVersion()?.version, manifest.version);
  assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['invest_action']);
  const response = await client.callTool({ name: 'invest_action', arguments: { name: action.name } });
  assert.deepEqual(response.structuredContent, { ok: true, result: home });
  assert.deepEqual(errors, []);
} finally {
  await client.close();
  host.close();
  await rm(home, { recursive: true, force: true });
}
