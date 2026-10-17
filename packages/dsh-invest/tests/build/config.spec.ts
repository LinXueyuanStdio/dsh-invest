/**
 * 构建配置的契约:externals 只有一份,banner 由包名参数化。
 *
 * 为什么值得单独钉住:externals 漏一项不会让构建失败 —— esbuild 会把 react 打进
 * 产物,浏览器里于是出现第二个 React 实例,hooks 在运行时才抛错;banner 写错包名
 * 则会被宿主 loader 静默跳过。两种失效都要等到「装进宿主」才暴露,所以在这里用
 * 静态判据挡住。
 *
 * ⚠️ 本文件用**动态 import**(specifier 是运行时拼出来的 URL)读真正的配置模块,
 * 而不是把期望值再抄一遍:抄一份等于让测试与实现各错各的。
 */
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

interface BuildConfig {
  CLIENT_EXTERNAL: string[];
  CLIENT_FOOTER: string;
  clientBanner: (name: string) => string;
  pkg: { name: string };
}

/** 用 URL 而不是字面量 specifier:tsc 不会去解析一个 .mjs 源文件,也就不会要求声明文件。 */
const config = (await import(
  new URL('../../scripts/esbuild-config.mjs', import.meta.url).href
)) as BuildConfig;

const PINE_BUILD_URL = new URL('../../../dsh-invest-pine/scripts/build.mjs', import.meta.url);
const PINE_PKG_URL = new URL('../../../dsh-invest-pine/package.json', import.meta.url);

const pineBuild = await readFile(PINE_BUILD_URL, 'utf8');
const pinePkg = JSON.parse(await readFile(PINE_PKG_URL, 'utf8')) as {
  name: string;
  files?: string[];
};

/** 核心配置模块里浏览器半必须标成 external 的模块(顺序也是契约的一部分)。 */
const EXPECTED_EXTERNAL = [
  'react',
  'react-dom',
  'react-dom/*',
  'react/jsx-runtime',
  '@deepseek-ai/*',
];

describe('CLIENT_EXTERNAL', () => {
  it('核心导出完整的一份 externals,顺序稳定', () => {
    expect(config.CLIENT_EXTERNAL).toEqual(EXPECTED_EXTERNAL);
  });

  it('pine 从核心配置 import,而不是复制一份列表', () => {
    // 共享的**唯一判据**是这条 import 边 —— 复制过去的字面量在这里必须缺席。
    expect(pineBuild).toMatch(
      /import\s*\{[^}]*CLIENT_EXTERNAL[^}]*\}\s*from\s*'\.\.\/\.\.\/dsh-invest\/scripts\/esbuild-config\.mjs'/,
    );
    for (const marker of ["'react-dom/*'", "'react/jsx-runtime'", "'@deepseek-ai/*'", "'react'"]) {
      expect(pineBuild).not.toContain(marker);
    }
  });
});

describe('banner / footer', () => {
  it('核心 banner 用核心包名', () => {
    expect(config.pkg.name).toBe('dsh-invest');
    expect(config.clientBanner(config.pkg.name)).toBe(
      'window.__ModuleLoader__.load({ id: "dsh-invest", factory: (require) => {'
      + '\nvar module = { exports: {} };'
      + '\nvar exports = module.exports;',
    );
  });

  it('pine banner 用 pine 自己的包名', () => {
    expect(pinePkg.name).toBe('dsh-invest-pine');
    expect(config.clientBanner(pinePkg.name)).toContain('id: "dsh-invest-pine"');
    // 包名参数化:pine 的构建脚本必须把**自己的** pkg.name 交给同一个 helper。
    expect(pineBuild).toMatch(/clientBanner\(pkg\.name\)/);
    // 硬编码 banner 会让「改包名」变成一次静默失效 —— 这里不许它存在。
    expect(pineBuild).not.toMatch(/__ModuleLoader__\.load\(\{ id:/);
  });

  it('footer 由同一个常量提供', () => {
    expect(config.CLIENT_FOOTER).toBe('\nreturn module.exports;\n}});');
    expect(pineBuild).toMatch(/CLIENT_FOOTER/);
  });
});

describe('pine 发布清单', () => {
  it('files 里没有 sourcemap(lib/ 会产出 .map,但它们不进 npm 包)', () => {
    expect(pinePkg.files?.some((file) => file.endsWith('.map'))).toBe(false);
  });
});

/*
 * 全链路的顺序是**功能性的**,不是排版偏好:核心的 verify 会跨包断言 pine 的产物,
 * 所以 pine 必须先构建完。顺序错了的表现是「核心 verify 里的跨包断言悄悄跳过」——
 * 一种绿色的失效。
 */
describe('全链路', () => {
  it('根 check:all:先建 pine,再核心,最后 pine', async () => {
    const root = JSON.parse(
      await readFile(new URL('../../../../package.json', import.meta.url), 'utf8'),
    ) as { scripts: Record<string, string> };
    expect(root.scripts['build:all']).toBe(
      'pnpm --filter dsh-invest-pine run build && pnpm --filter dsh-invest run build',
    );
    expect(root.scripts['check:all']).toBe(
      'pnpm run build:all && pnpm --filter dsh-invest run check:all && pnpm --filter dsh-invest-pine run check:all',
    );
  });

  it('CI:先去重装依赖,再建 pine、建核心,最后跑 pine 的 check:all', async () => {
    const ci = await readFile(new URL('../../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
    expect(ci).toContain('pnpm install --frozen-lockfile');
    const install = ci.indexOf('pnpm install --frozen-lockfile');
    const pineBuild = ci.indexOf('run: pnpm --filter dsh-invest-pine run build');
    const coreBuild = ci.indexOf('run: pnpm run build');
    const pineCheck = ci.indexOf('pnpm --filter dsh-invest-pine run check:all');
    expect(install).toBeGreaterThan(-1);
    expect(pineBuild).toBeGreaterThan(install);
    // 核心构建必须在 pine 之后:core verify 要看到 pine 的 lib。
    expect(coreBuild).toBeGreaterThan(pineBuild);
    // pine 的 check:all 在核心那串 step 之后收尾。
    expect(pineCheck).toBeGreaterThan(coreBuild);
  });
});
