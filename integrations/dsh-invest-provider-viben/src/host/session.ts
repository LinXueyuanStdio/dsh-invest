/**
 * 会话存储:**只活在本进程内存里**,不落盘、不进日志。
 *
 * 为什么不做持久化:这是用户 Viben 账号的会话 cookie,写盘等于在本机留一份长期
 * 凭据;而宿主重启后重新登录一次的成本很低。进程退出即失效。
 *
 * @module dsh-invest-provider-viben/host/session
 */

import type { VibenUser } from '../shared/wire.ts';

/** 一条活着的会话。 */
export interface HostSession {
  /** 原样发给上游的 `Cookie` 头(只含 session)。 */
  readonly cookie: string;
  readonly user: VibenUser;
}

/** 会话存储面。 */
export interface SessionStore {
  get(): HostSession | undefined;
  set(session: HostSession): void;
  clear(): void;
}

/**
 * 造一个内存会话存储。
 * @returns 存储面。
 */
export function createSessionStore(): SessionStore {
  let current: HostSession | undefined;
  return {
    get: () => current,
    set(session) { current = session; },
    clear() { current = undefined; },
  };
}
