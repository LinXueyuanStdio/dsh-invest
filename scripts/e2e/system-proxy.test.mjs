import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveE2eProxy } from './system-proxy.mjs';

function detect(platform, output, env = {}) {
  return resolveE2eProxy({ platform, env, command: () => output, read: () => output });
}

test('Windows 只读已启用的代理，单地址同时供 DSH 与 Node 子进程使用', () => {
  const settings = '    ProxyEnable    REG_DWORD    0x1\r\n    ProxyServer    REG_SZ    127.0.0.1:4780\r\n';
  const { env, url } = detect('win32', settings);
  assert.equal(url, 'http://127.0.0.1:4780');
  assert.equal(env.HTTP_PROXY, url);
  assert.equal(env.HTTPS_PROXY, url);
  assert.equal(env.NODE_USE_ENV_PROXY, '1');
  assert.equal(detect('win32', settings.replace('0x1', '0x0')).url, undefined);
});

test('Windows 按协议选择，HTTPS 目标走独立的 CONNECT 代理', () => {
  const { env, url } = detect('win32', [
    'ProxyEnable REG_DWORD 0x1',
    'ProxyServer REG_SZ http=a.test:8080; HTTPS = b.test:8081;socks=other:1080',
    'ProxyOverride REG_SZ *.intranet;<local>',
  ].join('\n'));
  assert.equal(env.HTTP_PROXY, 'http://a.test:8080');
  assert.equal(env.HTTPS_PROXY, 'http://b.test:8081');
  assert.equal(url, env.HTTPS_PROXY);
  assert.ok(env.NO_PROXY.includes('*.intranet'));
});

test('系统例外包含所有地址时，DSH 也保持直连', () => {
  const settings = 'ProxyEnable REG_DWORD 0x1\nProxyServer REG_SZ localhost:3128\nProxyOverride REG_SZ <local>;*';
  assert.deepEqual(detect('win32', settings), { env: {} });
});

test('macOS scutil 区分开关与例外，忽略禁用项和 PAC', () => {
  const mac = `<dictionary> {
    HTTPEnable : 0
    HTTPProxy : old
    HTTPPort : 8123
    HTTPSEnable : 1
    HTTPSProxy : ::1
    HTTPSPort : 8118
    ExceptionsList : <array> {
      0 : *.local
    }
  }`;
  const { env, url } = detect('darwin', mac);
  assert.equal(url, 'http://[::1]:8118');
  assert.ok(env.NO_PROXY.includes('*.local'));
  assert.equal(detect('darwin', 'ProxyAutoConfigEnable : 1').url, undefined);
});

test('Linux GNOME 手动代理和例外，自动或禁用时不读残留地址', () => {
  const gnome = `org.gnome.system.proxy mode 'manual'
org.gnome.system.proxy ignore-hosts ['localhost', '*.lan']
org.gnome.system.proxy.http host 'localhost'
org.gnome.system.proxy.http port 8888
org.gnome.system.proxy.https host ''
org.gnome.system.proxy.https port 0`;
  const { env, url } = detect('linux', gnome);
  assert.equal(url, 'http://localhost:8888');
  assert.ok(env.NO_PROXY.includes('*.lan'));
  assert.equal(detect('linux', gnome.replace('manual', 'auto')).url, undefined);
});

test('Linux KDE 从当前用户配置目录读手动代理，不采用其他桌面的旧配置', () => {
  const kde = '[Proxy Settings]\nProxyType=1\nhttpProxy=http://cache.test 3128\nNoProxyFor=.internal,localhost';
  const { env, url } = resolveE2eProxy({
    platform: 'linux', env: { XDG_CURRENT_DESKTOP: 'KDE', XDG_CONFIG_HOME: '/config' },
    command: () => assert.fail('KDE 不应调用 gsettings'),
    read: path => { assert.ok(path.endsWith('kioslaverc')); return kde; },
  });
  assert.equal(url, 'http://cache.test:3128');
  assert.ok(env.NO_PROXY.includes('.internal'));
});

test('显式环境变量优先，Node 保留原有例外并绕过本机服务', () => {
  const { env, url } = resolveE2eProxy({
    env: { https_proxy: 'http://manual:3128', no_proxy: '.example.org', NO_PROXY: 'intranet' },
    command: () => assert.fail('显式代理不查系统'),
  });
  assert.equal(url, 'http://manual:3128');
  assert.equal(env.HTTPS_PROXY, url);
  assert.equal(env.no_proxy, env.NO_PROXY);
  for (const host of ['localhost', '127.0.0.1', '::1', '.example.org', 'intranet']) {
    assert.ok(env.NO_PROXY.split(',').includes(host));
  }
});

test('本机可关自动检测，CI 默认只认环境，离线模式不注入代理', () => {
  for (const env of [{ CI: 'true' }, { DSH_E2E_SYSTEM_PROXY: '0' }, { NO_PROXY: '*' }]) {
    assert.equal(resolveE2eProxy({ env, command: () => assert.fail('不应查系统') }).url, undefined);
  }
  assert.equal(resolveE2eProxy({ env: { CI: 'true', HTTP_PROXY: 'http://ci:3128' } }).url, 'http://ci:3128');
  assert.equal(resolveE2eProxy({ env: { HTTP_PROXY: 'http://ci:3128' }, offline: true }).url, undefined);
});

test('工具缺失、非法地址或仅有 SOCKS 时不注入代理', () => {
  for (const platform of ['win32', 'darwin', 'linux', 'freebsd']) {
    assert.deepEqual(detect(platform, '').env, {});
  }
  for (const address of ['socks=localhost:1080', 'socks5://localhost:1080', 'localhost:99999', 'bad host:80']) {
    assert.equal(detect('win32', 'ProxyEnable REG_DWORD 0x1\nProxyServer REG_SZ ' + address).url, undefined);
  }
});
