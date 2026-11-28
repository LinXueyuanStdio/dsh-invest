/**
 * 卡片 id 的拼装与旧 id 迁移。
 *
 * 卡 id = 完整插件名 + `:` + 语义名（local）。插件只声明 local；完整插件名由
 * 宿主从自己的 `ctx.fiber.name` 取，插件不拼前缀。
 *
 * @module dsh-invest-home/shared/card-id
 */

/** 插件声明的语义名。 */
const LOCALS = /^[a-z][a-z0-9-]{0,47}$/;

/** 旧前缀 → 完整插件名。只用于布局一次性迁移，不注册旧 id。 */
export const LEGACY_CARD_OWNERS: Readonly<Record<string, string>> = Object.freeze({
  eastmoney: 'dsh-invest-provider-eastmoney',
  tencent: 'dsh-invest-provider-tencent-finance',
  viben: 'dsh-invest-provider-viben',
  sina: 'dsh-invest-provider-sina',
  'dsh-invest-home': 'dsh-invest-home',
});

/** 卡 id 拼装/校验失败。 */
export class CardIdError extends Error {
  readonly code: 'bad-card-owner' | 'bad-card-local';

  constructor(code: 'bad-card-owner' | 'bad-card-local', message: string) {
    super(message);
    this.name = 'CardIdError';
    this.code = code;
  }
}

/** local 是否合法。 */
export function isCardLocal(value: unknown): value is string {
  return typeof value === 'string' && LOCALS.test(value);
}

/**
 * 拼一个完整的卡 id。
 * @param owner - 完整插件名；不允许含 `:`。
 * @param local - 语义名。
 * @returns `<owner>:<local>`。
 */
export function fullCardId(owner: string, local: string): string {
  if (typeof owner !== 'string' || owner.trim() === '' || owner.includes(':')) {
    throw new CardIdError('bad-card-owner', `插件名不能为空且不能含 ':':${String(owner)}`);
  }
  if (!isCardLocal(local)) {
    throw new CardIdError('bad-card-local', `卡片 local 不合法:${String(local)}`);
  }
  return `${owner}:${local}`;
}

/** 最小插件 context：卡片注册方只需要完整插件名。 */
export interface CardOwnerContext {
  readonly fiber?: { readonly name?: string };
}

/**
 * 从插件 context 自动拼卡 id；插件只传 local。
 * @param ctx - Cordis 插件 context。
 * @param local - 语义名。
 * @returns `<ctx.fiber.name>:<local>`。
 */
export function homeCardId(ctx: CardOwnerContext | undefined, local: string): string {
  const owner = ctx?.fiber?.name;
  if (typeof owner !== 'string' || owner.trim() === '') {
    throw new CardIdError('bad-card-owner', '注册卡片需要插件的 Cordis fiber.name');
  }
  return fullCardId(owner, local);
}

/** 从完整卡 id 取 owner；不认识时 undefined。 */
export function ownerOfCardId(value: string): string | undefined {
  const at = value.indexOf(':');
  if (at <= 0 || at === value.length - 1) return undefined;
  return value.slice(0, at);
}

/** 从完整卡 id 取 local；不认识时 undefined。 */
export function localOfCardId(value: string): string | undefined {
  const at = value.indexOf(':');
  if (at <= 0 || at === value.length - 1) return undefined;
  const local = value.slice(at + 1);
  return isCardLocal(local) ? local : undefined;
}

/** 旧卡 id 的迁移结果。 */
export interface LegacyCardId {
  readonly owner: string;
  readonly local: string;
  readonly id: string;
}

/**
 * 把旧 id 或已是完整 id 的值归一成迁移结果。
 *
 * 旧前缀按 {@link LEGACY_CARD_OWNERS} 换完整插件名；未知前缀原样当 owner
 * （只用于布局里残留的自定义卡，不用于新注册）。
 * @param value - 旧 id 或完整 id。
 * @returns 迁移结果；形状不合法时 undefined。
 */
export function migrateLegacyCardId(value: string): LegacyCardId | undefined {
  const at = value.indexOf(':');
  if (at <= 0 || at === value.length - 1) return undefined;
  const prefix = value.slice(0, at);
  const local = value.slice(at + 1);
  if (!isCardLocal(local)) return undefined;
  const owner = LEGACY_CARD_OWNERS[prefix] ?? prefix;
  try {
    return { owner, local, id: fullCardId(owner, local) };
  } catch {
    return undefined;
  }
}
