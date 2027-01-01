#!/usr/bin/env node
/*
 * 从源码生成 content/ 根下的五张表。
 *
 * 数据源都是**注册面本身**：venue manifest 工厂、VenueManifest 接口、
 * InvestAction 对象字面量、生成的路由清单、Config schema。
 * 输出必须只取决于这些文件的内容：不写时间戳、不写 commit。
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readWorkspacePatterns } from "../../../scripts/release/workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const CONTENT = path.resolve(HERE, "../content");
const CORE = path.join(ROOT, "packages/dsh-invest");
const CORE_SRC = path.join(CORE, "src");
const INTEGRATIONS = path.join(ROOT, "integrations");
const NOTICE = "{/* 由 scripts/gen-reference.mjs 生成，不要手改 */}";

function fail(source, reason) {
  console.error(`gen-reference: ${source}: ${reason}`);
  process.exit(1);
}

function read(relative) {
  try {
    return fs.readFileSync(path.join(ROOT, relative), "utf8");
  } catch (error) {
    fail(relative, error instanceof Error ? error.message : String(error));
  }
}

function walkFiles(dir, accept) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "lib" || entry.name === "tests") continue;
      out.push(...walkFiles(full, accept));
    } else if (accept(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function collapse(text) {
  return text
    .replace(/\s+/gu, " ")
    .replace(/([\u3000-\u9fff])\s+([\u3000-\u9fff])/gu, "$1$2")
    .trim();
}


function imageBlock(number, caption) {
  return `<Expandable title="${caption}">\n  <Frame>\n    ![${caption}](./_screenshots/${number}.png)\n  </Frame>\n</Expandable>\n`;
}

function cell(text) {
  return collapse(String(text)).replaceAll("|", "\\|").replaceAll("<", "&lt;");
}

function inline(value) {
  return `\`${String(value).replaceAll("`", "\\`").replaceAll("|", "\\|")}\``;
}

function writePage(file, frontmatter, body) {
  const text = `---\n${frontmatter}\n---\n\n${NOTICE}\n\n${body.trim()}\n`;
  const target = path.join(CONTENT, file);
  // pre-push 使用 git archive，目录里没有 .git。直接比较也能发现缺失的页面。
  if (process.argv.includes("--check")) {
    if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== text) {
      console.error(`content/${file} 缺失或过期，请运行 pnpm --filter dsh-invest-docs gen:reference 并提交更新。`);
      process.exitCode = 1;
    }
    return;
  }
  fs.mkdirSync(CONTENT, { recursive: true });
  fs.writeFileSync(target, text, "utf8");
}

// ---------------------------------------------------------------------------
// --collect-manifests：在启用了类型转换的子进程里导入 manifest 工厂与动态注册的动作。
// ---------------------------------------------------------------------------

if (process.argv.includes("--collect-manifests")) {
  await collectManifests();
  process.exit(0);
}

async function collectManifests() {
  const identity = pathToFileURL(path.join(CORE_SRC, "identity.ts")).href;
  const integrationsUrl = pathToFileURL(INTEGRATIONS + path.sep).href;
  const coreUrl = pathToFileURL(CORE_SRC + path.sep).href;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "dsh-invest/identity") {
        return { url: identity, shortCircuit: true };
      }
      // Windows 暂存区副本的 node_modules 是 junction。pnpm 的相对链接要从
      // 真实包目录解析，只有包依赖走这里，源码相对导入仍然读取暂存区副本。
      if (process.platform === "win32" && context.parentURL
        && /^[@a-z]/u.test(specifier) && !specifier.includes(":")) {
        const directory = context.parentURL.startsWith(coreUrl) ? CORE
          : context.parentURL.startsWith(integrationsUrl)
            ? path.join(INTEGRATIONS, context.parentURL.slice(integrationsUrl.length).split("/")[0])
            : undefined;
        if (!directory) return nextResolve(specifier, context);
        const modules = path.join(directory, "node_modules");
        if (fs.existsSync(modules) && fs.lstatSync(modules).isSymbolicLink()) {
          const base = path.dirname(fs.realpathSync.native(modules));
          return nextResolve(specifier, { ...context, parentURL: pathToFileURL(path.join(base, "package.json")).href });
        }
      }
      return nextResolve(specifier, context);
    },
  });

  const stub = () => {
    throw new Error("stub called at registration");
  };
  const common = {
    auth: { resolve: stub, get: stub, read: stub, token: stub, headers: stub },
    gate: { run: stub, fetch: stub, wait: stub },
    now: () => 0,
    base: "https://example.invalid",
    intraday: false,
    pages: 1,
    warn: () => {},
    gammaBase: "https://example.invalid",
    clobBase: "https://example.invalid",
    wsUrl: "wss://example.invalid",
  };

  const rows = [];
  const seen = new Map();
  const errors = [];
  for (const directory of fs.readdirSync(INTEGRATIONS).sort()) {
    const src = path.join(INTEGRATIONS, directory, "src");
    if (!fs.existsSync(src)) continue;
    const manifests = walkFiles(src, (name) => name === "manifest.ts");
    if (manifests.length === 0) continue;

    const sourceText = walkFiles(src, (name) => /\.(?:ts|tsx)$/u.test(name))
      .map((file) => fs.readFileSync(file, "utf8"))
      .join("\n");
    if (!/provideVenues?\s*\(/u.test(sourceText)) {
      errors.push(`${directory}: 有 manifest.ts，但 src 里没有 provideVenue(s) 调用`);
      continue;
    }

    for (const file of manifests.sort()) {
      let module;
      try {
        module = await import(pathToFileURL(file).href);
      } catch (error) {
        errors.push(`${path.relative(ROOT, file)}: 导入失败：${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      for (const [name, factory] of Object.entries(module)) {
        if (typeof factory !== "function" || !/[Mm]anifests?$/u.test(name)) continue;
        let produced;
        let lastError;
        for (const argument of [undefined, common, []]) {
          try {
            produced = argument === undefined ? factory() : factory(argument);
            break;
          } catch (error) {
            lastError = error;
          }
        }
        if (produced === undefined) {
          errors.push(`${path.relative(ROOT, file)}: ${name}() 调用失败：${lastError instanceof Error ? lastError.message : String(lastError)}`);
          continue;
        }
        const list = Array.isArray(produced) ? produced : [produced];
        for (const manifest of list) {
          if (manifest === null || typeof manifest !== "object" || typeof manifest.id !== "string") {
            errors.push(`${path.relative(ROOT, file)}: ${name}() 返回了没有 id 的 manifest`);
            continue;
          }
          const row = {
            id: manifest.id,
            label: manifest.display?.zh ?? "",
            markets: [...new Set((manifest.markets ?? []).map((market) => market.family))],
            package: directory,
            facets: Object.keys(manifest.facets).filter((key) => manifest.facets[key] !== undefined).sort(),
          };
          const known = seen.get(row.id);
          if (known !== undefined) {
            if (known.label !== row.label || known.markets.join(",") !== row.markets.join(",")) {
              errors.push(`${directory}: venue ${row.id} 与 ${known.package} 的声明不一致（label 或 markets 不同）`);
            }
            continue;
          }
          seen.set(row.id, row);
          rows.push(row);
        }
      }
    }
  }

  if (errors.length > 0) {
    for (const message of errors) console.error(`gen-reference: ${message}`);
    process.exit(1);
  }
  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  process.stdout.write(JSON.stringify({ venues: rows, registered: await collectRegisteredActions(stub) }));
}

// 这些模块按资源类型、执行环境等批量声明动作。只调用注册函数，读取服务在执行时才需要。
async function collectRegisteredActions(stub) {
  const rows = [];
  for (const [file, register] of [
    ["data/resources", "registerResourceActions"],
    ["data/subscriptions", "registerDataSubscriptionActions"],
    ["quotes/actions", "registerQuoteActions"],
    ["trading/actions", "registerTradingActions"],
    ["trading/executor-actions", "registerExecutorBridgeActions"],
  ]) {
    const source = path.join(CORE_SRC, "host", file + ".ts");
    const actions = await import(pathToFileURL(source).href);
    const registry = {
      describe: () => () => {},
      register({ name, side, class: kind = "headless", title, idempotency = "—" }) {
        rows.push({ name, side, kind, title, idempotency, source });
        return () => {};
      },
    };
    const dispose = actions[register](registry, stub, { automationsFor: stub });
    dispose();
  }
  return rows;
}

function collectDeclarations() {
  const result = spawnSync(
    process.execPath,
    ["--experimental-transform-types", "--no-warnings", fileURLToPath(import.meta.url), "--collect-manifests"],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    if (result.stderr.trim() !== "") process.stderr.write(result.stderr);
    fail("manifest 收集", `子进程退出码 ${String(result.status)}`);
  }
  try {
    const declarations = JSON.parse(result.stdout);
    if (!declarations.venues.length) fail("manifest 收集", "没有收集到任何 venue");
    return declarations;
  } catch (error) {
    fail("manifest 收集", `输出不是 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------------------
// 注释与简单 TS 结构
// ---------------------------------------------------------------------------

function commentText(lines) {
  const cleaned = lines.map((line) => line
    .replace(/^\s*\/\/\s*/u, "")
    .replace(/^\s*\/\*\*?/u, "")
    .replace(/\*\/\s*$/u, "")
    .replace(/^\s*\*/u, "")
    .trim());
  const paragraph = [];
  for (const line of cleaned) {
    if (line === "") {
      if (paragraph.length > 0) break;
      continue;
    }
    paragraph.push(line);
  }
  return collapse(paragraph.join(" "));
}

function parseInterfaceFields(relative, interfaceName) {
  const source = read(relative);
  const lines = source.split(/\r?\n/u);
  const start = lines.findIndex((line) => new RegExp(`^export interface ${interfaceName}\\s*\\{`, "u").test(line));
  if (start < 0) fail(relative, `找不到 export interface ${interfaceName}`);

  const fields = [];
  let comment = [];
  let index = start + 1;
  while (index < lines.length) {
    const line = lines[index];
    if (/^\}/u.test(line)) break;
    if (/^\s*\/\*\*/u.test(line)) {
      const block = [];
      while (index < lines.length) {
        block.push(lines[index]);
        if (/\*\/\s*$/u.test(lines[index])) break;
        index += 1;
      }
      comment = block;
      index += 1;
      continue;
    }
    const match = /^  (?:readonly )?(\w+)(\?)?: (.*)$/u.exec(line);
    if (match === null) {
      index += 1;
      continue;
    }
    const typeLines = [match[3]];
    index += 1;
    while (index < lines.length && !/;\s*$/u.test(typeLines[typeLines.length - 1])) {
      typeLines.push(lines[index].trim());
      index += 1;
    }
    const type = collapse(typeLines.join(" ")).replace(/;\s*$/u, "");
    fields.push({
      name: match[1],
      required: match[2] === undefined,
      type,
      description: commentText(comment),
    });
    comment = [];
  }

  if (fields.length === 0) fail(relative, `${interfaceName} 没有解析出字段`);
  return fields;
}

function parseVenueManifestFields() {
  return parseInterfaceFields(
    "packages/dsh-invest/src/shared/invest/manifest.ts",
    "VenueManifest",
  );
}

// ---------------------------------------------------------------------------
// 动作
// ---------------------------------------------------------------------------

// 不跨过下一个动作读取 class 或 idempotency。部分参数 schema 比 1200 字符长。
function actionHeader(text, match) {
  const start = match.index + match[0].length;
  const rest = text.slice(start);
  const end = rest.search(/\brun\s*(?:\(|:(?!\s*\{))|[{,]\s*name:\s*['`]/u);
  return rest.slice(0, end < 0 ? undefined : end);
}

function parseActions(registered) {
  const sources = new Set(registered.map((row) => row.source));
  const files = [
    ...walkFiles(CORE_SRC, (name) => /\.(?:ts|tsx)$/u.test(name)),
    ...fs.readdirSync(INTEGRATIONS).flatMap((directory) => {
      const src = path.join(INTEGRATIONS, directory, "src");
      return fs.existsSync(src) ? walkFiles(src, (name) => /\.(?:ts|tsx)$/u.test(name)) : [];
    }),
  ].filter((file) => !sources.has(file)).sort();

  const unionValues = new Map();
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const union = /\((\w+):\s*((?:'[^']+'\s*\|\s*)*'[^']+')\s*\)/gu;
    for (const match of text.matchAll(union)) {
      unionValues.set(match[1], [...match[2].matchAll(/'([^']+)'/gu)].map((one) => one[1]));
    }
  }

  const found = new Map();
  const errors = [];
  const add = (row, source) => {
    const known = found.get(row.name);
    if (known !== undefined) {
      if (known.side !== row.side || known.title !== row.title) {
        errors.push(`${source}: 动作 ${row.name} 与 ${known.source} 的声明冲突（side 或 title 不同）`);
      }
      return;
    }
    found.set(row.name, { ...row, source });
  };

  for (const row of registered) add(row, path.relative(ROOT, row.source));
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const relative = path.relative(ROOT, file);

    // 只收完整字面量。字符串拼接的前缀不是可调用动作名。
    const plain = /(?:^|[{,]\s*)name:\s*'([a-zA-Z][\w.]*)'(?=\s*[,}])/gmu;
    for (const match of text.matchAll(plain)) {
      const window = actionHeader(text, match);
      const side = /side:\s*'(host|client)'/u.exec(window);
      if (side === null) continue;
      const title = /title:\s*(?:'([^']*)'|`([^`]*)`)/u.exec(window);
      if (title === null) {
        errors.push(`${relative}: 动作 ${match[1]} 找不到 title`);
        continue;
      }
      const kind = /class:\s*'([^']+)'/u.exec(window)?.[1]
        ?? (side[1] === "client" ? "render" : "headless");
      const idempotency = /idempotency:\s*'([^']+)'/u.exec(window)?.[1] ?? "—";
      add({
        name: match[1],
        side: side[1],
        kind,
        idempotency,
        title: title[1] ?? title[2] ?? "",
      }, relative);
    }

    const template = /(?:^|[{,]\s*)name:\s*`([^`]+)`/gmu;
    for (const match of text.matchAll(template)) {
      const window = actionHeader(text, match);
      const side = /side:\s*'(host|client)'/u.exec(window);
      if (side === null) continue;
      const variable = /\$\{(\w+)\}/u.exec(match[1])?.[1];
      if (variable === undefined) {
        errors.push(`${relative}: 模板动作 ${match[1]} 里没有可解析的变量`);
        continue;
      }
      const values = unionValues.get(variable);
      if (values === undefined) {
        errors.push(`${relative}: 模板动作 ${match[1]} 的变量 ${variable} 没有找到字面量联合`);
        continue;
      }
      const titleTemplate = /title:\s*`([^`]+)`/u.exec(window)?.[1] ?? match[1];
      const kind = /class:\s*'([^']+)'/u.exec(window)?.[1]
        ?? (side[1] === "client" ? "render" : "headless");
      const idempotency = /idempotency:\s*'([^']+)'/u.exec(window)?.[1] ?? "—";
      for (const value of values) {
        const name = match[1].replace(`\${${variable}}`, value);
        const title = titleTemplate.replace(`\${${variable}}`, value);
        add({ name, side: side[1], kind, idempotency, title }, relative);
      }
    }
  }

  if (errors.length > 0) {
    for (const message of errors) console.error(`gen-reference: ${message}`);
    process.exit(1);
  }
  const rows = [...found.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (rows.length === 0) fail("动作注册表", "没有解析出任何 InvestAction");
  return rows;
}

// ---------------------------------------------------------------------------
// 路由
// ---------------------------------------------------------------------------

function parseRoutes() {
  const relative = "packages/dsh-invest/src/generated/http-route-index.ts";
  const pattern = /export const HTTP_ROUTE_INDEX = \[([\s\S]*?)\] as const;/u;
  let source = read(relative);
  let match = pattern.exec(source);
  let routes = match === null ? [] : [...match[1].matchAll(/"([^"]+)"/gu)].map((one) => one[1]);

  if (routes.length === 0) {
    const generated = spawnSync(process.execPath, [path.join(CORE, "scripts/generate-route-index.mjs")], {
      cwd: ROOT,
      encoding: "utf8",
    });
    if (generated.status !== 0) {
      fail(relative, `为空，且生成脚本失败：${generated.stderr.trim()}`);
    }
    source = read(relative);
    match = pattern.exec(source);
    routes = match === null ? [] : [...match[1].matchAll(/"([^"]+)"/gu)].map((one) => one[1]);
  }

  if (routes.length === 0) fail(relative, "HTTP_ROUTE_INDEX 为空");
  const rows = routes.map((route) => {
    const space = route.indexOf(" ");
    if (space < 0) fail(relative, `路由没有方法：${route}`);
    return { method: route.slice(0, space), path: route.slice(space + 1) };
  });
  if (rows.some((row) => !row.path.startsWith("/"))) fail(relative, "路由路径必须以 / 开头");
  rows.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.method < b.method ? -1 : a.method > b.method ? 1 : 0));
  return rows;
}

// ---------------------------------------------------------------------------
// 配置字段
// ---------------------------------------------------------------------------

function parseConstants() {
  const files = walkFiles(CORE_SRC, (name) => /\.ts$/u.test(name));
  const arrays = new Map();
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/export const (\w+)\s*=\s*\[([\s\S]*?)\]\s*as const;/gu)) {
      arrays.set(match[1], [...match[2].matchAll(/'([^']*)'/gu)].map((one) => one[1]));
    }
  }
  return arrays;
}

function parseObjectConst(name) {
  const files = walkFiles(CORE_SRC, (file) => /\.ts$/u.test(file));
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const match = new RegExp(`export const ${name}[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`, "u").exec(text);
    if (match === null) continue;
    const values = {};
    for (const line of match[1].split(/\r?\n/u)) {
      const field = /^\s*(\w+):\s*('([^']*)'|true|false|([A-Z_]+)),?\s*$/u.exec(line);
      if (field === null) continue;
      values[field[1]] = field[3] ?? (field[2] === "true" ? true : field[2] === "false" ? false : parseSimpleConst(field[4]));
    }
    return values;
  }
  fail("packages/dsh-invest/src", `找不到对象常量 ${name}`);
}

function parseSimpleConst(name) {
  const files = walkFiles(CORE_SRC, (file) => /\.ts$/u.test(file));
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const match = new RegExp(`export const ${name}(?::[^=]+)?=\\s*'([^']*)';`, "u").exec(text);
    if (match !== null) return match[1];
  }
  return undefined;
}

function parseConfigFields() {
  const source = read("packages/dsh-invest/src/config.ts");
  const start = source.indexOf("export const Config = z.object({");
  if (start < 0) fail("packages/dsh-invest/src/config.ts", "找不到 export const Config = z.object({");
  const end = source.indexOf("\n});", start);
  if (end < 0) fail("packages/dsh-invest/src/config.ts", "找不到 Config 对象的结尾");
  const body = source.slice(start, end).split(/\r?\n/u);

  const arrays = parseConstants();
  const prefs = parseObjectConst("DEFAULT_PREFS");
  const agents = parseObjectConst("DEFAULT_AGENT_FIELDS");
  const observability = parseObjectConst("DEFAULT_OBSERVABILITY");
  const sceneDefault = parseSimpleConst("DEFAULT_SCENE_SELECTION");
  const descriptions = {
    colorScheme: "cn 为红涨绿跌，intl 为绿涨红跌。",
    panelSwitch: "后台会话请求打开面板时，直接切换或先询问。",
    pinToSidebar: "在左侧栏显示投资工作台入口。",
    externalLinkOpening: "使用系统浏览器或应用内浏览器打开外部链接。",
    updateChannel: "检查正式版（latest）或候选版（next）更新。",
    experienceImprovement: "参加体验改善计划。关闭后仍保留本机诊断日志。",
    injectInvestAction: "为助手注册 invest_action 工具。关闭后仍可手动操作界面。",
    logLevel: "宿主日志的最低记录级别。off 关闭日志。",
    telemetry: "核心诊断事件的记录方式。云端跟踪插件另有端点配置。",
    otlpEndpoint: "OTLP 日志接收地址。留空表示未配置。",
    sceneSelection: "auto 根据可用性选源，declared 按声明顺序取首个候选。",
    restoreOnBoot: "宿主启动时自动接管仍在运行的执行会话。关闭时在打开页面后恢复。",
  };

  const resolveDefault = (expression) => {
    const value = expression.trim();
    if (value === "false" || value === "true" || value === "''" || value.startsWith("'")) {
      return value.replaceAll("'", "");
    }
    const references = [
      ["DEFAULT_PREFS.", prefs],
      ["DEFAULT_AGENT_FIELDS.", agents],
      ["DEFAULT_OBSERVABILITY.", observability],
    ];
    for (const [prefix, table] of references) {
      if (value.startsWith(prefix)) return table[value.slice(prefix.length)];
    }
    if (value === "DEFAULT_SCENE_SELECTION") return sceneDefault;
    if (value === "DEFAULT_UPDATE_CHANNEL") return parseSimpleConst(value);
    return undefined;
  };

  const fields = [];
  let index = 0;
  while (index < body.length) {
    const line = body[index];
    const match = /^  (\w+):\s*(.*)$/u.exec(line);
    if (match === null) {
      index += 1;
      continue;
    }

    const block = [match[2]];
    let depth = (match[2].match(/\(/gu) ?? []).length - (match[2].match(/\)/gu) ?? []).length;
    while (depth > 0 && index + 1 < body.length) {
      index += 1;
      block.push(body[index]);
      depth += (body[index].match(/\(/gu) ?? []).length - (body[index].match(/\)/gu) ?? []).length;
    }
    index += 1;

    const text = block.join("\n");
    const union = /\.union\((\w+)\)/u.exec(text)?.[1];
    const values = union === undefined ? undefined : arrays.get(union);
    let type = "unknown";
    if (text.includes("z.boolean()")) type = "`boolean`";
    else if (text.includes("z.string()")) type = "`string`";
    else if (values !== undefined) type = values.map((one) => `\`${one}\``).join(" \\| ");
    if (type === "unknown") {
      fail("packages/dsh-invest/src/config.ts", `字段 ${match[1]} 的类型无法解析`);
    }

    const defaultExpression = /\.default\(([^)]+)\)/u.exec(text)?.[1];
    const defaulted = defaultExpression === undefined ? undefined : resolveDefault(defaultExpression);
    if (defaultExpression !== undefined && defaulted === undefined) {
      fail("packages/dsh-invest/src/config.ts", `无法解析 ${match[1]} 的默认值 ${defaultExpression}`);
    }
    const description = descriptions[match[1]] ?? /\.description\('([^']*)'\)/u.exec(text)?.[1];
    if (!description) fail("packages/dsh-invest/src/config.ts", `请补充 ${match[1]} 的配置说明`);
    fields.push({
      name: match[1], type, description,
      editable: text.startsWith("volatileField("),
      defaultText: defaultExpression === undefined ? "无" : defaulted === "" ? "空字符串" : inline(defaulted),
    });
  }

  if (fields.length === 0) fail("packages/dsh-invest/src/config.ts", "没有解析出配置字段");
  fields.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return fields;
}

// ---------------------------------------------------------------------------
// 输出
// ---------------------------------------------------------------------------

const { venues, registered } = collectDeclarations();
// 目录还要展示 packages/*/* 下的内部包，按工作区的完整 glob 展开。
const patterns = await readWorkspacePatterns(ROOT);
const packages = new Map();
for (const file of fs.globSync(patterns.map((pattern) => `${pattern}/package.json`), { cwd: ROOT })) {
  const manifest = JSON.parse(read(file));
  const directory = path.dirname(file).split(path.sep).join("/");
  if (packages.has(manifest.name)) fail(file, `包名重复 ${manifest.name}`);
  packages.set(manifest.name, { directory, name: manifest.name, private: !!manifest.private, manifest });
}
const manifestFields = parseVenueManifestFields();
const actions = parseActions(registered);
const routes = parseRoutes();
const configFields = parseConfigFields();

const facetLabels = {
  catalog: "目录", history: "K 线", snapshot: "快照", quote: "报价",
  detail: "详情", stream: "订阅", lake: "回填",
};

function capabilities(row) {
  return row.facets.filter((key) => key !== "execution").map((key) => facetLabels[key] ?? key).join("、") || "—";
}

function sections(rows, group, header, render) {
  return [...Map.groupBy(rows, group)].flatMap(([heading, items]) => [
    `## ${heading}`, "", header, ...items.map(render), "",
  ]);
}

const repo = "https://github.com/LinXueyuanStdio/dsh-invest";

// 图标和文字共用一个链接。Blume 会把相对路径指向的 SVG 发布到本站的静态资源目录。
function packageLink(name, label, size = 20) {
  const pkg = packages.get(name);
  if (!pkg) fail("包目录", `未找到工作区成员 ${name}`);
  const icon = `<img class="package-icon package-entry" src="../../../${pkg.directory}/icon.svg" alt="" width="${size}" height="${size}" loading="lazy" />`;
  return `[${icon}${label}](${repo}/tree/main/${pkg.directory})`;
}

function packageName(pkg) {
  if (pkg.private) return `[${inline(pkg.name)}](${repo}/blob/main/${pkg.directory}/package.json)`;
  const tag = pkg.manifest.dsh?.releaseChannels?.join() === "next" ? " (next)" : "";
  return `[${inline(pkg.name)}](https://www.npmjs.com/package/${pkg.name})${tag}`;
}

function packageTitle(pkg) {
  const locale = `${pkg.directory}/locale/zh.json`;
  const title = fs.existsSync(path.join(ROOT, locale)) && JSON.parse(read(locale)).meta?.title;
  return cell(title || ({
    "dsh-invest-cli": "命令行",
    "dsh-invest-docs": "文档站",
    "dsh-invest-shared": "表格解析",
    "dsh-invest-broker": "券商接入",
    "dsh-invest-history-lake": "日线行情湖",
    "dsh-invest-html": "HTML 文本与表格解析",
    "dsh-invest-market-calendars": "交易日历",
    "dsh-invest-executor-session-persistence-sqlite": "执行会话 SQLite 存储",
    "dsh-invest-executor-ui": "交易组件注册",
    "dsh-invest-executor-paper": "模拟交易",
    "dsh-invest-ui-primitives": "通用界面组件",
    "dsh-invest-backtest": "策略回测",
    "dsh-invest-strategy-sdk": "策略 SDK",
    "dsh-invest-strategy-example": "示例策略",
  })[pkg.name] || pkg.name);
}

function packageGroup(pkg) {
  if (pkg.private) return "工作区内部包";
  if (pkg.directory.startsWith("integrations/")) return "数据源与交易接入";
  if (pkg.directory.startsWith("apps/") || pkg.name === "dsh-invest") return "工作台与应用";
  return "功能插件与共享库";
}

const packageBody = [
  "点击图标或名称查看说明和源码。公开包的包名链接到 npm，标有 `next` 的包仅发布候选版。内部包的包名链接到仓库里的 `package.json`。",
  "",
  "首次安装请看[快速开始](./)。按市场、来源 ID 或行情能力查找插件，请看[数据源清单](./venues)。",
  "",
  ...sections([...packages.values()].sort((a, b) => Number(a.private) - Number(b.private) || a.name.localeCompare(b.name, "en")),
    packageGroup, "| 名称与说明 | 包名 |\n| --- | --- |",
    (pkg) => `| ${packageLink(pkg.name, packageTitle(pkg), 28)} | ${packageName(pkg)} |`),
].join("\n");
writePage("packages.mdx", "title: 包目录\ndescription: 按功能查找工作台应用、插件、数据源和内部包的说明、源码及 npm 发布版本。\nsearch:\n  keywords: [包名, 插件列表, npm, 源码]", packageBody);

const venueBody = [
  "按来源和能力查找数据。例如要绘制历史图，就找带「K 线」的来源。点击来源查看插件说明，点击提供包查看 npm 版本。标的代码里用来源 ID，设置方法见[配置数据源](./data-sources)。",
  "",
  "这份表按仓库里的数据源声明生成。订阅可能通过轮询实现，部分能力只适用于特定市场。交易执行器可在启动时单独接入，实际可用的交易模式请在[新建执行会话](./trading)时核对。表中不含运行时发现的 CCXT 交易所。只发布数据集的插件请到[包目录](./packages)查找。",
  "",
  ...sections(venues, (row) => row.markets.length ? "市场行情" : "资讯与资料",
    "| 来源与 ID | 市场类型 | 能力 | 提供包 |\n| --- | --- | --- | --- |",
    (row) => `| ${packageLink(row.package, cell(row.label), 24)}<br />${inline(row.id)} | ${row.markets.map(cell).join("、") || "—"} | ${cell(capabilities(row))} | ${packageName(packages.get(row.package))} |`),
  "## 在工作台里查找",
  "",
  imageBlock("18-venues", "有配置表单的来源可以在提供商配置中搜索。"),
].join("\n");
writePage("venues.mdx", "title: 数据源清单\ndescription: 按名称或来源 ID 查找数据源和对应插件，查看各市场是否提供目录、历史 K 线、报价、快照、实时订阅、历史回填或标的详情。", venueBody);

const fieldHelp = {
  id: "来源的唯一标识，用于标的解析与路由。",
  display: "界面显示名称，zh 和 en 均须非空。",
  facets: "该来源实现的能力及其处理函数。",
  markets: "市场键不能重复。仅提供 detail 时允许空数组。",
  plugin: "提供该来源的 npm 包名，用于插件页和 provider-status 的归属统计。",
  description: "中英文来源简介。",
  icon: "来源图标。",
  links: "与来源相关的链接，如官网和文档。",
  marketType: "展示用的市场类型，具体可用市场由 markets 声明。",
  order: "来源排序值。",
  dynamicScreen: "标识该来源是否支持动态选股。",
  defaultInstrument: "该来源的默认标的。",
  aliases: "该来源可识别的其他名称。",
  assetClass: "用于展示和筛选的资产类别，与 markets 中的市场分类分开。",
};
const manifestBody = [
  "在提供商的注册入口构造 `VenueManifest`。最小实例见[注册数据源](./provider-manifest)，各来源已实现的能力见[数据源清单](./venues)。",
  "",
  "下表按 TypeScript 接口区分必填和可选字段。仓库的 `describeVenue` 测试还要求提供商显式声明 `assetClass` 和 `marketType`。",
  "",
  ...sections(manifestFields, (field) => field.required ? "必填字段" : "可选字段",
    "| 字段 | 类型 | 用途 |\n| --- | --- | --- |",
    (field) => `| ${inline(field.name)} | ${inline(field.type)} | ${cell(fieldHelp[field.name] ?? field.description) || "—"} |`),
  "## 选择能力",
  "",
  "`facets` 的键决定宿主能调用哪些方法。按需实现[目录和历史](./provider-catalog-history)、[快照、报价与详情](./provider-snapshot-detail)、[实时订阅](./provider-streams)、[历史回填](./provider-lake)或[交易执行](./provider-execution)。",
  "",
  imageBlock("19-provider-manifest-fields", "插件页可以核对提供包和组件。"),
].join("\n");
writePage("provider-manifest-fields.mdx", "title: VenueManifest 字段\ndescription: 查阅 VenueManifest 的必填项和可选字段，核对来源标识、市场键、默认标的、资产类别和能力声明，了解仓库契约测试的额外要求。", manifestBody);

function actionSection({ name }) {
  switch (name.split(".")[0]) {
    case "account": case "allocation": case "portfolio": case "reconcile": case "risk": return "账户、组合与风控";
    case "data": case "detail": case "research": case "finnhub": return "目录、行情与研究";
    case "chart": case "backtest": return "图表与回测";
    case "download": return "数据下载";
    case "executor": case "live": case "strategy": return "策略与执行会话";
    default: return "设置与服务";
  }
}

const actionBody = [
  "下表按功能列出核心和数据源插件的动作。在对话中用 [invest_action](./invest-action) 的 `list_actions` 查当前会话可用的动作，用 `view_action` 查参数和示例。",
  "",
  "## 查看参数、示例和返回结构",
  "",
  "安装并启用 `dsh-invest-executor-context` 后，进入执行会话的 **上下文 → 动作目录**，展开动作。点击 **查看 JSON** 可读参数 schema，有示例时可复制调用。",
  "",
  "用 `GET /dsh-invest/action-catalog` 一次读取当前环境注册的全部宿主动作。加上 `?sessionId=<DSH 对话 ID>` 后还会包含该对话已就绪的客户端动作。响应的 `actions` 数组中，每一项对应一个动作。",
  "",
  "| 字段 | 内容 |",
  "| --- | --- |",
  "| `name`、`title`、`args` | 动作名、说明和参数 schema |",
  "| `examples`、`example` | 通过参数校验的示例参数列表，以及用第一组参数组成的完整调用 |",
  "| `returns` | 成功结果的结构说明，详细程度由动作定义决定 |",
  "| `errors`、`links` | 可能的错误码和后续动作 |",
  "",
  "示例、返回结构、错误码和后续动作都是可选字段。只查看定义不会执行动作。",
  "",
  "- `host` 在宿主执行，`client` 在客户端执行。`headless` 可在后台运行，`display` 可在后台执行并提示用户去相应页面查看，`render` 需要当前会话的页面就绪。",
  "- `pure` 可重复读取，`mutable` 会改变状态。写入超时先核对结果，尤其不要重复提交订单。`—` 表示静态分析未能确定。",
  "",
  ...sections(actions, actionSection,
    "| 动作 | 执行侧 | 类别 | 幂等性 | 说明 |\n| --- | --- | --- | --- | --- |",
    (row) => `| ${inline(row.name)} | ${row.side} | ${row.kind} | ${row.idempotency} | ${cell(row.title)} |`),
  "## 核对执行结果",
  "",
  imageBlock("20-actions", "在策略页找到对应的执行会话，再核对委托和成交。"),
].join("\n");
writePage("actions.mdx", "title: 动作索引\ndescription: 按功能查找 invest_action 的动作名称、执行位置和幂等性，判断调用是否会改变状态，并通过宿主目录查询当前会话可用的动作与参数。", actionBody);

function routeSection({ path }) {
  switch (path.split("/")[2]) {
    case "action-catalog": case "action-traces": case "actions": return "动作目录与调用";
    case "catalog": case "data": case "datasets": case "detail": case "router": case "scenes": return "行情、目录与数据集";
    case "charts": case "detail-chart": case "watchlist": return "图表与自选";
    case "executor-sessions": case "trading": return "执行会话与交易";
    case "lake": return "行情湖";
    case "provider-config": case "provider-status": case "sources": return "数据源与凭据配置";
    default: return "宿主、偏好与诊断";
  }
}

const routeBody = [
  "路径以 DSH 服务地址为基准。将 `:venue`、`:ticker` 等占位符换成实际值。例如 `GET /dsh-invest/data/tencent/bars?ticker=600519&timeframe=D&limit=3` 请求最近三根日线。排查步骤见[数据读取与订阅](./data-flow)。",
  "",
  "路由存在不代表当前环境具备访问权限。`/dsh-invest/actions` 和 `/dsh-invest/actions/:name` 需要 CLI 令牌。只查动作定义请使用[动作目录](./actions)。",
  "",
  ...sections(routes, routeSection, "| 方法 | 路径 |\n| --- | --- |",
    (row) => `| ${row.method} | ${inline(row.path)} |`),
  "## 核对版本",
  "",
  imageBlock("21-http-routes", "接口与预期不一致时，先在插件页核对安装版本。"),
].join("\n");
writePage("http-routes.mdx", "title: HTTP 路由\ndescription: 按功能查阅 DSH 宿主的 HTTP 方法和路由路径，了解如何替换参数、查询历史行情、读取动作目录，以及哪些动作调用需要 CLI 令牌。", routeBody);

const configBody = [
  `以下字段属于核心插件 ${packageLink("dsh-invest", inline("dsh-invest"))}。数据提供商的密钥和网络代理另见[配置数据源](./data-sources)。`,
  "",
  ...sections(configFields, (field) => field.editable ? "可在线修改的偏好" : "部署配置（cordis.yml）",
    "| 字段 | 取值 | 默认值 | 说明 |\n| --- | --- | --- | --- |",
    (field) => `| ${inline(field.name)} | ${field.type} | ${field.defaultText} | ${cell(field.description)} |`),
  "部署配置不在插件偏好表单中显示，修改后需要重新加载插件。诊断数据的去向和退出方式见[数据存储与隐私](./privacy)。",
  "",
  imageBlock("22-config", "工作台设置还包括回放等页面选项。"),
].join("\n");
writePage("config.mdx", "title: 核心配置字段\ndescription: 查找核心插件的配置字段、取值和默认值，区分可在线修改的用户偏好与仅在 cordis.yml 中设置的日志、场景选源和执行会话恢复参数。", configBody);

console.log(`gen-reference: ${packages.size} 包 / ${venues.length} venues / ${manifestFields.length} manifest 字段 / ${actions.length} 动作 / ${routes.length} 路由 / ${configFields.length} 配置字段`);
