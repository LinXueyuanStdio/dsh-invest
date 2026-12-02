/**
 * Token Plan 的本地 new-api 替身。
 *
 * e2e 只验证「未登录 → 登录 → 余额/模型数 → 宿主模型选择器」这条界面链路;
 * 下游站点用不到真实上游。这里按 `packages/dsh-invest-ai/src/host/upstream.ts`
 * 读取的字段返回固定数据:登录、自述、订阅、模型、token 列表与 key。
 *
 * @module e2e/fixtures/mock-token-plan
 */

import { createServer } from 'node:http';

/** 登录用的固定账号。 */
export const TOKEN_PLAN_USERNAME = 'e2e-token-plan';
export const TOKEN_PLAN_PASSWORD = 'e2e-token-plan';

/** 登录后应出现在宿主模型选择器里的模型。 */
export const TOKEN_PLAN_MODELS = ['deepseek-v4-flash', 'deepseek-v4-pro', 'qwen3-max'];

const API_KEY = 'sk-e2e-token-plan-0000cdef';
const ACCESS_TOKEN = 'e2e-access-token';
const REFRESH_TOKEN = 'e2e-refresh-token';
const USER = {
  id: 42,
  username: TOKEN_PLAN_USERNAME,
  display_name: 'E2E Token Plan',
  email: 'token-plan@e2e.test',
  group: 'default',
  quota: 6_200_000,
  used_quota: 1_600_000,
  request_count: 24,
};

/** 发一次 JSON。 */
function json(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

/** 读一次请求体。 */
async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** 启动替身。 */
export async function startTokenPlan() {
  const now = Math.floor(Date.now() / 1000);
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://token-plan.test');
    const method = (request.method ?? 'GET').toUpperCase();
    const authorization = request.headers.authorization ?? '';

    if (method === 'GET' && url.pathname === '/api/status') {
      json(response, 200, {
        success: true,
        data: {
          version: 'v0.0.0-e2e',
          quota_per_unit: 500_000,
          quota_display_type: 'USD',
          custom_currency_symbol: '$',
          server_address: `http://${request.headers.host ?? '127.0.0.1'}`,
          register_enabled: true,
          password_login_enabled: true,
          password_register_enabled: true,
          password_login_encryption_enabled: false,
          turnstile_check: false,
          email_verification: false,
          github_oauth: false,
        },
      });
      return;
    }

    if (method === 'POST' && (url.pathname === '/api/user/login' || url.pathname === '/api/user/register')) {
      const body = await readBody(request);
      if (typeof body.username !== 'string' || body.username.trim() === ''
        || typeof body.password !== 'string' || body.password === '') {
        json(response, 200, { success: false, message: 'Invalid parameters' });
        return;
      }
      if (body.username !== TOKEN_PLAN_USERNAME || body.password !== TOKEN_PLAN_PASSWORD) {
        json(response, 200, { success: false, message: 'Username or password is incorrect' });
        return;
      }
      json(response, 200, {
        success: true,
        data: {
          access_token: ACCESS_TOKEN,
          access_expires_at: now + 3_600,
          user: USER,
          session: { sid: 'e2e-session' },
        },
      }, { 'set-cookie': `new_api_refresh=${REFRESH_TOKEN}; Path=/api/user/auth; HttpOnly` });
      return;
    }

    if (!authorization.startsWith('Bearer ') || authorization.slice('Bearer '.length) !== ACCESS_TOKEN) {
      json(response, 401, { success: false, message: 'Unauthorized' });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/user/self') {
      json(response, 200, { success: true, data: USER });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/subscription/self') {
      json(response, 200, {
        success: true,
        data: {
          subscriptions: [{
            subscription: {
              plan_id: 2,
              status: 'active',
              amount_total: 2_600_000,
              amount_used: 1_600_000,
              start_time: now - 86_400,
              end_time: now + 30 * 86_400,
            },
          }],
        },
      });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/subscription/plans') {
      json(response, 200, {
        success: true,
        data: [{
          plan: {
            id: 2,
            title: 'Pro',
            price_amount: 8,
            currency: 'USD',
            total_amount: 2_600_000,
            allow_balance_pay: true,
            duration_unit: 'month',
            duration_value: 1,
          },
        }],
      });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/user/models') {
      json(response, 200, { success: true, data: TOKEN_PLAN_MODELS });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/token/') {
      json(response, 200, {
        success: true,
        data: {
          items: [{
            id: 7,
            name: 'DSH Token Plan',
            status: 1,
            expired_time: -1,
            created_time: 1,
          }],
        },
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/token/7/key') {
      json(response, 200, { success: true, data: { key: API_KEY.slice(3) } });
      return;
    }

    if (method === 'POST' && (url.pathname === '/api/user/auth/logout' || url.pathname === '/api/user/auth/refresh')) {
      json(response, 200, { success: true, data: {} });
      return;
    }

    json(response, 404, { success: false, message: 'not found' });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('mock token plan 没有拿到端口');

  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise((resolve) => { server.close(() => resolve()); });
    },
  };
}
