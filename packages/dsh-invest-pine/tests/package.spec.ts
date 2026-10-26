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
    // 钉住**配对**:AGPL 是本包,MIT 是核心;只查两个字面量时把两者对调也会通过。
    expect(firstLine).toContain('本包是 **AGPL-3.0-only**');
    expect(firstLine).toContain('与 MIT 许可的核心');
    expect(firstLine).toContain('分开分发');
  });

  it('THIRD-PARTY-NOTICES 逐个列出打包的第三方', async () => {
    const text = await readFile(new URL('../THIRD-PARTY-NOTICES.md', import.meta.url), 'utf8');
    expect(text).toContain('@luxalgo/vela-pinets');
    expect(text).toContain('pinets');
    expect(text).toContain('@luxalgo/vela');
    expect(text).toContain('AGPL-3.0-only');
    expect(text).toContain('Apache-2.0');
    // pinets 的 MIT 转译器依赖随它的浏览器构建一起进产物,不能漏报。
    for (const pkg of ['acorn', 'acorn-walk', 'astring']) {
      expect(text).toContain(`\`${pkg}\``);
    }
    expect(text).toContain('Copyright (C) 2012-2022 by various contributors');
    expect(text).toContain('Copyright (C) 2012-2020 by various contributors');
    expect(text).toContain('Copyright (c) 2015, David Bonnet');
    /*
     * 版本以**产物**为准:pinets 的 dist 内联的是 acorn 8.16.0;本仓库 pnpm 解析到的
     * 8.19.0 根本没进 pine 的 bundle。旧声明写 8.19.0 就是一份不实的清单。
     */
    expect(text).toContain('8.16.0');
    expect(text).not.toContain('8.19.0');
  });
});

/*
 * 许可证边界是**两个清单之间的关系**,单看任何一份都看不出来:
 *  · MIT 核心不能把 AGPL 子插件(或同样 AGPL 的 pinets)写进 dependencies;
 *  · 根 README 必须把「分开分发」这件事写给用户看,而不只是写在包清单里。
 */
describe('许可证边界', () => {
  it('MIT 核心的 dependencies 里没有 AGPL 子插件与 pinets', async () => {
    const core = JSON.parse(
      await readFile(new URL('../../dsh-invest/package.json', import.meta.url), 'utf8'),
    ) as Manifest;
    expect(core.name).toBe('dsh-invest');
    expect(core.license).toBe('MIT');
    expect(core.dependencies?.['dsh-invest-pine']).toBeUndefined();
    expect(core.dependencies?.pinets).toBeUndefined();
    // 反向也要成立:核心连 peer 都不该声明 AGPL 子插件(peer 也会被预检拉进来)。
    expect(core.peerDependencies?.['dsh-invest-pine']).toBeUndefined();
  });

  it('根 README 有「许可证边界」一节,讲清两个包分开分发', async () => {
    const readme = await readFile(new URL('../../../README.md', import.meta.url), 'utf8');
    expect(readme).toContain('## 许可证边界');
    /*
     * 逐行钉住「包 → 许可证」的**配对**,而不是只查 MIT / AGPL 两个字面量:
     * 两个词都在页面上时,把两行对调(核心 AGPL、pine MIT)同样会通过。
     */
    expect(readme).toMatch(/\|\s*\[`packages\/dsh-invest`\]\([^)]*\)\(核心\)\s*\|\s*MIT\s*\|/);
    expect(readme).toMatch(
      /\|\s*\[`packages\/dsh-invest-pine`\]\([^)]*\)\(Pine 引擎\)\s*\|\s*AGPL-3\.0-only\s*\|/,
    );
    // 连接方式是**服务面**,不是代码依赖 —— 这句话是「核心不认识 Pine」的对外说法。
    expect(readme).toContain('investIndicatorEngines');
    expect(readme).toContain('dsh-invest-pine');
    // 第三方清单补全后,README 不能再说「只有 Vela」:MIT 依赖也要点名。
    expect(readme).toContain('@zag-js/*');
    expect(readme).toContain('acorn');
    expect(readme).toMatch(/MIT \/ Apache-2\.0/);
  });
});
