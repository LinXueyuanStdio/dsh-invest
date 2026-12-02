/**
 * 面板可见性（资产包内的一份）。
 *
 * 客户端插件按包各自打包，不能 value-import 核心的 `dsh-invest/client`。
 * 观察挂载元素与文档可见性：任何一个不可见就停订阅，恢复时重订。
 *
 * @module dsh-invest-asset/client/visibility
 */

/** 可见性面。 */
export interface PanelVisibility {
  isVisible(): boolean;
  subscribe(listener: (visible: boolean) => void): () => void;
  dispose(): void;
}

/**
 * 观察一个元素的可见性。
 * @param element - 取当前挂载元素；还没挂时返回 null。
 * @returns 可见性面。
 */
export function observePanelVisibility(element: () => HTMLElement | null): PanelVisibility {
  const listeners = new Set<(visible: boolean) => void>();
  let intersecting = true;
  let disposed = false;
  let observer: IntersectionObserver | undefined;
  let observed: HTMLElement | null = null;

  const environmentVisible = (): boolean => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    return true;
  };

  const current = (): boolean => !disposed && intersecting && environmentVisible();

  const notify = (): void => {
    if (disposed) return;
    const value = current();
    for (const listener of [...listeners]) {
      try {
        listener(value);
      } catch {
        /* 一个订阅者抛错不该让其余的收不到 */
      }
    }
  };

  const intersect = (visible: boolean): void => {
    if (visible === intersecting) return;
    intersecting = visible;
    notify();
  };

  const attach = (): void => {
    if (disposed) return;
    const node = element();
    if (node === observed) return;
    observer?.disconnect();
    observed = node;
    if (node === null || typeof IntersectionObserver !== 'function') {
      intersect(true);
      return;
    }
    observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last !== undefined) intersect(last.isIntersecting);
    });
    observer.observe(node);
  };

  const onEnvironmentChange = (): void => { notify(); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onEnvironmentChange);
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onEnvironmentChange);
    window.addEventListener('blur', onEnvironmentChange);
    window.addEventListener('online', onEnvironmentChange);
    window.addEventListener('offline', onEnvironmentChange);
  }
  attach();

  return {
    isVisible: current,
    subscribe(listener) {
      listeners.add(listener);
      listener(current());
      attach();
      return () => { listeners.delete(listener); };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      observer?.disconnect();
      observer = undefined;
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onEnvironmentChange);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onEnvironmentChange);
        window.removeEventListener('blur', onEnvironmentChange);
        window.removeEventListener('online', onEnvironmentChange);
        window.removeEventListener('offline', onEnvironmentChange);
      }
    },
  };
}
