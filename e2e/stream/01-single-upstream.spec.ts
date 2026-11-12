/**
 * 用户故事：一个工作区对同一个 venue 只挂**一条**上游 WebSocket。
 *
 * 行为轨迹：在临时工作区里起一个只统计 CONNECT 的本地 HTTP 代理 → 把它写进
 * `settings.json` → 界面上建 paper 账户、建策略（白名单两只）、建并启动 Run →
 * 回到图表。
 *
 * 为什么用代理来数：合并推送的收益是**宿主侧的连接数**，浏览器里看不见，而
 * `lsof` 在这台机器的 Playwright worker 里对 e2e 宿主进程看不到 socket（同一条命令
 * 在 shell 里能看见）。代理是这里唯一稳定的观测点，而且它测的正是用户真实走的路径
 * （宿主 → 代理 CONNECT → 交易所）。
 *
 * 判据：盯盘盯两只（BTC/ETH）+ 图表一只，`data-stream.binance.vision:443` 的
 * CONNECT 隧道任何时刻都只能是 1 条。合并之前这里是 2~3 条。
 *
 * @module e2e/stream/single-upstream
 */

import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { dismissStartupGates, openChartTabs } from '../charts/helpers.ts';
import { enterTrading, unique } from '../trading/helpers.ts';

/** 只做 CONNECT 隧道、并把目标 host 记下来的本地代理。 */
async function startProxy(): Promise<{
  url: string;
  /** 累计的 CONNECT 目标（重连也算一条，只用来看全貌）。 */
  tunnels: string[];
  /** 此刻还开着的隧道目标。 */
  openTunnels(): string[];
  close(): Promise<void>;
}> {
  const tunnels: string[] = [];
  const open = new Map<number, string>();
  let nextTunnel = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => { sockets.delete(socket); });
    // CONNECT 头可能和 TLS ClientHello 粘在同一个包里,必须按 \r\n\r\n 切开,
    // 剩下的字节原样转给上游 —— 多转一个字节,OpenSSL 就会报 packet length too long。
    let buffer = Buffer.alloc(0);
    const onData = (chunk: Buffer): void => {
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.off('data', onData);
      const head = buffer.subarray(0, end).toString('latin1');
      const match = /^CONNECT ([^\s:]+):(\d+) HTTP\/1\.[01]/i.exec(head);
      if (match === null) {
        socket.end('HTTP/1.1 405 Method Not Allowed\r\n\r\n');
        return;
      }
      const host = match[1]!;
      const port = Number(match[2]);
      tunnels.push(host);
      const tunnelId = nextTunnel++;
      open.set(tunnelId, host);
      const rest = buffer.subarray(end + 4);
      const upstream = net.connect(port, host, () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (rest.length > 0) upstream.write(rest);
        upstream.pipe(socket);
        socket.pipe(upstream);
      });
      sockets.add(upstream);
      upstream.on('close', () => { sockets.delete(upstream); open.delete(tunnelId); });
      socket.on('close', () => { open.delete(tunnelId); });
      upstream.on('error', () => { socket.destroy(); });
      socket.on('error', () => { upstream.destroy(); });
    };
    socket.on('data', onData);
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('proxy: no port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    tunnels,
    openTunnels: () => [...open.values()],
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
    },
  };
}

test.describe('US 合并推送', () => {
  test('盯盘两只 + 图表一只,宿主只开一条上游连接', async ({ page }, testInfo) => {
    test.setTimeout(300_000);
    const workspace = process.env.DSH_E2E_WORKSPACE ?? '';
    expect(workspace).not.toBe('');

    /*
     * 前面的故事可能留下仍在运行的 Run；盯盘订阅会一直占着 binance 的 Hub slot，
     * 而 slot 会按 workspace 复用旧连接（旧代理）。先停掉它们并等宽限期过去，
     * 否则本故事拿到的不是自己新建的代理连接。
     */
    const base = process.env['DSH_E2E_URL'] ?? '';
    const api = (path: string): string => new URL(path, base).toString();
    const headers = { 'x-dsh-invest-workspace': workspace };
    const stateResponse = await page.request.get(api('/dsh-invest/trading/state'), { headers });
    const state = await stateResponse.json() as { runs?: Array<{ id?: string; status?: string }> };
    for (const run of state.runs ?? []) {
      if (run.id === undefined || run.status !== 'running') continue;
      await page.request.post(api(`/dsh-invest/trading/runs/${encodeURIComponent(run.id)}/stop`), { headers });
    }
    await page.waitForTimeout(31_000);

    // 1) 起代理并写进工作区设置：宿主之后的每一条上游 WS 都会经过它。
    const proxy = await startProxy();
    await mkdir(join(workspace, '.dsh-invest'), { recursive: true });
    await writeFile(
      join(workspace, '.dsh-invest', 'settings.json'),
      JSON.stringify({ schemaVersion: 1, proxy: { enabled: true, url: proxy.url } }, null, 2),
      'utf8',
    );
    // 设置读取有内存缓存；外部改文件不会让它失效。走一次 PUT，确保 Hub 也看到新代理。
    await page.goto(process.env['DSH_E2E_URL'] ?? '', { waitUntil: 'domcontentloaded' });
    const settingsStatus = await page.evaluate(async ({ workspacePath, url }) => {
      const response = await fetch('/dsh-invest/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-dsh-invest-workspace': workspacePath },
        body: JSON.stringify({ schemaVersion: 1, proxy: { enabled: true, url } }),
      });
      return response.status;
    }, { workspacePath: workspace, url: proxy.url });
    expect(settingsStatus).toBe(200);
    const upstream = (): string[] => proxy.openTunnels().filter((host) => host === 'data-stream.binance.vision');
    try {
      // 2) 策略走界面；Run 走 HTTP。paper Run 自带 per-Run 账户（executor + 起始资金），
      //    `sourceId` 是盯盘订阅绑定数据源的唯一来源。
      await enterTrading(page);

      const strategyId = unique('e2e-stream');
      await page.getByTestId('strategy-id').fill(strategyId);
      await page.getByTestId('strategy-name').fill('E2E Stream');
      await page.getByTestId('strategy-allowlist').fill('BTC/USDT, ETH/USDT');
      await page.getByTestId('strategy-create').click();
      await expect(page.getByTestId(`strategy-${strategyId}-attach`)).toBeVisible({ timeout: 20_000 });

      const runId = await page.evaluate(async ({ strategy, workspacePath }) => {
        const headers = { 'content-type': 'application/json', 'x-dsh-invest-workspace': workspacePath };
        const created = await fetch('/dsh-invest/trading/runs', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            strategyId: strategy,
            name: 'E2E Stream Run',
            execution: {
              kind: 'paper',
              accounts: [{ executorId: 'paper:binance:spot', initialCash: 10_000 }],
            },
            riskRuleId: 'full-access',
            sourceId: 'binance',
          }),
        });
        const body = await created.json() as { run?: { id?: string }, message?: string };
        if (body.run?.id === undefined) throw new Error(`建 Run 失败：${body.message ?? JSON.stringify(body)}`);
        const started = await fetch(`/dsh-invest/trading/runs/${body.run.id}/start`, { method: 'POST', headers });
        if (!started.ok) throw new Error(`启动 Run 失败：${await started.text()}`);
        return body.run.id;
      }, { strategy: strategyId, workspacePath: workspace });
      expect(runId).toBeTruthy();
      const runState = await page.evaluate(async ({ id, workspacePath }) => {
        const headers = { 'x-dsh-invest-workspace': workspacePath };
        const response = await fetch(`/dsh-invest/trading/runs/${id}`, { headers });
        return { status: response.status, body: await response.text() };
      }, { id: runId, workspacePath: workspace });
      // eslint-disable-next-line no-console
      console.log('[e2e] run state:', runState.status, runState.body.slice(0, 2000));


      // 3) 等盯盘订阅生效：上游隧道必须出现，而且**只能**有一条。
      const deadline = Date.now() + 90_000;
      while (Date.now() < deadline && upstream().length === 0) {
        await page.waitForTimeout(1_000);
      }
      expect(upstream().length, `隧道：${JSON.stringify(proxy.tunnels)}`).toBeGreaterThan(0);

      // 4) 采样 15 秒：任何时刻都不许出现第二条。
      let peak = 0;
      const samples: number[] = [];
      for (let index = 0; index < 15; index += 1) {
        await page.waitForTimeout(1_000);
        const count = upstream().length;
        samples.push(count);
        peak = Math.max(peak, count);
      }
      expect(peak, `采样：${JSON.stringify(samples)}；隧道：${JSON.stringify(proxy.tunnels)}`).toBe(1);
      await page.screenshot({ path: testInfo.outputPath('01-watching.png'), fullPage: true });

      // 5) 再叠加一个消费者：图表（默认 BTCUSDT，与白名单里的 BTC 同一条频道）。
      await dismissStartupGates(page);
      await openChartTabs(page);
      await page.waitForTimeout(10_000);
      expect(upstream().length, `图表起来之后：${JSON.stringify(proxy.tunnels)}`).toBe(1);
      await page.screenshot({ path: testInfo.outputPath('02-with-chart.png'), fullPage: true });

      // eslint-disable-next-line no-console
      console.log('CONNECT 隧道:', proxy.tunnels.join(', '));
    } finally {
      // 后续故事共用同一工作区；代理关掉后必须把设置恢复，否则它们的出站都会打到死端口。
      await page.request.put(api('/dsh-invest/settings'), {
        headers: { ...headers, 'content-type': 'application/json' },
        data: { schemaVersion: 1, proxy: { enabled: false, url: '' } },
      }).catch(() => undefined);
      await proxy.close();
    }
  });
});
