/**
 * 在加载 ws 前关闭可选原生加速包。Windows 上 bufferutil / utf-8-validate 一旦被加载，
 * 目录就被进程锁住，插件升级时 pnpm 无法替换，因此强制 ws 使用纯 JavaScript 实现。
 */
if (process.platform === 'win32') {
  process.env.WS_NO_BUFFER_UTIL ??= '1';
  process.env.WS_NO_UTF_8_VALIDATE ??= '1';
}

const ws = await import('ws');

export const WebSocket = ws.WebSocket;
export const WebSocketServer = ws.WebSocketServer;
