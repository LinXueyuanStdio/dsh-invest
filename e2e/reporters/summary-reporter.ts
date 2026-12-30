/**
 * Playwright 结果摘要：只写用例状态、位置与错误文本，供
 * `scripts/e2e/summary.mjs` 落成 GitHub job summary。
 *
 * 不抄 trace / 截图正文；那部分已经由 HTML 报告和 artifact 承载。
 */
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
}

interface SummaryTest {
  title: string;
  titlePath: string[];
  file: string;
  line: number;
  project: string;
  outcome: 'passed' | 'failed' | 'skipped' | 'flaky';
  skipReason?: string;
  attempts: number;
  durationMs: number;
  errors: string[];
}

interface Summary {
  status: string;
  startedAt: string;
  durationMs: number;
  counts: { total: number; passed: number; failed: number; skipped: number; flaky: number };
  tests: SummaryTest[];
  errors: string[];
}

function errorText(error: TestError): string {
  return (error.message ?? error.value ?? error.stack ?? '').trim().slice(0, 4000);
}

export default class SummaryReporter implements Reporter {
  private readonly outputFile: string;
  private rootDir = process.cwd();
  private suite: Suite | undefined;
  private readonly fatalErrors: string[] = [];

  constructor(options: Options = {}) {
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
      failed: tests.filter((test) => test.outcome === 'failed').length,
      skipped: tests.filter((test) => test.outcome === 'skipped').length,
      flaky: tests.filter((test) => test.outcome === 'flaky').length,
    };
    const summary: Summary = {
      status: result.status,
      startedAt: result.startTime.toISOString(),
      durationMs: result.duration,
      counts,
      tests,
      errors: this.fatalErrors,
    };
    await mkdir(dirname(this.outputFile), { recursive: true });
    await writeFile(this.outputFile, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  }

  private reportTest(test: TestCase): SummaryTest {
    const outcome = test.outcome();
    // Playwright 也会把 failed → skipped 归入 flaky。只有末次确实通过才算重试通过。
    const last = test.results.at(-1);
    const status = last?.status === 'skipped' || outcome === 'skipped' ? 'skipped'
      : last?.status !== 'passed' ? 'failed'
        : outcome === 'expected' ? 'passed'
          : outcome === 'flaky' ? 'flaky' : 'failed';
    return {
      title: test.title,
      titlePath: test.titlePath(),
      file: relative(this.rootDir, test.location.file).split('\\').join('/'),
      line: test.location.line,
      project: test.parent.project()?.name ?? '',
      outcome: status,
      skipReason: status === 'skipped'
        ? [...test.annotations, ...(last?.annotations ?? [])]
          .findLast(item => item.type === 'skip')?.description
        : undefined,
      attempts: test.results.length,
      durationMs: test.results.reduce((sum, result) => sum + result.duration, 0),
      errors: test.results.flatMap((result) =>
        (result.errors.length > 0 ? result.errors : result.error === undefined ? [] : [result.error])
          .map(errorText).filter((text) => text !== '')),
    };
  }
}
