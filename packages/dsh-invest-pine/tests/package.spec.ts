/**
 * 包清单的契约:许可证边界与 DSH 装载面。
 *
 * 这些字段没有一个会在运行时抛错 —— 装错了、许可证写错了,都要等到发布之后
 * 才会有人发现,所以在这里逐条钉住。
 */
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

interface Manifest {
  name?: string;
  version?: string;
  type?: string;
  license?: string;
  main?: string;
  exports?: Record<string, string>;
  files?: string[];
  dsh?: { bundle?: { patch?: string }; client?: { platform?: string } };
  peerDependencies?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: { node?: string };
}

const manifest = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8'),
) as Manifest;

describe('package.json', () => {
  it('是 AGPL-3.0-only 的独立包,不是私有包', () => {
    expect(manifest.name).toBe('dsh-invest-pine');
    expect(manifest.version).toBe('0.1.0');
    expect(manifest.license).toBe('AGPL-3.0-only');
    expect(manifest.type).toBe('module');
    // private 一旦为真,pnpm publish 会直接拒绝 —— 但包本身要能发布。
    expect((manifest as { private?: boolean }).private).toBeUndefined();
  });

  it('两个半都有导出,主入口指向 host 半', () => {
    expect(manifest.main).toBe('./lib/index.js');
    expect(manifest.exports).toEqual({
      '.': './lib/index.js',
      './client': './lib/client.js',
      './package.json': './package.json',
    });
  });

  it('把核心与 pinets 声明为 peer,且四个 AGPL/运行期包只在正确的分组里', () => {
    // workspace:^ 发布时变成 ^0.1.0(不是精确 0.1.0):子插件要接受核心的补丁版本。
    expect(manifest.peerDependencies?.['dsh-invest']).toBe('workspace:^');
    expect(manifest.peerDependencies?.pinets).toBe('>=0.11');
    // 核心是 peer(由宿主提供);写进 dependencies 会让同一个进程里装进第二份核心。
    expect(manifest.dependencies?.['dsh-invest']).toBeUndefined();
    expect(manifest.devDependencies?.['dsh-invest']).toBe('workspace:*');
    expect(manifest.dependencies?.['@luxalgo/vela-pinets']).toBe('^0.2.16');
    expect(manifest.devDependencies?.pinets).toBe('^0.11.1');
  });

  it('声明 DSH 客户端装载面与 bundle patch', () => {
    expect(manifest.dsh?.client?.platform).toBe('web');
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml');
    expect(manifest.files).toContain('cordis.patch.yml');
  });

  it('发布内容包含许可证与两个产物,不包含源码或 sourcemap', () => {
    expect(manifest.files).toEqual(expect.arrayContaining([
      'lib/index.js',
      'lib/client.js',
      'LICENSE',
      'README.md',
      'THIRD-PARTY-NOTICES.md',
    ]));
    expect(manifest.files?.some((file) => file.endsWith('.map'))).toBe(false);
    expect(manifest.files?.some((file) => file.startsWith('src/'))).toBe(false);
  });

  it('cordis patch 插入的正是本包', async () => {
    const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8');
    expect(patch).toContain('id: dsh-invest-pine');
    expect(patch).toContain('name: dsh-invest-pine');
  });

  it('LICENSE 是 AGPL 全文,而不是摘要', async () => {
    const text = await readFile(new URL('../LICENSE', import.meta.url), 'utf8');
    expect(text.startsWith('                    GNU AFFERO GENERAL PUBLIC LICENSE')).toBe(true);
    expect(text).toContain('Version 3, 19 November 2007');
    expect(Buffer.byteLength(text)).toBeGreaterThan(30_000);
  });

  it('README 第一行声明许可证边界', async () => {
    const text = await readFile(new URL('../README.md', import.meta.url), 'utf8');
    const firstLine = text.split('\n')[0] ?? '';
    expect(firstLine).toContain('AGPL-3.0-only');
    expect(firstLine).toMatch(/MIT/);
  });

  it('THIRD-PARTY-NOTICES 逐个列出打包的第三方', async () => {
    const text = await readFile(new URL('../THIRD-PARTY-NOTICES.md', import.meta.url), 'utf8');
    expect(text).toContain('@luxalgo/vela-pinets');
    expect(text).toContain('pinets');
    expect(text).toContain('@luxalgo/vela');
    expect(text).toContain('AGPL-3.0-only');
    expect(text).toContain('Apache-2.0');
  });
});
