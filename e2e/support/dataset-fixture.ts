import { expect, type Page } from '@playwright/test';

interface SceneSnapshot<T> {
  source?: string;
  asOf: number;
  data: T;
}

/** 只取当前场景、当前参数窗口的持久化帧。 */
export async function readSceneSnapshot<T>(
  page: Page,
  scene: string,
  params: Record<string, string | number> = {},
): Promise<SceneSnapshot<T> | undefined> {
  return page.evaluate(async ({ scene, params }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('dsh-invest:datasets');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      if (!db.objectStoreNames.contains('records')) return undefined;
      return await new Promise<SceneSnapshot<T> | undefined>((resolve, reject) => {
        const request = db.transaction('records').objectStore('records').openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve(undefined);
          const row = cursor.value;
          if (row.via === 'scene' && row.dataset === scene
            && Object.entries(params).every(([key, value]) => row.params[key] === value)) {
            return resolve({ source: row.source, asOf: row.asOf, data: row.data });
          }
          cursor.continue();
        };
      });
    } finally {
      db.close();
    }
  }, { scene, params });
}

/** 在同一次读取中核对订阅写入的帧和时间，避免断言后重读拿到下一帧。 */
export async function waitForSceneSnapshot(
  page: Page, scene: string, expected: Partial<SceneSnapshot<unknown>>,
  params: Record<string, string | number> = {},
): Promise<SceneSnapshot<unknown>> {
  let frame: SceneSnapshot<unknown> | undefined;
  await expect.poll(async () => {
    frame = await readSceneSnapshot(page, scene, params);
    return frame;
  }, { message: `等待 ${scene} 的订阅快照写入 IndexedDB` }).toMatchObject(expected);
  return frame!;
}

/** 只替换命中的 dataset 订阅，其他消息交给真实宿主。返回 Promise 可延迟首帧，push 可模拟换源后的推送。 */
export async function routeDataset(
  page: Page,
  lookup: (id: string, params: Record<string, unknown>, push: (payload: unknown, source: string, stale?: true) => void) => unknown,
  sources: Readonly<Record<string, string>> = {},
): Promise<void> {
  await page.routeWebSocket(/\/dsh-invest\/mux(?:\?|$)/, socket => {
    const server = socket.connectToServer();
    const frames = new Map<string, { payload: unknown; source: string | undefined }>();
    let seq = 0;
    function sendFrame(id: string, payload: unknown, source: string | undefined, stale?: true) {
      socket.send(JSON.stringify({ ch: 'frame', id, seq: ++seq, payload, source, stale, asOf: Date.now() }));
    }
    socket.onMessage(async message => {
      let decoded;
      try { decoded = JSON.parse(message.toString()); } catch { return server.send(message); }
      const { ch, id, kind, key } = decoded;
      if (ch === 'sub' && kind === 'dataset' && typeof key?.dataset === 'string') {
        const payload = lookup(key.dataset, key.params ?? {}, (payload, source, stale) => {
          if (frames.has(id)) sendFrame(id, payload, source, stale);
        });
        if (payload !== undefined) {
          frames.set(id, { payload, source: sources[key.dataset] });
          socket.send(JSON.stringify({ ch: 'ack', id, mode: 'stream' }));
        }
      }
      if (!frames.has(id)) return server.send(message);
      if (ch === 'unsub') frames.delete(id);
      if (ch === 'sub' || ch === 'refresh') {
        const pending = frames.get(id)!;
        const payload = pending.payload instanceof Promise ? await pending.payload : pending.payload;
        if (frames.get(id) !== pending) return;
        sendFrame(id, payload, pending.source);
      }
    });
  });
}
