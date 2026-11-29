/**
 * 打开投资面板时先落哪一页。
 *
 * 优先级：**显式导航** > **上次那一页**（仍注册着）> **导航第一项** > `chart`。
 *
 * 为什么不是「永远第一项」：首页是 `order: 0`，但一个天天盯图的人不该每次启动
 * 都被丢回首页。为什么不是「永远上次」：第一次打开没有上次，而首次落点必须是
 * 首页（或没有首页插件时的 chart）。两条合起来才同时满足「首开见首页」和
 * 「之后回到我在看的那页」。
 *
 * 子插件页（自选/首页）的客户端入口比核心晚挂：落点那一刻导航表里往往只有
 * core 的 chart。所以「上次那页还没注册」不能被当成「它没了」—— 先按第一项
 * 显示，等它回来再补落，期间也不写默认页覆盖记录。
 *
 * `chart` 同时是壳的初始值（`ui.ensure` 的旧语义）与「还没落点」的标记：
 * 一旦壳路径不是 `chart`，说明别的入口（宿主导航、页面自己）已经决定了落点，
 * 这里就不再抢。
 *
 * @module dsh-invest/client/landing
 */

import { readLastPath, writeLastPath } from './path-storage.ts';

/** 落点需要的壳面。 */
export interface LandingShell {
  getSnapshot(): { path: string };
  setPath(path: string): void;
  subscribe(listener: () => void): () => void;
}

/** 落点需要的导航面。 */
export interface LandingNav {
  list(): readonly { id: string; order?: number }[];
  has(id: string): boolean;
  subscribe(listener: () => void): () => void;
}

/** 落点需要的存储面（测试注入）。 */
export interface LandingStorage {
  read(): string | undefined;
  write(path: string): void;
}

/** 壳的初始路径；等于它表示「还没人决定过落点」。 */
const INITIAL_PATH = 'chart';

/**
 * 装上默认落点与「记住上次路径」。
 * @param deps - 壳、导航表与可注入的存储。
 * @returns 幂等 disposer；取消两个订阅。
 */
export function adoptLandingPath(deps: {
  readonly shell: LandingShell;
  readonly nav: LandingNav;
  readonly storage?: LandingStorage;
}): () => void {
  const { shell, nav } = deps;
  const storage: LandingStorage = deps.storage ?? { read: readLastPath, write: writeLastPath };
  let landed = false;
  let disposed = false;
  /** 这次落点是不是「没有存过路径，拿了第一项」。只有这种情况允许被更靠前的新页面替换。 */
  let chosenByDefault = false;
  /** 用户自己切过页之后，任何自动落点都停止。 */
  let userNavigated = false;
  /** 刚刚由这里写入、正在等壳回调的路径。 */
  let expected: string | undefined;
  /** 存过、但还没注册的页面（子插件入口可能晚于落点到达）。 */
  let pending: string | undefined;
  let storageRead = false;

  /** 读一次记录；记录里的页面可能还没注册，先记在 `pending` 里等它。 */
  const readStored = (): void => {
    if (storageRead) return;
    storageRead = true;
    try {
      pending = storage.read();
    } catch {
      pending = undefined;
    }
  };

  /** 把当前路径写回存储；只在落点之后、未 dispose、记录还没有着落时生效。 */
  const persist = (): void => {
    if (!landed || disposed || pending !== undefined) return;
    storage.write(shell.getSnapshot().path);
  };

  /** 按 `order` 取某一项；没写 order 的按 0（与导航组排序同一条约定）。 */
  const orderOf = (id: string): number => nav.list().find((entry) => entry.id === id)?.order ?? 0;

  /** 切过去并记下「这一跳是自己干的」，免得被当成用户导航。 */
  const adopt = (id: string): void => {
    expected = id;
    shell.setPath(id);
  };

  /** 尝试落点；首页可能比壳晚注册，所以每次导航表变化都试一次。 */
  const land = (): void => {
    if (disposed) return;
    const list = nav.list();
    if (!landed) {
      if (shell.getSnapshot().path !== INITIAL_PATH) {
        // 别的入口已经切过页：尊重它，并开始记住后续变化。
        landed = true;
        return;
      }
      readStored();
      if (pending !== undefined && nav.has(pending)) {
        const target = pending;
        pending = undefined;
        landed = true;
        adopt(target);
        return;
      }
      if (list[0] === undefined) return;
      landed = true;
      chosenByDefault = true;
      adopt(list[0].id);
      return;
    }
    /*
     * 已经落过点。存过的页面晚到就补落；它还没到时先让「更靠前的第一项」
     * （典型：首页以 order 0 晚注册）顶一会儿，但它回来之后仍然优先。
     */
    if (userNavigated) return;
    if (pending !== undefined && nav.has(pending)) {
      const target = pending;
      pending = undefined;
      chosenByDefault = false;
      adopt(target);
      return;
    }
    if (!chosenByDefault) return;
    const first = list[0];
    if (first === undefined || first.id === shell.getSnapshot().path) return;
    if ((first.order ?? 0) >= orderOf(shell.getSnapshot().path)) return;
    adopt(first.id);
  };

  const offShell = shell.subscribe(() => {
    const current = shell.getSnapshot().path;
    if (expected !== undefined && current === expected) {
      expected = undefined;
    } else if (landed) {
      userNavigated = true;
      pending = undefined;
    }
    persist();
  });
  const offNav = nav.subscribe(land);
  land();

  return () => {
    disposed = true;
    offNav();
    offShell();
  };
}
