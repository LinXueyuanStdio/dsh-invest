/**
 * `<workspace>/.dsh-invest/settings.json` 的存储。
 *
 * 三条与 `chart.json` **刻意不同**的规矩,理由是这份文件的用途不一样:
 *
 * 1. **读不出来就用默认值,不建文件、不备份。** 设置是「用户偏好」而不是「用户
 *    创作」:坏掉时最坏的结果是回到出厂值(还能用),而 chart.json 坏掉会丢画线,
 *    所以那边才需要备份链。这里保留坏文件原样,下一次保存会原子地覆盖它。
 * 2. **写只做临时文件 → rename。** 没有版本号/CAS:设置是整份覆盖,冲突的语义是
 *    「后保存的赢」,与图表文档的 revision 语义不同。
 * 3. **内存缓存是权威。** 本进程内所有读写都经过同一个 store,所以 PUT 之后立刻
 *    GET 必须看到新值;外部手改文件要等进程重启(单用户工作区,可接受)。
 *
 * @module dsh-invest/host/settings/store
 */

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { normalizeSettings, type InvestSettings } from '../../shared/settings.ts';
import { describeError } from '../../shared/errors.ts';

/** 设置存储。 */
export interface SettingsStore {
  /** 读当前设置;文件缺失/损坏时返回出厂值,不抛错。 */
  read(): Promise<InvestSettings>;
  /**
   * 规整并落盘一份设置,返回**落盘后**的那份。
   * @param raw - 任意形状(HTTP 请求体/表单);非法值由 normalize 退回默认。
   */
  write(raw: unknown): Promise<InvestSettings>;
}

/** 构造参数。 */
export interface SettingsStoreOptions {
  /** `settings.json` 的完整路径。 */
  readonly file: string;
  /** 诊断出口(测试可省)。 */
  readonly warn?: (message: string) => void;
}

/** 取错误码(不引 NodeJS.ErrnoException:src 不加载全局 node 类型)。 */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** 临时文件序号:同一进程内两次写不会撞名(跨进程由 pid + UUID 分开)。 */
let tempSequence = 0;

/**
 * 造一个设置存储。
 * @param options - 见 {@link SettingsStoreOptions}。
 * @returns 存储。
 */
export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const { file } = options;
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  /** 内存里的当前设置;写入成功后才推进。 */
  let memory: InvestSettings | undefined;
  /** 串行写队列:两次并发保存的落盘顺序必须与调用顺序一致。 */
  let queue: Promise<unknown> = Promise.resolve();

  /** 把一个写操作挂到链尾。 */
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };

  return {
    async read() {
      if (memory !== undefined) return memory;
      try {
        memory = normalizeSettings(JSON.parse(await readFile(file, 'utf8')));
      } catch (error) {
        // 缺文件是正常的第一次;坏文件要留一句 —— 否则「我明明存了」无从解释。
        if (errorCode(error) !== 'ENOENT') {
          warn(`[dsh-invest] 读取 ${file} 失败,已用默认设置:${describeError(error)}`);
        }
        memory = normalizeSettings(undefined);
      }
      return memory;
    },

    write(raw) {
      return enqueue(async () => {
        const settings = normalizeSettings(raw);
        await mkdir(dirname(file), { recursive: true });
        tempSequence += 1;
        const temp = join(dirname(file), `.${basename(file)}.${process.pid}.${tempSequence}.${randomUUID()}.tmp`);
        try {
          const handle = await open(temp, 'w');
          try {
            await handle.writeFile(`${JSON.stringify(settings, null, 2)}\n`);
            await handle.sync();
          } finally {
            await handle.close();
          }
          await rename(temp, file);
        } catch (error) {
          // 半份设置文件比一份旧设置更坏:临时文件必须清掉再把失败交给调用方。
          await rm(temp, { force: true });
          throw error;
        }
        memory = settings;
        return settings;
      });
    },
  };
}
