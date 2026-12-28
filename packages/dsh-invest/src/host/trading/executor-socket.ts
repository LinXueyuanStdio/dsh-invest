import { createMuxServer, type MuxOpener, type MuxSocket } from '../mux/server.ts';
import { accessFailure, executorCall, fields, linkedView, type ExecutorAccess } from './executor-access.ts';

/** Scope the existing multiplexer to execution streams. Never attach the browser action lane. */
export function attachExecutorSocket(socket: MuxSocket, access: ExecutorAccess, open: MuxOpener) {
  let strategySessionId: string | undefined;
  let closed = false;
  let handshake = false;
  let pending = 0;
  let work = Promise.resolve();
  const mux = createMuxServer({
    async open(request) {
      const key = fields(request.key);
      if ((request.kind !== 'exec-view' && request.kind !== 'exec-journal')
        || key['sessionId'] !== access.executorSessionId || !await access.current()) {
        throw new Error('forbidden subscription');
      }
      await linkedView(access, strategySessionId);
      return open({ ...request, workspace: access.workspace, sessionId: undefined });
    },
  });
  let receive: (data: unknown) => void = () => {};
  // A journal burst can outlive the binding. Recheck each bounded batch before
  // forwarding it, including when the peer never sends another request.
  const outbound: string[] = [];
  let flushing = false;
  async function flush() {
    flushing = true;
    try {
      while (outbound.length && !closed) {
        const batch = outbound.splice(0);
        if (strategySessionId) await linkedView(access, strategySessionId);
        if (!await access.current()) return socket.close();
        if (!closed) for (const data of batch) socket.send(data);
      }
    } finally {
      flushing = false;
    }
  }
  // Feed only validated control and subscription frames to the mux.
  mux.attach({
    send(data) {
      if (closed) return;
      if (outbound.length >= 128) return socket.close();
      outbound.push(data);
      if (!flushing) void flush().catch(() => socket.close());
    },
    close: () => socket.close(),
    ping: () => socket.ping?.(),
    get bufferedAmount() { return socket.bufferedAmount; },
    on(event, listener) {
      if (event === 'message') receive = listener as typeof receive;
      else socket.on(event as 'close', listener as () => void);
    },
  });
  const heartbeat = setInterval(() => {
    void (async () => {
      if (!await access.current()) return socket.close();
      if (strategySessionId) await linkedView(access, strategySessionId);
    })().catch(() => socket.close());
  }, 2000);
  socket.on('error', () => socket.close());
  socket.on('close', () => {
    closed = true;
    clearInterval(heartbeat);
    mux.close();
  });

  async function processFrame(raw: unknown) {
    if (closed || !await access.current()) return socket.close();
    const frame = fields(JSON.parse(String(raw)));
    if (frame['ch'] === 'hello' && !handshake && frame['protocol'] === 2) {
      handshake = true;
      receive(raw);
      return;
    }
    if (!handshake) return socket.close();
    if (frame['ch'] === 'sub' || frame['ch'] === 'unsub') {
      await linkedView(access, strategySessionId);
      receive(JSON.stringify({ ...frame, workspace: access.workspace }));
      return;
    }
    const requestId = frame['id'];
    const actionName = frame['name'];
    if (frame['ch'] !== 'call' || typeof requestId !== 'string' || typeof actionName !== 'string') return socket.close();
    try {
      const args = fields(frame['args']);
      const result = await executorCall(access, strategySessionId, actionName, args);
      if (closed || !await access.current()) return socket.close();
      if (actionName === 'executor.link') strategySessionId = String(fields(result)['strategySessionId']);
      socket.send(JSON.stringify({ ch: 'result', id: requestId, result }));
      if (actionName === 'executor.unlink') socket.close();
    } catch (error) {
      const { code } = accessFailure(error);
      socket.send(JSON.stringify({ ch: 'result', id: requestId, result: { ok: false, code } }));
    }
  }

  socket.on('message', raw => {
    if (++pending > 64) return socket.close();
    work = work.then(() => processFrame(raw)).catch(() => socket.close()).finally(() => { pending--; });
  });
  return () => socket.close();
}
