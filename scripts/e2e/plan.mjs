import { appendFileSync } from 'node:fs';
import { SUITES, ALL_GROUPS, groupOf, suiteIdOf, validateSuites, selectSuites, missingOf } from './suites.mjs';

validateSuites();
const selected = selectSuites(process.env.REQUESTED);
/*
 * 平台清单：每个套件在每个平台上各跑一次，同一份故事覆盖三个操作系统的
 * 路径分隔符、进程启动与浏览器差异。
 *   id     —— job 名与 artifact 名的一部分
 *   runner —— actions 的 runs-on 标签
 */
const PLATFORMS = [
  { id: "linux", runner: "ubuntu-latest" },
  { id: "macos", runner: "macos-latest" },
  { id: "windows", runner: "windows-latest" },
];
const ALL_PLATFORMS = PLATFORMS.map((one) => one.id);

const requestedPlatforms = (process.env.REQUESTED_PLATFORMS ?? "").trim();
const platformIds = requestedPlatforms === ""
  ? ALL_PLATFORMS
  : (requestedPlatforms === "all" ? ALL_PLATFORMS : requestedPlatforms.split(",").map((one) => one.trim()).filter(Boolean));
const unknownPlatforms = platformIds.filter((id) => !ALL_PLATFORMS.includes(id));
if (unknownPlatforms.length > 0) {
  console.error(`不认识的平台: ${unknownPlatforms.join(", ")}。可用: ${ALL_PLATFORMS.join(", ")}`);
  process.exit(1);
}
const platforms = PLATFORMS.filter((one) => platformIds.includes(one.id));
const include = [];
const skipped = [];
for (const suite of selected) {
  const id = suiteIdOf(suite.path);
  const missing = missingOf(suite);
  if (missing.length > 0) { skipped.push(`${id}(缺 ${missing.join(" + ")})`); continue; }
  for (const platform of platforms) {
    if (suite.platforms !== undefined && !suite.platforms.includes(platform.id)) continue;
    include.push({
      id,
      group: groupOf(suite.path),
      path: suite.path,
      platform: platform.id,
      os: platform.runner,
      // 需要共享凭据的上游有全局配额；三平台同时打会互相吃 429。
      // 这类 suite 按 suite 串行，其余仍按平台并行。
      serial: (suite.needs?.length ?? 0) > 0,
      scripted: (suite.env ?? {}).DSH_E2E_SCRIPTED_MODEL ?? "",
      projects: (suite.env ?? {}).DSH_E2E_PROJECTS ?? "",
      install: (suite.env ?? {}).DSH_E2E_INSTALL ?? "",
      mirrorVersion: (suite.env ?? {}).DSH_E2E_MIRROR_VERSION ?? "",
      registry: (suite.env ?? {}).DSH_E2E_REGISTRY ?? "",
    });
  }
}

const matrix = JSON.stringify({ include });
const selectedIds = [...new Set(include.map((one) => one.id))];
const countByPlatform = platforms
  .map((one) => `${one.id} ${include.filter((job) => job.platform === one.id).length}`)
  .join(", ");
const lines = [
  `事件: ${process.env.EVENT_NAME}`,
  `平台: ${platforms.map((one) => one.id).join(", ") || "(无)"}`,
  include.length === 0
    ? "将运行: (无)"
    : `将运行: ${selectedIds.length} 个套件 / ${new Set(include.map((one) => one.group)).size} 个分组，共 ${include.length} 个 job（${countByPlatform}）`,
  ...(skipped.length > 0 ? [`跳过: ${skipped.join(", ")}`] : []),
];
console.log(lines.join("\n"));
const selectedByGroup = ALL_GROUPS
  .map((group) => ({
    group,
    ids: SUITES
      .filter((suite) => groupOf(suite.path) === group && selectedIds.includes(suiteIdOf(suite.path)))
      .map((suite) => suiteIdOf(suite.path)),
  }))
  .filter((one) => one.ids.length > 0);
const summaryLines = [
  "### E2E 套件",
  "",
  `- 事件: ${process.env.EVENT_NAME}`,
  `- 平台: ${platforms.map((one) => one.id).join(", ") || "(无)"}`,
  include.length === 0
    ? "- 将运行: (无)"
    : `- 将运行: ${selectedIds.length} 个套件 / ${selectedByGroup.length} 个分组，共 ${include.length} 个 job`,
];
if (selectedByGroup.length > 0) {
  summaryLines.push(
    "",
    "| 平台 | job 数 |",
    "|---|---:|",
    ...platforms.map((platform) => `| ${platform.id} | ${include.filter((job) => job.platform === platform.id).length} |`),
    "",
    "| 分组 | 套件 |",
    "|---|---|",
    ...selectedByGroup.map((one) => `| ${one.group} | ${one.ids.map((id) => `\`${id}\``).join("、")} |`),
  );
}
if (skipped.length > 0) {
  summaryLines.push("", "跳过:", "", ...skipped.map((one) => `- ${one}`));
}
appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summaryLines.join("\n")}\n`);
appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${matrix}\ncount=${include.length}\n`);
if (process.env.REQUIRE_FULL === "true" &&
    (process.env.FILTERED === "true" || skipped.length || !include.length || selectedIds.length !== SUITES.length || platforms.length !== PLATFORMS.length)) {
  console.error("正式发布需要完整的 E2E 矩阵，请检查过滤条件、套件、平台和缺失凭据。");
  process.exit(1);
}
