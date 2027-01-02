import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { version } from '../package.json';
import { createServer } from './server.ts';

const usage = `dsh-invest-mcp [--workspace <dir>] [--endpoint <file>] [--allow <action>]...
连接已运行的 DSH 投资工作台，通过 stdio 提供 invest_action。
默认开放数据查询。--allow 按完整动作名追加授权，可重复。`;

async function main() {
  const { values } = parseArgs({
    options: {
      workspace: { type: 'string' },
      endpoint: { type: 'string' },
      allow: { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help || values.version) {
    process.stdout.write((values.help ? usage : version) + '\n');
    return;
  }
  const server = createServer({
    cwd: resolve(values.workspace ?? process.env.DSH_INVEST_WORKSPACE ?? process.cwd()),
    endpoint: values.endpoint,
    env: process.env,
    allow: new Set(values.allow),
  });
  const close = () => { void server.close(); };
  process.stdin.once('end', close);
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  await server.connect(new StdioServerTransport());
}

main().catch(() => {
  process.stderr.write('无法启动 MCP 服务。' + usage + '\n');
  process.exitCode = 1;
});
