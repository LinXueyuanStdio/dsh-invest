/**
 * Playwright 结果摘要：只写用例状态、位置与错误文本，供
 * `scripts/e2e/summary.mjs` 落成 GitHub job summary。
 *
 * 不抄 trace / 截图正文；那部分已经由 HTML 报告和 artifact 承载。
 */
import { historyDir, recordHistory } from '../../scripts/e2e/history.mjs';
import { redactToken } from '../../scripts/e2e/redact.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
} from '@playwright/test/reporter';

interface Options {
  outputFile?: string;
  historyDirectory?: string;
}

interface SummaryTest {
  title: string;
  titlePath: string[];
  file: string;
  line: number;
  project: string;
  outcome: 'passed' | 'restricted' | 'failed' | 'skipped' | 'flaky';
  skipReason?: string;
  restrictions?: string[];
  attempts: number;
  attemptDetails: { status: string; durationMs: number }[];
  firstFailure?: { status: string; durationMs: number; error?: string };
  history?: { runs: number; firstFailures: number; flaky: number; previousMedianMs?: number; lastMs: number };
  durationMs: number;
  errors: string[];
}

interface Summary {
  status: string;
  cacheMode?: string;
  startedAt: string;
  durationMs: number;
  counts: { total: number; passed: number; restricted: number; failed: number; skipped: number; flaky: number };
  tests: SummaryTest[];
  errors: string[];
}

function errorText(error: TestError): string {
  return (error.message ?? error.value ?? error.stack ?? '').trim().slice(0, 4000);
}

export default class SummaryReporter implements Reporter {
  private readonly outputFile: string;
  private readonly historyDirectory?: string;
  private rootDir = process.cwd();
  private suite: Suite | undefined;
  private readonly fatalErrors: string[] = [];

  constructor(options: Options = {}) {
    this.historyDirectory = options.historyDirectory ?? (process.env.DSH_E2E_RUN_ID ? historyDir : undefined);
    this.outputFile = resolve(options.outputFile ?? 'artifacts/e2e/summary.json');
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.rootDir = config.rootDir;
    this.suite = suite;
  }

  onError(error: TestError): void {
    const text = errorText(error);
    if (text !== '') this.fatalErrors.push(text);
  }

  async onEnd(result: FullResult): Promise<void> {
    const tests = (this.suite?.allTests() ?? []).map((test) => this.reportTest(test));
    const counts = {
      total: tests.length,
      passed: tests.filter((test) => test.outcome === 'passed').length,
      restricted: tests.filter((test) => test.outcome === 'restricted').length,
      failed: tests.filter((test) => test.outcome === 'failed').length,
      skipped: tests.filter((test) => test.outcome === 'skipped').length,
      flaky: tests.filter((test) => test.outcome === 'flaky').length,
    };
    const summary: Summary = {
      status: result.status,
      cacheMode: process.env.DSH_E2E_CACHE_MODE,
      startedAt: result.startTime.toISOString(),
      durationMs: result.duration,
      counts,
      tests,
      errors: this.fatalErrors,
    };
    if (this.historyDirectory && tests.some(test => test.attempts)) {
      try {
        await recordHistory(this.historyDirectory, summary);
      } catch (error) {
        // 历史目录不可写时仍要保住本轮的错误和计数。
        console.warn('[e2e] 无法写入耗时历史', error);
      }
    }
    await mkdir(dirname(this.outputFile), { recursive: true });
    await writeFile(this.outputFile, `${redactToken(JSON.stringify(summary, null, 2))}\n`, 'utf8');
  }

  private reportTest(test: TestCase): SummaryTest {
    const outcome = test.outcome();
    const first = test.results[0];
    // Playwright 也会把 failed → skipped 归入 flaky。只有末次确实通过才算重试通过。
    const last = test.results.at(-1);
    const annotations = [...test.annotations, ...(last?.annotations ?? [])];
    const restrictions = [...new Set(annotations
      .filter(item => item.type === 'upstream-restriction' || item.type === 'upstream')
      .map(item => item.description?.trim() ?? ''))];
    const status = last?.status === 'skipped' || outcome === 'skipped' ? 'skipped'
      : last?.status !== 'passed' ? 'failed'
        : outcome === 'flaky' || test.results.length > 1 ? 'flaky'
          : outcome !== 'expected' ? 'failed'
            : restrictions.length ? 'restricted' : 'passed';
    return {
      title: test.title,
      titlePath: test.titlePath(),
      file: relative(this.rootDir, test.location.file).split('\\').join('/'),
      line: test.location.line,
      project: test.parent.project()?.name ?? '',
      outcome: status,
      restrictions: restrictions.length ? restrictions : undefined,
      skipReason: status === 'skipped'
        ? annotations.findLast(item => item.type === 'skip')?.description
        : undefined,
      attempts: test.results.length,
      attemptDetails: test.results.map(({ status, duration }) => ({ status, durationMs: duration })),
      firstFailure: first && first.status !== 'passed' && first.status !== 'skipped' ? {
        status: first.status,
        durationMs: first.duration,
        error: errorText(first.errors[0] ?? first.error ?? {}),
      } : undefined,
      durationMs: test.results.reduce((sum, result) => sum + result.duration, 0),
      errors: test.results.flatMap((result) =>
        (result.errors.length > 0 ? result.errors : result.error === undefined ? [] : [result.error])
          .map(errorText).filter((text) => text !== '')),
    };
  }
}
