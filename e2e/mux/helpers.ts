/**
 * 用户故事共用的动作与观测面。
 *
 * 这个套件只看**传输层**：页面上开了几条 socket、发了哪些请求。界面细节不在这里
 * 重复（那是 `watchlist/`、`charts/` 的活），所以 helpers 只做三件事：
 * 拿到地址、开面板、收集 socket/请求。
 *
 * @module e2e/helpers/mux
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';
import { openWatchlist, passStartupGates } from '../watchlist/helpers.ts';

/** 当前这次运行的、带 token 的 DSH 地址（由 scripts/e2e.mjs 注入）。 */
export function appUrl(): string {
  const url = process.env.DSH_E2E_URL;
  if (url === undefined || url === '') throw new Error('DSH_E2E_URL is not set');
  return url;
}

/** 一条 socket 的观测记录。 */
export interface SocketTrace {
  readonly url: string;
  /** 收到的帧数（用于「长连接真的在推」而不是「开完就没人用」）。 */
  frames: number;
  /**
   * 前若干条**收到的帧文本**（诊断用，截断到 200 字符）。
   *
   * 只数帧数看不出「为什么不再推」：可能是一条 `err` 把订阅结束了，也可能是压根
   * 没有 `sub`。把前几条原文留下来，失败时一眼能分辨。
   */
  readonly texts: string[];
  /** 前若干条**发出的帧**原文（动作回执 `res` 要在这里看）。 */
  readonly sentTexts: string[];
  /**
   * 动作帧计数 —— **仅诊断用，不要拿它做判据**。
   *
   * Playwright 1.59 的 `framereceived` 载荷是跨 realm 的对象，解码不可靠（会得到
   * `[object Object]`）。要断言帧内容请学 `06-action-fold.spec.ts`：在页面里给
   * `/dsh-invest/mux` 的 WebSocket 实例挂钩子，读浏览器原样的字符串。
   */
  req: number;
  res: number;
  closed: boolean;
}

/**
 * 从 `goto` 之前开始收集 WebSocket。
 *
 * 必须在导航前注册：页面的 socket 在首屏就会开，晚一步就只能数到 0 条然后
 * 误以为「一条都没开」。
 * @param page - 页面。
 * @returns 收集数组（实时增长）与按路径过滤的辅助。
 */
export function traceSockets(page: Page): {
  readonly all: SocketTrace[];
  mux(): SocketTrace[];
  legacy(): SocketTrace[];
} {
  const all: SocketTrace[] = [];
  page.on('websocket', (socket) => {
    const trace: SocketTrace = { url: socket.url(), frames: 0, texts: [], sentTexts: [], req: 0, res: 0, closed: false };
    all.push(trace);
    /**
     * Playwright 给的 payload 是 `string | Buffer`：**收到的帧常常是 Buffer**。
     * 直接 `String(payload)` 会得到 `[object Object]`，于是所有按 JSON 匹配的断言都失效
     * （本项目踩过一次：明明有 `req`，计数一直是 0）。
     */
    const decoder = new TextDecoder();
    const textOf = (payload: unknown): string => {
      if (typeof payload === 'string') return payload;
      /*
       * Playwright 1.59 给的是**跨 realm 的二进制视图**：`payload instanceof Uint8Array`
       * 与 `Buffer.isBuffer` 都可能为 false，而 `ArrayBuffer.isView` 跨 realm 可靠。
       * 不处理这一步时 `String(payload)` 得到 `[object Object]` —— 本项目因此白跑了
       * 五轮 E5（明明有帧，计数一直是 0）。
       */
      if (ArrayBuffer.isView(payload)) return decoder.decode(payload as unknown as Uint8Array);
      if (payload instanceof ArrayBuffer) return decoder.decode(new Uint8Array(payload));
      const nested = (payload as { data?: unknown } | null)?.data;
      if (ArrayBuffer.isView(nested)) return decoder.decode(nested as unknown as Uint8Array);
      return String(payload);
    };
    socket.on('framereceived', (payload) => {
      trace.frames += 1;
      const text = textOf(payload);
      if (text.includes('"ch":"req"') || text.includes('"ch": "req"')) trace.req += 1;
      if (trace.texts.length < 200) trace.texts.push(text.length > 200 ? `${text.slice(0, 200)}…` : text);
    });
    socket.on('framesent', (payload) => {
      const text = textOf(payload);
      if (text.includes('"ch":"res"') || text.includes('"ch": "res"')) trace.res += 1;
      if (trace.sentTexts.length < 200) trace.sentTexts.push(text.length > 200 ? `${text.slice(0, 200)}…` : text);
    });
    socket.on('close', () => { trace.closed = true; });
  });
  return {
    all,
    mux: () => all.filter((one) => one.url.includes('/dsh-invest/mux')),
    legacy: () => all.filter((one) => /\/dsh-invest\/ws(?:\?|$)/.test(one.url)),
  };
}

/** 收集某个路径片段的 HTTP 请求。 */
export function traceRequests(page: Page, fragment: string): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes(fragment)) seen.push(request.url());
  });
  return seen;
}

/**
 * 关掉首次引导（干净 DSH_HOME 的第一次打开投资面板时会弹）。
 *
 * 引导改成了**页面栈整页**（六页地图 + 「Start guide」），没有「稍后」可点，遮罩还会让
 * 之后每次点击都超时。所以这里直接写引导状态（`PUT /onboarding { status:'dismissed' }`，
 * 幂等、不依赖按钮文案），再把当前这一页退掉；状态写下去之后不会再弹。
 * @param page - 页面。
 */
export async function dismissOnboarding(page: Page): Promise<void> {
  const stack = page.locator('[data-dsh-invest-page-stack]').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ });
  const dialog = page.locator('[role="dialog"]').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ });
  const visible = await stack.isVisible().catch(() => false) || await dialog.isVisible().catch(() => false);
  // 无论此刻看不看得见都写一次：干净 home 的下一帧挂载就不会再弹。
  await page.request.put('/dsh-invest/onboarding', { data: { status: 'dismissed' } }).catch(() => undefined);
  if (!visible) return;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (!(await stack.isVisible().catch(() => false)) && !(await dialog.isVisible().catch(() => false))) return;
    const back = stack.locator('[data-session-back]').first();
    if (await back.isVisible().catch(() => false)) {
      await back.click({ timeout: 2_000 }).catch(() => {});
    } else {
      const later = stack.getByRole('button', { name: /稍后|Later/ }).first();
      if (await later.isVisible().catch(() => false)) await later.click({ timeout: 2_000 }).catch(() => {});
    }
    await page.waitForTimeout(300);
  }
  // 兜底：一整页退不掉就重载一次，状态已落盘。
  await page.reload({ waitUntil: 'domcontentloaded' });
  await passStartupGates(page);
}

/**
 * 直接在隔离 home 里把引导标成 dismissed。
 *
 * 比点按钮稳：新的引导是**页面栈整页**（六页地图 + 「Start guide」），关掉它的按钮
 * 文案随语言变、还要求先选市场；而这一步只是让 e2e 从「已经引导过」的状态开始。
 */
export async function seedOnboardingDismissed(): Promise<void> {
  const home = process.env['DSH_E2E_HOME'];
  if (home === undefined || home === '') return;
  const dir = join(home, 'invest');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'onboarding.json'), JSON.stringify({
    version: 1,
    status: 'dismissed',
    at: new Date().toISOString(),
  }), 'utf8');
}

/**
 * 打开面板并就绪：过启动门、关引导、再打开图表。
 *
 * 顺序很重要 —— 引导是**整页**，先 openChart 会被它挡在导航上（表现为 3 分钟超时）。
 * @param page - 页面。
 */
export async function openPanel(page: Page): Promise<void> {
  await seedOnboardingDismissed();
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await passStartupGates(page);
  await dismissOnboarding(page);
  await openChart(page);
  await dismissOnboarding(page);
}

/**
 * 进到投资面板（首屏 + 一次真实数据订阅）。
 * @param page - 页面。
 */
export async function enterInvest(page: Page): Promise<void> {
  await openPanel(page);
  // 打开自选：它既是「一条真实订阅」也保证面板已经画出来，而不是停在首屏骨架。
  const panel = await openWatchlist(page);
  await expect(panel).toBeVisible({ timeout: 20_000 });
}
