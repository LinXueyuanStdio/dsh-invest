import { identifier, json, parseJson, record, type BrokerContext, type BrokerWatch } from 'dsh-invest-broker';

type Watch = Parameters<BrokerWatch>[0];
type Socket = Awaited<ReturnType<Watch['connect']>>;
type Group = { listeners: Set<Watch['notify']>; close(): void };

async function session(ctx: BrokerContext) {
  const live = ctx.mode === 'live';
  const base = live ? 'https://api.tradier.com' : 'https://sandbox.tradier.com';
  const account = identifier(ctx.credentials.accountId);
  const result = record(
    await json(ctx, base + '/v1/accounts/events/session', {
      method: 'POST',
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + identifier(ctx.credentials.accessToken) },
    }),
  );
  const host = live ? 'ws.tradier.com' : 'sandbox-ws.tradier.com';
  return {
    url: 'wss://' + host + '/v1/accounts/events',
    account,
    sessionid: identifier(record(result.stream).sessionid),
  };
}

function subscribe(
  { context, connect }: Pick<Watch, 'context' | 'connect'>,
  acquire: () => boolean,
  release: () => void,
): Group {
  const listeners = new Set<Watch['notify']>();
  let socket: Socket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let delay = 1000;
  let stopped = false;

  function disconnect() {
    clearTimeout(timer);
    if (!socket) return;
    const ws = socket;
    socket = undefined;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close();
    } catch {
      /* 已断线。 */
    }
  }
  function retry() {
    disconnect();
    if (stopped) return;
    timer = setTimeout(() => void start(), delay);
    delay = Math.min(delay * 2, 60_000);
  }
  function heartbeat() {
    clearTimeout(timer);
    timer = setTimeout(retry, 90_000);
  }
  async function start() {
    try {
      const ctx = await context();
      if (stopped) return;
      if (ctx.credentials.streamOrders !== 'STREAM') {
        release();
        return;
      }
      if (!acquire()) {
        timer = setTimeout(() => void start(), 60_000);
        return;
      }
      const { url, sessionid, account } = await session(ctx);
      if (stopped) return;
      const ws = await connect(url);
      if (stopped) {
        ws.close();
        return;
      }
      socket = ws;
      timer = setTimeout(retry, 15_000);
      ws.onclose = ws.onerror = retry;
      ws.onopen = () => {
        try {
          ws.send(JSON.stringify({ events: ['order'], sessionid, excludeAccounts: [] }));
          heartbeat();
        } catch {
          retry();
        }
      };
      ws.onmessage = ({ data }) => {
        if (stopped || ws !== socket) return;
        let row;
        try {
          row = record(parseJson(String(data)));
        } catch {
          return;
        }
        if (row.event !== 'order' && row.event !== 'heartbeat') return;
        delay = 1000;
        heartbeat();
        if (row.event !== 'order' || row.account !== account) return;
        for (const listener of listeners) {
          try {
            listener({ kind: 'order', at: ctx.now() });
          } catch {
            /* 隔离已结束的会话。 */
          }
        }
      };
    } catch {
      retry();
    }
  }
  void start();
  return {
    listeners,
    close() {
      stopped = true;
      release();
      disconnect();
    },
  };
}

/** 每份插件只开一条账户流，按工作区、环境和连接复用。推送仅触发查询，不记成交。 */
export function createWatch(): BrokerWatch {
  const groups = new Map<string, Group>();
  let active: string | undefined;
  return (options) => {
    const { key, notify } = options;
    let group = groups.get(key);
    if (!group) {
      group = subscribe(
        options,
        () => {
          if (active !== undefined && active !== key) return false;
          active = key;
          return true;
        },
        () => {
          if (active === key) active = undefined;
        },
      );
      groups.set(key, group);
    }
    const listener: Watch['notify'] = (event) => notify(event);
    group.listeners.add(listener);
    return () => {
      if (group.listeners.delete(listener) && !group.listeners.size) {
        groups.delete(key);
        group.close();
      }
    };
  };
}
