/**
 * 产物行为验证(发布前必跑)。
 *
 * 这个脚本**不碰宿主、不装插件**:它把 `lib/index.js` 与 `lib/client.js` 当作
 * 纯产物,用替身构造宿主契约,逐条断言两侧真的按约定工作。
 *
 * 为什么需要它:esbuild 只保证「能打包」,不保证「接对了」——
 * banner id 写错、席位 key 写错、`apply` 不导出、handler 形状不对,
 * 全都能构建通过而在真实宿主里静默失效(或整条客户端启动链 pending)。
 * 静态检查抓不到这些,只有真的调用一次才行。
 * @module dsh-invest/scripts/verify
 */

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

/** 断言失败即退出码 1(收集全部失败再报,不要第一个错就停)。 */
const failures = [];

/**
 * 记录一条断言结果。
 * @param ok - 是否通过。
 * @param label - 断言的可读描述。
 * @param detail - 失败时附带的现场。
 */
function check(ok, label, detail = '') {
  if (ok) {
    console.log(`  ✓ ${label}`);
    return;
  }
  console.error(`  ✗ ${label}${detail === '' ? '' : ` —— ${detail}`}`);
  failures.push(label);
}

/** 把响应替身收集成可断言的结构。 */
function makeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body ?? '';
    },
  };
  return res;
}

/** 发一次请求给 handler,返回响应替身。 */
function call(handler, { method = 'GET', url = '/', address = '127.0.0.1' }) {
  const res = makeRes();
  handler({ method, url, socket: { remoteAddress: address } }, res);
  return res;
}

/** JSON 解析响应体(解析失败返回 null,由调用方断言)。 */
function json(res) {
  try {
    return JSON.parse(res.body);
  } catch {
    return null;
  }
}

// ---------- host 半 ----------

console.log('host 半 (lib/index.js):');
const host = await import('../lib/index.js');
check(host.name === 'dsh-invest', '导出 name === dsh-invest', String(host.name));
check(typeof host.apply === 'function', '导出 apply 函数');
check(host.ROUTE_PREFIX === '/dsh-invest', '导出 ROUTE_PREFIX', String(host.ROUTE_PREFIX));
check(typeof host.createInvestHandler === 'function', '导出 createInvestHandler');

// 路由表:handler 自身的行为
const handler = host.createInvestHandler();
const health = call(handler, { url: '/health' });
const healthBody = json(health);
check(health.statusCode === 200, 'GET /health → 200', String(health.statusCode));
check(healthBody?.ok === true, 'GET /health 回 ok:true');
check(healthBody?.stages === 4, 'GET /health 报阶段数 4', String(healthBody?.stages));
check(health.headers['cache-control'] === 'no-store', 'health 明确禁缓存');
check(
  health.headers['content-type'] === 'application/json; charset=utf-8',
  'health 的 content-type 是 JSON',
  String(health.headers['content-type']),
);

const stages = call(handler, { url: '/stages' });
const stagesBody = json(stages);
check(stages.statusCode === 200, 'GET /stages → 200', String(stages.statusCode));
check(stagesBody?.value?.length === 4, 'GET /stages 回 4 个阶段', String(stagesBody?.value?.length));
/*
 * 阶段 id 序列是**对外契约**(界面、路由与将来的持久化都按 id 引用),
 * 所以这里逐项钉住,而不是只查首尾 —— 只查首尾时,中间插错/漏掉一个 id 不会被发现。
 * 「决策 / 建仓 / 持有」三者合并成「交易」的那次改动,正是靠这条断言证明合并生效。
 */
const stageIds = stagesBody?.value?.map((one) => one.id);
check(
  JSON.stringify(stageIds) === JSON.stringify(['discover', 'research', 'trade', 'review']),
  '阶段 id 序列是 discover → research → trade → review',
  JSON.stringify(stageIds),
);
for (const gone of ['decide', 'entry', 'hold']) {
  check(!stageIds?.includes(gone), `已合并的阶段 id「${gone}」不再出现`);
}

// 合并不能把内容丢掉:交易阶段必须同时带着原来三段的关键产出与错误。
const tradeStage = stagesBody?.value?.find((one) => one.id === 'trade');
check(tradeStage?.title === '交易', '交易阶段的标题是「交易」', String(tradeStage?.title));
check(tradeStage?.slug === 'trade', '交易阶段的 slug 是 trade', String(tradeStage?.slug));
for (const artifact of ['买入理由与失效条件', '分批计划', '成交记录与持仓成本', '跟踪清单']) {
  check(tradeStage?.artifacts?.includes(artifact) === true, `交易阶段保留产出物「${artifact}」`);
}
for (const pitfall of ['一次性满仓', '计划外的追高', '把波动当逻辑变化']) {
  check(tradeStage?.pitfalls?.includes(pitfall) === true, `交易阶段保留常见错误「${pitfall}」`);
}
check(
  (tradeStage?.artifacts?.length ?? 0) > 3 && (tradeStage?.pitfalls?.length ?? 0) > 2,
  '交易阶段因合并而比其余阶段更厚(产出与错误都不止两条)',
);

check(
  stagesBody?.value?.every((one) => Array.isArray(one.artifacts) && one.artifacts.length > 0),
  '每个阶段都有产出物',
);

// 全路径形式也要容错(有的载体给 /dsh-invest/stages 而不是 /stages)
const fullPath = call(handler, { url: '/dsh-invest/stages' });
check(fullPath.statusCode === 200, '全路径 /dsh-invest/stages 也命中', String(fullPath.statusCode));

// 访问门:非本机一律 403(这是安全边界,不是提示)
const remote = call(handler, { url: '/stages', address: '10.0.0.5' });
check(remote.statusCode === 403, '非 loopback 请求 → 403', String(remote.statusCode));
const noAddress = call(handler, { url: '/stages', address: '' });
check(noAddress.statusCode === 403, '读不到远端地址 → 拒绝(不做放行降级)', String(noAddress.statusCode));

// 方法门与 404
const post = call(handler, { url: '/stages', method: 'POST' });
check(post.statusCode === 405, 'POST → 405', String(post.statusCode));
const missing = call(handler, { url: '/nope' });
check(missing.statusCode === 404, '未知路由 → 404', String(missing.statusCode));
check(
  Array.isArray(json(missing)?.error?.routes) && json(missing).error.routes.length === 2,
  '404 响应里列出可用路由',
);

// apply 的接线:webServer 可选注入 + 注册 + 清理
{
  const registered = [];
  const cleanups = [];
  let disposeCalls = 0;
  const ctx = {
    effect(fn) {
      cleanups.push(fn());
    },
    inject(deps, fn) {
      check(deps.includes('webServer'), 'apply 通过 ctx.inject 注入 webServer');
      check(typeof fn === 'function', 'apply 的 inject 回调是函数');
      fn({
        get(name) {
          return name === 'webServer'
            ? {
              register(route) {
                registered.push(route);
                return () => { disposeCalls += 1; };
              },
            }
            : undefined;
        },
      });
      return { dispose() {} };
    },
  };
  host.apply(ctx);
  check(registered.length === 1, 'apply 注册了 1 条路由', String(registered.length));
  check(registered[0]?.kind === 'prefix', '注册的是 prefix 路由', String(registered[0]?.kind));
  check(registered[0]?.path === '/dsh-invest', '路由前缀是 /dsh-invest', String(registered[0]?.path));
  check(typeof registered[0]?.handler === 'function', '路由带 handler');
  check(cleanups.length === 1 && typeof cleanups[0] === 'function', 'apply 登记了清理函数');
  cleanups[0]?.();
  check(disposeCalls === 1, '清理时调用了路由 disposer', String(disposeCalls));
}

// webServer 缺席时不能抛错(缺服务只是少一条路由)
{
  let threw = null;
  try {
    host.apply({
      effect() {},
      inject(_deps, fn) { fn({ get: () => undefined }); return { dispose() {} }; },
    });
  } catch (error) {
    threw = error;
  }
  check(threw === null, 'webServer 缺席时 apply 不抛错', String(threw));
}

// ---------- 浏览器半 ----------

console.log('浏览器半 (lib/client.js):');
const clientCode = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');

// 产物是给 __ModuleLoader__ 的 CJS factory,不是模块:在替身 window 上执行它。
let registration = null;
const win = {
  __ModuleLoader__: {
    load(def) {
      registration = def;
    },
  },
};
// eslint-disable-next-line no-new-func
new Function('window', clientCode)(win);
check(registration !== null, '产物调用了 window.__ModuleLoader__.load');
check(registration?.id === 'dsh-invest', 'factory id 与包名一致', String(registration?.id));
check(typeof registration?.factory === 'function', 'load 拿到 factory 函数');

// 替身模块表:react 系是平台种子模块,必须由宿主 require 提供。
const createElement = (type, props, ...children) => ({
  kind: 'element', type, props: props ?? {}, children,
});
const jsx = (type, props) => ({ kind: 'jsx', type, props: props ?? {} });
const Fragment = Symbol('Fragment');
const fakeRequire = createRequire(import.meta.url);
const platformModules = {
  react: { createElement, Fragment, default: { createElement, Fragment } },
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment, default: { jsx, jsxs: jsx } },
  'react-dom': {},
  'react-dom/client': {},
};
const requireShim = (spec) => {
  if (Object.prototype.hasOwnProperty.call(platformModules, spec)) return platformModules[spec];
  // 其余(相对路径/未提供的 @deepseek-ai/*)照常抛错 —— 抛错说明 externals 漂了。
  return fakeRequire(spec);
};

const clientMod = registration.factory(requireShim);
check(clientMod.name === 'dsh-invest', '客户端半导出 name', String(clientMod.name));
check(typeof clientMod.apply === 'function', '客户端半导出 apply');
check(
  Array.isArray(clientMod.inject) && clientMod.inject.includes('slots'),
  '静态 inject 里有 slots',
  JSON.stringify(clientMod.inject),
);
check(
  Array.isArray(clientMod.inject) && !clientMod.inject.includes('sidebarRightTabs'),
  '静态 inject 里**没有** sidebarRightTabs(否则服务晚到会挡住启动链)',
);

// 替身 DOM + 席位
const styleTags = [];
const doc = {
  getElementById(id) {
    return styleTags.find((one) => one.id === id) ?? null;
  },
  createElement() {
    return { id: '', textContent: '' };
  },
  head: {
    appendChild(node) {
      styleTags.push(node);
    },
  },
};
const seats = {};
const tabTypes = [];
let titleDisposed = 0;
let bodyDisposed = 0;
let typeDisposed = 0;
const tabs = {
  register(def) {
    tabTypes.push(def);
    return () => { typeDisposed += 1; };
  },
};
const slots = {
  inject(_name, fn) {
    return fn();
  },
  register(spec, component) {
    seats[spec.name] = { spec, component };
    return () => {
      if (spec.name === 'sidebar.right.pane.tab') bodyDisposed += 1;
      else titleDisposed += 1;
    };
  },
};
let injectDeps = null;
const clientCtx = {
  effect() {},
  inject(deps, fn) {
    injectDeps = deps;
    fn({ get: (name) => (name === 'sidebarRightTabs' ? tabs : undefined) });
    return { dispose() {} };
  },
  slots,
};

// ensureStyles 需要 document;临时挂到全局,跑完还回去。
const hadDocument = 'document' in globalThis;
const previousDocument = globalThis.document;
globalThis.document = doc;
let applyThrew = null;
try {
  clientMod.apply(clientCtx);
} catch (error) {
  applyThrew = error;
} finally {
  if (hadDocument) globalThis.document = previousDocument;
  else delete globalThis.document;
}
check(applyThrew === null, 'client apply 不抛错', String(applyThrew));
check(styleTags.length === 1, '注入了 1 个 <style> 标签', String(styleTags.length));
check(styleTags[0]?.id === 'dsh-invest-styles', 'style 标签 id 正确', String(styleTags[0]?.id));
check(
  typeof styleTags[0]?.textContent === 'string' && styleTags[0].textContent.includes('.dsh-invest-root'),
  'style 内容含 .dsh-invest-root 作用域',
);
check(
  typeof styleTags[0]?.textContent === 'string' && !/(^|\n)\s*body\s*\{/.test(styleTags[0].textContent),
  'style 里没有裸 body 选择器(不会污染宿主)',
);

check(injectDeps?.includes('sidebarRightTabs') === true, '通过 ctx.inject 等 sidebarRightTabs');

// 第一次 apply 之后应当**恰好**注册一个 tab 类型。这一条要在下面的幂等复跑之前取,
// 否则会把自己复跑出来的第二次注册算进来(这一版就踩过)。
const tabTypesAfterFirstApply = tabTypes.length;

// 幂等:再注入一次不应该多一个 style
{
  const before = styleTags.length;
  const had = 'document' in globalThis;
  const prev = globalThis.document;
  globalThis.document = doc;
  clientMod.apply(clientCtx);
  if (had) globalThis.document = prev;
  else delete globalThis.document;
  check(styleTags.length === before, 'styles 注入是幂等的', `${before} → ${styleTags.length}`);
}

check(tabTypesAfterFirstApply === 1, '注册了 1 个 tab 类型', String(tabTypesAfterFirstApply));
check(tabTypes[0]?.id === 'dsh-invest', 'tab id 是 dsh-invest', String(tabTypes[0]?.id));
check(tabTypes[0]?.kind === 'dsh-invest', 'tab kind 是 dsh-invest', String(tabTypes[0]?.kind));
check(tabTypes[0]?.priority === 'extension', 'tab priority 是 extension');
check(tabTypes[0]?.title?.() === 'invest', 'tab 显示名是 invest', String(tabTypes[0]?.title?.()));
check(Array.isArray(tabTypes[0]?.guide) && tabTypes[0].guide.length === 1, 'guide 有 1 条');

// guide 里的图标必须真的能渲染(写错就是胶囊上一个空位)
const icon = tabTypes[0]?.guide?.[0]?.icon;
let iconEl = null;
try {
  iconEl = icon?.({ size: 16 });
} catch (error) {
  iconEl = error;
}
check(iconEl?.type === 'svg', 'guide 图标返回 svg 元素', String(iconEl?.type ?? iconEl));

// 正文席位 + 标题席位
check(
  seats['sidebar.right.pane.tab']?.spec?.key === 'dsh-invest',
  '正文席位 key 是 dsh-invest',
  String(seats['sidebar.right.pane.tab']?.spec?.key),
);
check(
  seats['sidebar.right.pane.tab.title']?.spec?.key === 'dsh-invest',
  '标题席位 key 是 dsh-invest',
  String(seats['sidebar.right.pane.tab.title']?.spec?.key),
);

// 正文组件必须能真的渲染出六阶段。
// 席位拿到的是 `() => createElement(InvestPage, null)` —— 调用一次得到的是
// **指向** InvestPage 的元素,还要再调用那个函数组件才拿到真正的树。
// (React 会替我们做这一步;替身环境里必须自己做,否则断言的是外壳而不是内容。)
const body = seats['sidebar.right.pane.tab']?.component;
let tree = null;
let renderThrew = null;
try {
  const outer = body();
  tree = typeof outer?.type === 'function' ? outer.type(outer.props) : outer;
} catch (error) {
  renderThrew = error;
}
check(renderThrew === null, '正文组件渲染不抛错', String(renderThrew));
check(tree?.props?.className === 'dsh-invest-root', '正文根元素带 dsh-invest-root', String(tree?.props?.className));
const rendered = JSON.stringify(tree ?? null, (_key, value) => (typeof value === 'symbol' ? String(value) : value));
for (const text of ['发现', '研究', '交易', '复盘']) {
  check(rendered.includes(text), `正文渲染出阶段「${text}」`);
}
check(rendered.includes('discover') && rendered.includes('review'), '正文渲染出阶段 slug');

// 标题组件也要能渲染
let titleTree = null;
try {
  titleTree = seats['sidebar.right.pane.tab.title']?.component();
} catch (error) {
  titleTree = error;
}
check(Array.isArray(titleTree?.children) || titleTree?.kind !== undefined, '标题组件渲染返回节点');

// ---------- 结论 ----------

if (failures.length > 0) {
  console.error(`\ndsh-invest: 验证失败 ${failures.length} 项。`);
  process.exit(1);
}
console.log('\ndsh-invest: 两侧产物行为验证全部通过。');
