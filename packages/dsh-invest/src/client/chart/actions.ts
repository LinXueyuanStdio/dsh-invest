/**
 * 五个 `chart.*` 客户端动作。
 *
 * 动作是注册表里的普通条目 —— 宿主通过 websocket 下发名字与参数,壳(`shell.ts`)
 * 负责 ready/只读/超时,执行体只做三件事:调控制器、按 revision 提交文档、把结果
 * 收成 agent 能读的形状。所以这里不持有任何宿主服务,也**不发 HTTP**:文档客户端
 * 是从壳里传进来的。
 *
 * 失败一律**抛**带 `code` 的错误(壳把它翻译成 `ActionResult`)。用异常而不是返回
 * 联合类型,是因为一条动作里有四五个可能失败的步骤,每个调用点都判一次会漏掉一处 ——
 * 而漏掉的那一处会以一个"成功"的 undefined 回到 agent 手里。
 *
 * 写动作的顺序是刻意的:**先提交文档,成功后才动画布**。反过来(先动画布再提交)
 * 在提交失败时会留下「界面已经切了、文档没变」的状态;下一次读取把它纠正回去,
 * 用户看到的是随机跳变。画布只是文档的显示面,所以提交是唯一的推进点。
 *
 * 一处例外是**提交成功之后**画布没跟上(`apply_script` 的 `addStudy`,以及
 * `set_symbol` / `set_timeframe` 的换市场):那时文档已经是正确的,报一个可重试的
 * 失败只会让调用方再提交一遍 —— 与「失败路径 chart.json 一个字节不动」直接矛盾。
 * 所以回成功 + `displayed: false` + `warning`,让调用方知道「文档里有、屏幕上没有」。
 *
 * @module dsh-invest/client/chart/actions
 */

import {
  isActionErrorCode,
  type ActionErrorCode,
  type InvestAction,
} from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import type { ChartDocument, Study } from '../../shared/document.ts';
import type { EngineBar, EngineOutput, EnginePlot, EngineWarning } from '../../shared/engines.ts';
import type { EngineRegistry } from '../../shared/engines/registry.ts';
import { describeError } from '../../shared/errors.ts';
import type { ChartController } from './controller.ts';
import type { DocumentsClient, ReadResult } from '../shell.ts';

/** 动作失败时抛出的错误:`code` 来自封闭集合,可选携带撞车时的当前 revision。 */
export type ChartActionError = Error & {
  readonly code: ActionErrorCode;
  readonly revision?: number;
};

/**
 * 造一条带失败码的错误。
 *
 * @param code - 封闭集合里的失败码(壳据此决定是否可重试)。
 * @param message - 给人看的一句话。
 * @param revision - `stale-revision` 时带上撞见的当前 revision。
 * @returns 错误。
 */
export function actionError(
  code: ActionErrorCode,
  message: string,
  revision?: number,
): ChartActionError {
  const error = new Error(message) as Error & { code: ActionErrorCode; revision?: number };
  error.code = code;
  if (revision !== undefined) error.revision = revision;
  return error;
}

/** 一条投影出来的指标线。 */
export interface ChartProjectionSeries {
  title: string;
  /** 最后一个有限值;没有有限值时为 null。 */
  last: number | null;
  min: number | null;
  max: number | null;
  /** 相对第一个有限值的百分比变化;首值为 0 或没有有限值时 null。 */
  changePct: number | null;
  /** 这条线的点数(通常等于 bar 数;脚本多给/少给时以值为准)。 */
  bars: number;
  /** 最后 N 个原始值(含 null:对齐比填补更重要)。 */
  tail: (number | null)[];
}

/** 相邻两条线在某一根 bar 上的穿越。 */
export interface ChartProjectionCrossing {
  /** 穿越发生的 bar 时间(epoch 毫秒)。 */
  time: number;
  kind: 'up' | 'down';
  titles: [string, string];
}

/** `run_script` / `apply_script` 的返回形状。 */
export interface ChartProjection {
  series: ChartProjectionSeries[];
  crossings: ChartProjectionCrossing[];
  warnings: EngineWarning[];
}

/** 动作注册所需的依赖。 */
export interface ChartActionDeps {
  readonly actions: ActionRegistry;
  readonly engines: EngineRegistry;
  /** 取当前控制器;页面还没挂载时是 undefined。 */
  readonly controller: () => ChartController | undefined;
  readonly documents: DocumentsClient;
}

/** 默认取最后 3 个值;上限 500 与参数 schema 的上限一致。 */
const DEFAULT_TAIL = 3;
const MAX_TAIL = 500;

/** 只认真正的有限数:null、NaN、±Infinity 都不参与统计。 */
function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 把 `last` 收进 [1, 500]。
 *
 * 非有限值按缺省处理:`slice(-NaN)` 在 JS 里等于 `slice(0)` —— 一个坏参数会
 * 静默把整条线塞进 tail,而这是 JSON 响应里最容易没人发现的那种膨胀。
 */
function tailCount(last: number | undefined): number {
  if (last === undefined || !Number.isFinite(last)) return DEFAULT_TAIL;
  return Math.max(1, Math.min(MAX_TAIL, Math.floor(last)));
}

/** 一条线的统计量。 */
function summarize(finite: readonly number[]): Pick<ChartProjectionSeries, 'last' | 'min' | 'max' | 'changePct'> {
  const first = finite[0];
  // 没有有限值不是"统计结果为 NaN",而是"统计不可用" —— 两者在 JSON 里长得一样,
  // 但 null 会让上层的「有数据吗」判断成立,NaN 会让所有比较静默为假。
  if (first === undefined) return { last: null, min: null, max: null, changePct: null };
  let min = first;
  let max = first;
  let latest = first;
  for (const value of finite) {
    min = Math.min(min, value);
    max = Math.max(max, value);
    latest = value;
  }
  return {
    last: latest,
    min,
    max,
    // 首值为 0 时百分比没有定义:给 0 会被读成"没涨",给 Infinity 会进 JSON 变成 null。
    changePct: first === 0 ? null : ((latest - first) / Math.abs(first)) * 100,
  };
}

/** 相邻两条线在每根 bar 上的符号翻转。 */
function projectCrossings(
  plots: readonly EnginePlot[],
  bars: readonly EngineBar[],
): ChartProjectionCrossing[] {
  const crossings: ChartProjectionCrossing[] = [];
  let previous: EnginePlot | undefined;
  for (const plot of plots) {
    if (previous !== undefined) {
      const length = Math.min(previous.values.length, plot.values.length);
      // 0 表示"还没有方向":相等或缺失点不改变方向,所以它们不重置 previousSign。
      let previousSign = 0;
      for (let index = 0; index < length; index += 1) {
        const left = previous.values[index];
        const right = plot.values[index];
        if (!isFiniteNumber(left) || !isFiniteNumber(right)) continue;
        const sign = Math.sign(left - right);
        if (sign === 0) continue;
        const bar = bars[index];
        if (previousSign !== 0 && sign !== previousSign && bar !== undefined) {
          crossings.push({
            time: bar.time,
            kind: sign > 0 ? 'up' : 'down',
            titles: [previous.title, plot.title],
          });
        }
        previousSign = sign;
      }
    }
    previous = plot;
  }
  return crossings;
}

/**
 * 把引擎产出投影成 agent 读得懂的形状。
 *
 * @param output - 引擎产出。
 * @param bars - 与产出对齐的 bars(只用来给穿越打时间)。
 * @param opts - `last` 决定 tail 长度,缺省 3,上限 500。
 * @returns 投影。
 */
export function projectOutput(
  output: EngineOutput,
  bars: readonly EngineBar[],
  opts: { last?: number } = {},
): ChartProjection {
  const tailLength = tailCount(opts.last);
  return {
    series: output.plots.map((plot) => ({
      title: plot.title,
      ...summarize(plot.values.filter(isFiniteNumber)),
      bars: plot.values.length,
      tail: plot.values.slice(-tailLength),
    })),
    crossings: projectCrossings(output.plots, bars),
    warnings: output.warnings ?? [],
  };
}

/** 参数必须是对象;否则调用方给的东西连"哪个字段错了"都说不出来。 */
function argsRecord(args: unknown): Record<string, unknown> {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw actionError('bad-args', '动作参数必须是对象。');
  }
  return args as Record<string, unknown>;
}

/** 取必填的非空字符串。 */
function requiredString(args: unknown, key: string): string {
  const value = argsRecord(args)[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw actionError('bad-args', `参数 ${key} 必须是非空字符串。`);
  }
  return value;
}

/** 取可选的整数字段,并校验范围(与参数 schema 一致)。 */
function optionalInteger(args: unknown, key: string, min: number, max: number): number | undefined {
  const value = argsRecord(args)[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw actionError('bad-args', `参数 ${key} 必须是 ${min}..${max} 的整数。`);
  }
  return value;
}

/** 取可选的字符串字段。 */
function optionalString(args: unknown, key: string): string | undefined {
  const value = argsRecord(args)[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw actionError('bad-args', `参数 ${key} 必须是字符串。`);
  return value;
}

/** 控制器不在 = 页面没挂载;重试有意义,所以不是 client-unavailable。 */
function requireController(deps: ChartActionDeps): ChartController {
  const controller = deps.controller();
  if (controller === undefined) {
    throw actionError('ui-not-ready', '图表页还没挂载控制器(打开 chart 页后重试)。');
  }
  return controller;
}

/**
 * 读文档。
 *
 * 读失败在这里折成 `not-implemented`:文档路由要么还没接(计划 03 之前的部署),
 * 要么返回了形状不符的东西 —— 两者都不是"再试一次就好",而壳对未知异常只给
 * `script-error`,那会把「文档面没接」误报成「脚本写错了」。
 */
async function readChart(documents: DocumentsClient): Promise<ReadResult> {
  try {
    return await documents.read();
  } catch (error) {
    throw actionError('not-implemented', `读取图表文档失败:${describeError(error)}`);
  }
}

/** 提交并返回新 revision;失败按码抛出。 */
async function commitChart(
  documents: DocumentsClient,
  patch: Partial<ChartDocument>,
  baseRevision: number,
): Promise<number> {
  const result = await documents.commit(patch, baseRevision);
  if (result.ok) return result.revision;
  if ('revision' in result) {
    throw actionError(
      'stale-revision',
      `文档已被其他窗口更新(revision ${String(result.revision)}),请重试。`,
      result.revision,
    );
  }
  // 文档客户端可能返回封闭集合之外的码(它面向 HTTP,不面向动作)。原样透传一个
  // 陌生码会让壳落到 script-error,把存储故障说成脚本故障;折成 not-implemented
  // 至少如实表达"文档面没在正常工作"。
  throw actionError(
    isActionErrorCode(result.code) ? result.code : 'not-implemented',
    `提交图表文档失败:${result.message}`,
  );
}

/** 跑引擎;编译/运行失败统一是 script-error(说明里保留引擎给的行号)。 */
async function runEngine(
  engine: { run(source: string, bars: readonly EngineBar[]): Promise<EngineOutput> },
  source: string,
  bars: readonly EngineBar[],
): Promise<EngineOutput> {
  try {
    return await engine.run(source, bars);
  } catch (error) {
    throw actionError('script-error', describeError(error));
  }
}

/** 取 pine 引擎;没有就是 engine-missing(装子插件能解决,不是重试能解决的)。 */
function requireEngine(deps: ChartActionDeps) {
  const engine = deps.engines.get('pine');
  if (engine === undefined) {
    throw actionError('engine-missing', '没有注册 pine 引擎(安装 pine 引擎插件后重试)。');
  }
  return engine;
}

/**
 * 写动作的公共骨架:读文档 → 提交 → 成功后才动画布。
 *
 * 提交是唯一推进点:提交失败时不碰画布,画布与文档不会分叉。反过来,提交成功之后
 * 画布没跟上**不是**动作失败:文档已经写成,重试只会再提交一遍。
 *
 * @param deps - 动作依赖。
 * @param patch - 要提交的字段。
 * @param apply - 提交成功后的画布动作。
 * @returns 新 revision;画布没跟上时带 `displayed: false` 与 `warning`。
 */
async function commitThenApply(
  deps: ChartActionDeps,
  patch: Partial<ChartDocument>,
  apply: (controller: ChartController) => Promise<void>,
): Promise<{ revision: number; displayed?: boolean; warning?: string }> {
  const controller = requireController(deps);
  const read = await readChart(deps.documents);
  const revision = await commitChart(deps.documents, patch, read.revision);
  try {
    await apply(controller);
  } catch (error) {
    // 文档已经提交成功:这里抛错会让 agent 重试,而重试会用一个新 revision 再提交
    // 同样的内容。所以只说"画布没跟上",让调用方刷新页面而不是重试。
    return {
      revision,
      displayed: false,
      warning: '已写入文档,但画布未能切换;刷新页面即可,不要重试该动作'
        + `(${describeError(error)})`,
    };
  }
  return { revision };
}

/** 标题优先级:显式且非空的 title > 第一个 plot 的标题 > `Pine`。 */
function studyTitle(title: string | undefined, output: EngineOutput): string {
  // 空标题不是"用户要一个无名指标":它几乎总是"上游没给",回退到 plot 标题
  // 比在列表里显示一行空白更有用。
  if (title !== undefined && title.length > 0) return title;
  return output.plots[0]?.title ?? 'Pine';
}

/**
 * 注册六个 chart 动作。
 *
 * @param deps - 动作/引擎注册表、控制器入口与文档客户端。
 * @returns 注销全部五条的 disposer。
 */
export function registerChartActions(deps: ChartActionDeps): () => void {
  const actions: InvestAction[] = [
    {
      name: 'chart.get_state',
      side: 'client',
      title: '读取图表状态(文档、revision、数据来源)',
      args: { type: 'object' },
      autoOpen: 'chart',
      idempotency: 'pure',
      timeoutMs: 20000,
      async run() {
        requireController(deps);
        const read = await readChart(deps.documents);
        return {
          document: read.document,
          revision: read.revision,
          source: read.source,
          // 宿主适配器的标的带 `.HOST:`,数据来自本地文件而不是公共数据源 ——
          // agent 需要这个区别来判断「拿不到数据」该怪谁。大小写不敏感:文档里的
          // provider 段可以是 `BINANCE.HOST:` 也可以是 `binance.host:`。
          sourceKind: read.document.symbol.toUpperCase().includes('.HOST:') ? 'host' : 'direct',
        };
      },
    },
    {
      name: 'chart.screenshot',
      side: 'client',
      title: '截取当前图表(PNG,供 agent 查看)',
      args: { type: 'object' },
      autoOpen: 'chart',
      idempotency: 'pure',
      timeoutMs: 20000,
      async run() {
        const dataUrl = requireController(deps).screenshot();
        if (dataUrl === null) {
          throw actionError('ui-not-ready', '当前渲染器不支持截图,或画布还没画完(可重试)。');
        }
        return { dataUrl };
      },
    },
    {
      name: 'chart.set_symbol',
      side: 'client',
      title: '切换标的并保存',
      args: {
        type: 'object',
        required: ['symbol'],
        properties: { symbol: { type: 'string' } },
      },
      autoOpen: 'chart',
      idempotency: 'mutable',
      async run(args) {
        const symbol = requiredString(args, 'symbol');
        return commitThenApply(deps, { symbol }, (controller) => controller.setSymbol(symbol));
      },
    },
    {
      name: 'chart.set_timeframe',
      side: 'client',
      title: '切换周期并保存',
      args: {
        type: 'object',
        required: ['timeframe'],
        properties: { timeframe: { type: 'string' } },
      },
      autoOpen: 'chart',
      idempotency: 'mutable',
      async run(args) {
        const timeframe = requiredString(args, 'timeframe');
        return commitThenApply(
          deps,
          { timeframe },
          (controller) => controller.setTimeframe(timeframe),
        );
      },
    },
    {
      name: 'chart.run_script',
      side: 'client',
      title: '在当前图上运行脚本并返回投影',
      args: {
        type: 'object',
        required: ['source'],
        properties: {
          source: { type: 'string' },
          last: { type: 'integer', minimum: 1, maximum: 500 },
        },
      },
      autoOpen: 'chart',
      idempotency: 'pure',
      timeoutMs: 30000,
      async run(args) {
        const source = requiredString(args, 'source');
        const last = optionalInteger(args, 'last', 1, 500);
        const controller = requireController(deps);
        const engine = requireEngine(deps);
        const { bars } = controller.getState();
        // 空 bars 上跑脚本得到的是"所有线都是 null",那会把「数据还没到」伪装成
        // 一次成功的运行;重试(等数据)才是正确响应。
        if (bars.length === 0) throw actionError('ui-not-ready', '图上还没有数据(bars 为空)。');
        const output = await runEngine(engine, source, bars);
        return projectOutput(output, bars, last === undefined ? {} : { last });
      },
    },
    {
      name: 'chart.apply_script',
      side: 'client',
      title: '把脚本指标加到图上并保存',
      args: {
        type: 'object',
        required: ['source'],
        properties: {
          source: { type: 'string' },
          title: { type: 'string' },
        },
      },
      autoOpen: 'chart',
      idempotency: 'mutable',
      timeoutMs: 30000,
      async run(args) {
        const source = requiredString(args, 'source');
        const title = optionalString(args, 'title');
        const controller = requireController(deps);
        const engine = requireEngine(deps);
        const { bars } = controller.getState();
        // 空 bars 上编译能过,但产出的线全是 null —— 提交下去会得到一条永远画不
        // 出来的指标。与 run_script 同一个判据:先等数据,再谈落盘。
        if (bars.length === 0) throw actionError('ui-not-ready', '图上还没有数据(bars 为空)。');
        // 先跑一遍再提交:编译失败时文档必须**一个字节都不动**,否则用户的
        // chart.json 里会留下一条永远画不出来的指标。
        const output = await runEngine(engine, source, bars);
        const projection = projectOutput(output, bars);
        const read = await readChart(deps.documents);
        const studies = read.document.studies;
        const study: Study = {
          id: `s_${read.revision}_${studies.length}`,
          language: 'pine',
          visible: true,
          title: studyTitle(title, output),
          source,
          inputs: {},
        };
        const revision = await commitChart(
          deps.documents,
          { studies: [...studies, study] },
          read.revision,
        );
        // 文档是持久真源:落盘成功就算成功。这里如果抛错,agent 会重试
        // apply_script,而重试会**再提交一条同样的指标** —— 于是"画不出来"
        // 变成"文档里有两份"。所以画布失败只降级为 `displayed: false`。
        try {
          await controller.addStudy(study);
        } catch (error) {
          return {
            revision,
            projection,
            displayed: false,
            warning: '已写入文档,但画布未能显示;刷新页面即可,不要重试 apply_script'
              + `(${describeError(error)})`,
          };
        }
        return { revision, projection };
      },
    },
  ];

  const disposers = actions.map((action) => deps.actions.register(action));
  return () => {
    for (const dispose of disposers) dispose();
  };
}
