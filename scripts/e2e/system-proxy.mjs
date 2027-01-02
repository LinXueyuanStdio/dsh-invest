import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

// 只读静态代理。桌面工具缺失、无会话或超时都不应阻止测试启动。
function command(file, args) {
  try {
    return execFileSync(file, args, {
      encoding: 'utf8', timeout: 2_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return '';
  }
}

function endpoint(value, port) {
  if (!value) return;
  if (port !== undefined) {
    if (!Number(port)) return;
    const host = value.includes(':') && !value.startsWith('[') ? '[' + value + ']' : value;
    value = host + ':' + port;
  }
  try {
    const url = new URL(value.includes('://') ? value : 'http://' + value);
    if (url.protocol !== 'http:' || url.port === '0' || url.pathname !== '/' || url.search || url.hash) return;
    return url.href.slice(0, -1);
  } catch {
    return undefined;
  }
}

function windowsProxy(run) {
  const output = run('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings']);
  const values = Object.fromEntries([...output.matchAll(/^[ \t]*(ProxyEnable|ProxyServer|ProxyOverride)[ \t]+REG_\w+[ \t]+(.+)$/gimu)]
    .map(([, key, value]) => [key.toLowerCase(), value.trim()]));
  const server = values.proxyserver;
  if (Number(values.proxyenable) !== 1 || !server) return;
  const addresses = server.includes('=')
    ? Object.fromEntries([...server.matchAll(/(?:^|;)\s*(https?)\s*=\s*([^;]+)/giu)]
      .map(([, key, address]) => [key.toLowerCase(), address.trim()]))
    : { http: server };
  return { http: addresses.http, https: addresses.https, bypass: values.proxyoverride, source: 'Windows' };
}

function macProxy(run) {
  const output = run('/usr/sbin/scutil', ['--proxy']);
  const values = Object.fromEntries([...output.matchAll(/^\s*(HTTPS?(?:Enable|Proxy|Port))\s+:\s+(\S+)/gmu)]
    .map(([, key, value]) => [key, value]));
  const address = key => values[key + 'Enable'] === '1'
    ? endpoint(values[key + 'Proxy'], values[key + 'Port']) : undefined;
  const exceptions = /ExceptionsList\s*:\s*<array>\s*\{([^}]*)\}/u.exec(output)?.[1] ?? '';
  const bypass = [...exceptions.matchAll(/\d+\s+:\s+(\S+)/gu)].map(match => match[1]).join(',');
  return { http: address('HTTP'), https: address('HTTPS'), bypass, source: 'macOS' };
}

function linuxProxy(env, run, read) {
  const desktop = env.XDG_CURRENT_DESKTOP ?? env.DESKTOP_SESSION ?? '';
  if (/kde|plasma/iu.test(desktop) || env.KDE_FULL_SESSION === 'true') {
    let ini;
    try {
      ini = read(join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config'), 'kioslaverc'), 'utf8');
    } catch {
      return;
    }
    const section = ini.split('[Proxy Settings]')[1]?.split(/\n\[/u)[0] ?? '';
    const values = Object.fromEntries([...section.matchAll(/^(\w+)=(.*)$/gmu)].map(([, key, value]) => [key, value.trim()]));
    if (values.ProxyType !== '1') return;
    // KDE 把端口写在主机名后的空格之后。
    const address = value => value?.replace(/\s+(\d+)$/u, ':$1');
    return { http: address(values.httpProxy), https: address(values.httpsProxy), bypass: values.NoProxyFor, source: 'KDE' };
  }
  const output = run('gsettings', ['list-recursively', 'org.gnome.system.proxy']);
  const values = Object.fromEntries([...output.matchAll(/^org\.gnome\.system\.proxy(\.\w+)? (\S+) (.+)$/gmu)]
    .map(([, group, key, value]) => [(group ?? '') + '.' + key, value.replace(/^'|'$/gu, '')]));
  if (values['.mode'] !== 'manual') return;
  const address = key => endpoint(values[key + '.host'], values[key + '.port']);
  const bypass = [...(values['.ignore-hosts'] ?? '').matchAll(/'([^']+)'/gu)].map(match => match[1]).join(',');
  return { http: address('.http'), https: address('.https'), bypass, source: 'GNOME' };
}

/** 只返回要注入本次子进程的变量，调用方保留原始启动环境。 */
export function resolveE2eProxy({
  env = process.env, platform = process.platform, offline = false, command: run = command, read = readFileSync,
} = {}) {
  const direct = { env: {} };
  const bypass = [env.no_proxy, env.NO_PROXY, 'localhost,127.0.0.1,::1,[::1]'];
  if (offline || bypass.some(list => list?.split(/[,\s]+/u).includes('*'))) return direct;
  const fallback = env.all_proxy || env.ALL_PROXY;
  let proxy = {
    http: env.http_proxy || env.HTTP_PROXY || fallback,
    https: env.https_proxy || env.HTTPS_PROXY || fallback,
    source: '环境变量',
  };
  if (!proxy.http && !proxy.https) {
    if (env.DSH_E2E_SYSTEM_PROXY === '0' || (env.CI && env.DSH_E2E_SYSTEM_PROXY !== '1')) return direct;
    if (platform === 'win32') proxy = windowsProxy(run);
    else if (platform === 'darwin') proxy = macProxy(run);
    else if (platform === 'linux') proxy = linuxProxy(env, run, read);
  }
  const httpUrl = endpoint(proxy?.http);
  const httpsUrl = endpoint(proxy?.https);
  // DSH 只接受一条 HTTP CONNECT 代理，优先采用 HTTPS 目标的配置。
  const url = httpsUrl ?? httpUrl;
  if (!url) return direct;
  const hosts = [...bypass, proxy.bypass].filter(Boolean).join(',').split(/[,;\s]+/u);
  if (hosts.includes('*')) return direct;
  const noProxy = [...new Set(hosts.filter(host => host && host !== '<local>'))].join(',');
  return {
    source: proxy.source,
    url,
    env: {
      HTTP_PROXY: httpUrl ?? url, HTTPS_PROXY: url,
      http_proxy: httpUrl ?? url, https_proxy: url,
      NO_PROXY: noProxy, no_proxy: noProxy, NODE_USE_ENV_PROXY: '1',
    },
  };
}

export function configureE2eProxy(options) {
  const proxy = resolveE2eProxy(options);
  if (proxy.url) {
    // NODE_USE_ENV_PROXY 在 Node 启动时读取。当前进程还会自行探测行情湖上游。
    http.setGlobalProxyFromEnv?.(proxy.env);
    console.info('[e2e] 已启用代理（' + proxy.source + '），本机回环地址直连');
  }
  return proxy;
}
