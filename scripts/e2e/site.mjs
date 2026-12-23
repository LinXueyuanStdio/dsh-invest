/**
 * 汇总本次 e2e 的 HTML 报告与截图，放进 docs 分支的 e2e/<run>/ 目录并压缩截图。
 *
 * artifact 里仍保留 trace.zip；静态站只带走 HTML 报告与截图，避免 trace 的
 * 大文件挤进 GitHub Pages 的 1 GB 站点上限。成功 run 最多保留 `keepRuns` 个，
 * 当前失败的 run 也会留一份用于排查；另外总大小超过上限时继续删旧 run。
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { redactToken } from './redact.mjs';

const artifactRoot = resolve(process.env.E2E_ARTIFACT_DIR ?? 'ci-artifacts');
const docsRoot = resolve(process.env.E2E_DOCS_DIR ?? 'docs-site');
const siteRoot = join(docsRoot, 'e2e');
const runId = (process.env.E2E_RUN_ID ?? '').trim() || 'local';
const runUrl = (process.env.E2E_RUN_URL ?? '').trim();
const runSuccess = process.env.E2E_RUN_SUCCESS === 'true';
const siteBaseUrl = (process.env.E2E_SITE_BASE_URL ?? '').replace(/\/+$/u, '');
const keepRuns = Math.max(1, Number.parseInt(process.env.E2E_KEEP_RUNS ?? '3', 10) || 3);
const maxBytes = Number.parseInt(process.env.E2E_SITE_MAX_BYTES ?? '900000000', 10) || 900_000_000;

const hasCommand = (command) => {
  try {
    execFileSync(command, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const pngquant = hasCommand('pngquant');
const magick = !pngquant && hasCommand('magick') ? 'magick' : !pngquant && hasCommand('convert') ? 'convert' : undefined;

async function walkFiles(dir, visit, skipDirs = new Set()) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && skipDirs.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walkFiles(path, visit, skipDirs);
    else if (entry.isFile()) await visit(path);
  }
}

async function pathSize(path, skipDirs = new Set()) {
  let total = 0;
  await walkFiles(path, async (file) => {
    total += (await stat(file)).size;
  }, skipDirs);
  return total;
}

async function optimizePng(file) {
  const before = (await stat(file)).size;
  const temp = `${file}.opt`;
  await rm(temp, { force: true });
  try {
    if (pngquant) {
      try {
        execFileSync('pngquant', ['--quality=70-95', '--strip', '--force', '--skip-if-larger', '--output', temp, file], { stdio: 'ignore' });
      } catch {
        // --skip-if-larger 在无法再缩小时以非零状态结束，保留原图即可。
      }
    } else if (magick) {
      execFileSync(magick, [file, '-strip', '-colors', '256', '-define', 'png:compression-level=9', temp], { stdio: 'ignore' });
    }
    if (existsSync(temp)) {
      const after = (await stat(temp)).size;
      if (after > 0 && after < before) {
        await rename(temp, file);
        return { before, after };
      }
      await rm(temp, { force: true });
    }
  } catch {
    await rm(temp, { force: true });
  }
  return { before, after: before };
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/gu, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function page(title, body) {
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>body{font:14px/1.6 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 16px}table{border-collapse:collapse}th,td{padding:6px 12px;border-bottom:1px solid #ddd;text-align:left}a{color:#2563eb}</style>',
    '</head>',
    `<body><h1>${escapeHtml(title)}</h1>${body}</body>`,
    '</html>',
    '',
  ].join('\n');
}

const artifactNames = (await readdir(artifactRoot, { withFileTypes: true }).catch(() => []))
  .filter((entry) => entry.isDirectory() && entry.name.startsWith('e2e-'))
  .map((entry) => entry.name)
  .sort();

const artifacts = [];
for (const name of artifactNames) {
  const match = /^e2e-(.+)-(linux|macos|windows)$/u.exec(name);
  if (match === null) continue;
  const artifactDir = join(artifactRoot, name);
  if (!existsSync(join(artifactDir, 'html'))) {
    console.warn(`[e2e-site] ${name} 没有 html 目录，跳过`);
    continue;
  }
  artifacts.push({
    name,
    suite: match[1],
    platform: match[2],
    artifactDir,
    rawBytes: await pathSize(artifactDir),
  });
}

const summary = [];
if (artifacts.length === 0) {
  console.log('[e2e-site] 没有找到本次 e2e artifact，保留现有静态报告');
  summary.push('## E2E 静态报告', '', '_本次没有可发布的 e2e artifact。_');
} else {
  const runRoot = join(siteRoot, runId);
  await mkdir(runRoot, { recursive: true });

  let optimizedCount = 0;
  let traceCount = 0;
  let beforeBytes = 0;
  let afterBytes = 0;
  const rows = [];
  for (const artifact of artifacts) {
    const outDir = join(runRoot, artifact.suite, artifact.platform);
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });
    await cp(join(artifact.artifactDir, 'html'), outDir, { recursive: true });
    const logFile = join(artifact.artifactDir, 'e2e.log');
    if (existsSync(logFile)) {
      await writeFile(join(outDir, 'e2e.log'), redactToken(await readFile(logFile, 'utf8')), 'utf8');
    }

    await walkFiles(outDir, async (file) => {
      if (file.endsWith('.zip')) {
        traceCount += 1;
        await rm(file, { force: true });
        return;
      }
      if (file.endsWith('.png')) {
        const result = await optimizePng(file);
        optimizedCount += result.before > result.after ? 1 : 0;
        beforeBytes += result.before;
        afterBytes += result.after;
      }
    });
    rows.push({ ...artifact, siteBytes: await pathSize(outDir), url: `${siteBaseUrl}/e2e/${runId}/${artifact.suite}/${artifact.platform}/` });
  }

  for (const run of await readdir(siteRoot, { withFileTypes: true })) {
    if (!run.isDirectory()) continue;
    const runDir = join(siteRoot, run.name);
    const entries = await readdir(runDir, { withFileTypes: true });
    const cells = [];
    for (const suite of entries.filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      for (const platform of (await readdir(join(runDir, suite.name), { withFileTypes: true })).filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
        cells.push(`<li><a href="./${encodeURIComponent(suite.name)}/${encodeURIComponent(platform.name)}/">${escapeHtml(suite.name)} · ${escapeHtml(platform.name)}</a></li>`);
      }
    }
    await writeFile(join(runDir, 'index.html'), page(`E2E · ${run.name}`, `<p><a href="../../">全部运行</a></p><ul>${cells.join('')}</ul>`), 'utf8');
  }

  const runs = (await readdir(siteRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

  const metadataPath = join(siteRoot, 'runs.json');
  let successByRun = {};
  try {
    const parsed = JSON.parse(await readFile(metadataPath, 'utf8'));
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) successByRun = parsed;
  } catch {
    successByRun = {};
  }
  successByRun[runId] = runSuccess;

  const kept = new Set([runId]);
  const successAllowance = Math.max(0, keepRuns - (runSuccess ? 1 : 0));
  let keptSuccesses = 0;
  for (const run of runs) {
    if (run === runId || successByRun[run] !== true) continue;
    if (keptSuccesses >= successAllowance) break;
    kept.add(run);
    keptSuccesses += 1;
  }
  let removed = 0;
  for (const run of runs) {
    if (kept.has(run)) continue;
    await rm(join(siteRoot, run), { recursive: true, force: true });
    delete successByRun[run];
    removed += 1;
  }
  await writeFile(metadataPath, `${JSON.stringify(successByRun, null, 2)}\n`, 'utf8');

  let siteBytes = await pathSize(docsRoot, new Set(['.git']));
  while (siteBytes > maxBytes) {
    const oldRuns = (await readdir(siteRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name !== runId)
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (oldRuns.length === 0) {
      throw new Error(`e2e 静态报告 ${siteBytes} 字节超过上限 ${maxBytes}；本次资料已留在 Actions artifact`);
    }
    await rm(join(siteRoot, oldRuns[0]), { recursive: true, force: true });
    removed += 1;
    siteBytes = await pathSize(docsRoot, new Set(['.git']));
  }

  const latestRuns = (await readdir(siteRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  await writeFile(
    join(siteRoot, 'index.html'),
    page('E2E 报告', `<ul>${latestRuns.map((run) => `<li><a href="./${encodeURIComponent(run)}/">${escapeHtml(run)}</a></li>`).join('')}</ul>`),
    'utf8',
  );

  rows.sort((a, b) => a.suite.localeCompare(b.suite) || a.platform.localeCompare(b.platform));
  summary.push(
    '## E2E 静态报告',
    '',
    `- 运行: ${runUrl === '' ? runId : `[#${runId}](${runUrl})`}`,
    `- 站点: ${siteBaseUrl === '' ? `/e2e/${runId}/` : `[${siteBaseUrl}/e2e/${runId}/](${siteBaseUrl}/e2e/${runId}/)`}`,
    `- 保留运行: ${latestRuns.join(', ')}`,
    `- 静态站点大小: ${(siteBytes / 1e6).toFixed(1)} MB（GitHub Pages 上限 1 GB）`,
    `- 截图优化: ${optimizedCount} 张，${(beforeBytes / 1e6).toFixed(1)} MB → ${(afterBytes / 1e6).toFixed(1)} MB`,
    `- 未进静态站的 trace zip: ${traceCount} 个（仍可从 Actions artifact 下载）`,
    ...(removed > 0 ? [`- 已清理旧运行: ${removed} 个`] : []),
    '',
    '| 套件 | 平台 | 报告 | 大小 |',
    '|---|---|---|---:|',
    ...rows.map((row) => `| ${row.suite} | ${row.platform} | [打开](${siteBaseUrl}/e2e/${runId}/${row.suite}/${row.platform}/) | ${(row.siteBytes / 1e6).toFixed(1)} MB |`),
  );
}

console.log(summary.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) {
  await writeFile(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`, { encoding: 'utf8', flag: 'a' });
}
