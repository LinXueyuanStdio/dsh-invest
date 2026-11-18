/**
 * 全局引导状态与投资画像的文件存储。
 *
 * 两份文件都落在 `$DSH_HOME/invest/`（与 hosts / lake / logs 同一个 home），
 * 因此**不随工作区切换**：引导只出现一次，画像也是「这个用户」的。
 *
 * 写入照抄 `host/settings/store.ts` 的原子写法：临时文件 + `sync` + `rename`。
 * 半份 JSON 比一份旧 JSON 更坏——前者会让下一次读取落进「坏文件」分支。
 *
 * 读坏文件一律降级：引导回 `new`，画像回 `undefined`。这两份状态都不该让
 * 面板打不开；最坏结果只是多弹一次引导。
 *
 * @module dsh-invest/host/onboarding/store
 */

import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  normalizeOnboardingAnswers,
  normalizeOnboardingState,
  normalizeProfile,
  type InvestmentProfile,
  type OnboardingState,
} from '../../shared/onboarding.ts';

/** 存储面。host 路由与宿主动作共用这一份。 */
export interface OnboardingStore {
  /** 读引导状态；缺文件/坏文件都是 `new`。 */
  readOnboarding(): Promise<OnboardingState>;
  /** 写一次状态变更；只接受 `started` / `dismissed`。 */
  writeOnboarding(input: {
    status: 'started' | 'dismissed';
    answers?: OnboardingState['answers'];
  }): Promise<OnboardingState>;
  /** 读画像；缺文件/坏文件都是 `undefined`。 */
  readProfile(): Promise<InvestmentProfile | undefined>;
  /** 整份替换画像；非法输入抛错，不落盘。 */
  writeProfile(profile: InvestmentProfile): Promise<InvestmentProfile>;
}

/** 造 store 的入参。 */
export interface OnboardingStoreOptions {
  /** 目录，通常是 `$DSH_HOME/invest`。 */
  readonly dir: string;
  /** 时钟（测试注入）。 */
  readonly now?: () => Date;
  /** 诊断出口；坏文件与写失败各说一句。 */
  readonly warn?: (message: string) => void;
}

/**
 * 原子写一份 JSON。
 * @param file - 目标文件。
 * @param value - 已归一化的值。
 */
async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const dir = dirname(file);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = join(dir, `.${basename(file)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temp, 'w', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(value, null, 2)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/**
 * 读一份 JSON；缺文件与坏文件都返回 undefined，坏文件另说一句。
 * @param file - 目标文件。
 * @param warn - 诊断出口。
 * @returns 解析结果，或 undefined。
 */
async function readJson(file: string, warn: (message: string) => void): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      warn(`读取 ${file} 失败，按没有处理：${error instanceof Error ? error.message : String(error)}`);
    }
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    warn(`${file} 不是合法 JSON，按没有处理：${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

/**
 * 造一份全局状态存储。
 * @param options - 目录、时钟与诊断出口。
 * @returns 存储面。
 */
export function createOnboardingStore(options: OnboardingStoreOptions): OnboardingStore {
  const onboardingFile = join(options.dir, 'onboarding.json');
  const profileFile = join(options.dir, 'profile.json');
  const now = options.now ?? (() => new Date());
  const warn = options.warn ?? (() => { /* 没有诊断出口时保持安静 */ });

  return {
    async readOnboarding() {
      return normalizeOnboardingState(await readJson(onboardingFile, warn));
    },

    async writeOnboarding(input) {
      if (input.status !== 'started' && input.status !== 'dismissed') {
        throw new TypeError('onboarding status 只能是 started 或 dismissed');
      }
      const answers = input.answers === undefined ? undefined : normalizeOnboardingAnswers(input.answers);
      if (input.answers !== undefined && answers === undefined) {
        throw new TypeError('onboarding answers 不合法');
      }
      const state: OnboardingState = {
        version: 1,
        status: input.status,
        at: now().toISOString(),
        ...(answers === undefined ? {} : { answers }),
      };
      await writeJsonAtomic(onboardingFile, state);
      return state;
    },

    async readProfile() {
      return normalizeProfile(await readJson(profileFile, warn));
    },

    async writeProfile(profile) {
      const normalized = normalizeProfile(profile);
      if (normalized === undefined) throw new TypeError('profile 不合法');
      await writeJsonAtomic(profileFile, normalized);
      return normalized;
    },
  };
}
