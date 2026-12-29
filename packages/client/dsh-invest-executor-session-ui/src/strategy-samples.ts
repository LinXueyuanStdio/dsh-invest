import type { StrategyLink } from 'dsh-invest-executor-api';

export const transports = ['REST', 'WebSocket', 'CLI'] as const;
export type Transport = typeof transports[number];

export function connectionSample(transport: Transport, origin: string, executorSessionId: string,
  strategy: StrategyLink, summary: string): string {
  const { strategySessionId } = strategy;
  const report = { kind: 'status', summary };
  const commands = [
    ['link', { strategy }],
    ['read_snapshot', { detail: 'full' }],
    ['report', { report }],
  ] as const;
  if (transport === 'CLI') {
    const calls = commands.map(([operation, args]) => {
      const input = JSON.stringify({ executorSessionId, ...args }).replaceAll("'", "''");
      return `dsh-invest call executor.${operation} --json --args '${input}'
if ($LASTEXITCODE -ne 0) { throw 'executor.${operation}' }`;
    });
    return `$previous = $env:EXECUTOR_SESSION_API_KEY
try {
$env:EXECUTOR_SESSION_API_KEY = Read-Host 'API Key' -MaskInput
if (!$env:EXECUTOR_SESSION_API_KEY) { throw 'API Key' }
$env:DSH_INVEST_URL = '${origin}'
$env:DSH_STRATEGY_SESSION_ID = '${strategySessionId}'

${calls.join('\n')}
} finally {
  $env:EXECUTOR_SESSION_API_KEY = $previous
}`;
  }
  const auth = 'key = getpass.getpass("API Key: ")';
  if (transport === 'WebSocket') {
    const frames = commands.map(([operation, args], index) => ({
      ch: 'call', id: String(index + 1), name: 'executor.' + operation, args: { executorSessionId, ...args },
    }));
    return `import getpass, json
from websockets.sync.client import connect

${auth}
url = "${origin.replace(/^http/, 'ws')}/dsh-invest/mux"
headers = {"Authorization": "Bearer " + key}
with connect(url, additional_headers=headers, open_timeout=15) as ws:
    ws.send(json.dumps({"ch": "hello", "protocol": 2, "revision": "external"}))
    if json.loads(ws.recv(timeout=15))["ch"] != "ready":
        raise RuntimeError("expected ready")
    for call in ${JSON.stringify(frames, null, 2).replaceAll('\n', '\n    ')}:
        ws.send(json.dumps(call))
        while True:
            frame = json.loads(ws.recv(timeout=15))
            if frame["ch"] == "result" and frame["id"] == call["id"]:
                result = frame["result"]
                if result.get("ok") is False:
                    raise RuntimeError(result.get("code"))
                print(call["name"], result.get("asOfSeq", "OK"))
                break`;
  }
  const target = new URL(origin);
  const base = '/dsh-invest/executor-sessions/' + executorSessionId;
  return `import getpass, http.client, json

${auth}
headers = {
    "Authorization": "Bearer " + key,
    "X-Strategy-Session-Id": "${strategySessionId}",
    "Content-Type": "application/json",
}
strategy = ${JSON.stringify(strategy, null, 2)}

def request(path, data=None):
    conn = http.client.${target.protocol === 'https:' ? 'HTTPS' : 'HTTP'}Connection("${target.host}", timeout=15)
    try:
        body = json.dumps(data) if data else None
        conn.request("POST" if data else "GET", path, body, headers)
        response = conn.getresponse()
        if not 200 <= response.status < 300:
            raise RuntimeError(response.status, path)
        return json.load(response)
    finally:
        conn.close()

request("${base}/link", {"strategy": strategy})
view = request("${base}?detail=full")
print([(a["accountId"], a["mode"]) for a in view["accounts"]])
request("${base}/report", {"report": ${JSON.stringify(report)}})`;
}
