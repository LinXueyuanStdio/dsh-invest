/**
 * 凭据字段 —— 一个类型，两个旧定义合并。
 *
 * 之前 `CredentialField`（交易）与 `ExchangeCredentialField`（交易所）字段一样、
 * 名字不同，于是同一个 `apiKey` 在界面与探针里各走一条分支。
 *
 * @module dsh-invest/shared/plugin/credential
 */

import type { LocalizedText } from '../locale.ts';
import type { CredentialKey } from '../ids.ts';

/** 一条凭据输入。 */
export interface CredentialField {
  readonly key: CredentialKey;
  readonly label: LocalizedText;
  readonly secret?: boolean;
  readonly required?: boolean;
  readonly placeholder?: LocalizedText;
}

/**
 * 一次操作拿到的凭据值。
 *
 * 键是 `CredentialField.key`；值只在调用点存在，不落任何字段、不进日志、不进
 * `descriptor`。
 */
export type Credentials = Readonly<Record<string, string>>;
