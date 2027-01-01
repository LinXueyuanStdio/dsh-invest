import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * 宿主 UI 原语在 jsdom 里必须换成替身。真身(registry 上的 `0.2.0-rc.2`)没声明任何
 * `dependencies`,入口却静态 import 了 clsx / shiki / simple-icons / mdast-util-* ——
 * 那些由**宿主自己的打包**保证,在 pnpm 的 isolated linker 下一个都解析不到,于是
 * vitest 在收集阶段就红(`Cannot find package 'clsx'`),一条用例都跑不到。
 *
 * ⚠️ 这条 alias **只在测试里**生效:`scripts/esbuild-config.mjs` 仍把 `@deepseek-ai/*`
 * 整个标成 external,所以产物里只有一行 `require`(由 `scripts/verify-plugin.mjs`
 * 与人工核对产物确认)。替身本体与它的维护契约见 `tests/client/helpers/primitives-stub.tsx`。
 *
 * `find` 用锚定正则而不是字符串:字符串是**前缀**匹配,会连
 * `@deepseek-ai/dsh-client-ui-primitives/…` 的子路径一起换掉 —— 真身的 `./src/*`
 * 导出面与替身无关,不该被这条 alias 吞掉。
 */
export const primitiveStubAlias = [{
  find: /^@deepseek-ai\/dsh-client-ui-primitives$/,
  replacement: fileURLToPath(new URL('./tests/client/helpers/primitives-stub.tsx', import.meta.url)),
}];

/*
 * 核心测试会 import provider 的 src（例如统一的模拟盘 fixture），它们从包的导出面
 * 取 `dsh-invest/identity` 等子路径、从 `dsh-invest-shared` 取 SheetJS。vitest
 * 还没构建 `lib/`，所以和 provider 自己的 vitest 配置一样把这些路径指向源码。
 */
export const workspaceSourceAlias = [
  { find: /^dsh-invest\/client$/, replacement: fileURLToPath(new URL('./src/client/index.ts', import.meta.url)) },
  { find: /^dsh-invest\/identity$/, replacement: fileURLToPath(new URL('./src/identity.ts', import.meta.url)) },
  { find: /^dsh-invest\/testing$/, replacement: fileURLToPath(new URL('./src/testing.ts', import.meta.url)) },
  { find: /^dsh-invest\/client\/service$/, replacement: fileURLToPath(new URL('./src/client/service.ts', import.meta.url)) },
  { find: /^dsh-invest-shared$/, replacement: fileURLToPath(new URL('../dsh-invest-shared/src/index.ts', import.meta.url)) },
];

/*
 * 两个项目而不是一个:host 侧是纯 node,浏览器侧要 jsdom 与 React 的 act 环境。
 * 用 `projects` 而不是按文件加 `@vitest-environment` 文档块,是为了让「哪一侧的
 * 代码坏了」在报告里一眼可辨。
 *
 * 用例一律 import `src/**`,不 import `lib/**`:这样测试不需要先构建。
 * **产物**层的验证由 `scripts/verify.mjs`(替身宿主)与
 * `scripts/verify-plugin.mjs`(打包内容)负责 —— 三者分工见 AGENTS.md。
 */
export default defineConfig({
  test: {
    reporters: ['dot'],
    projects: [
      {
        test: {
          name: 'host',
          // tests/build 是构建配置的静态判据(读脚本与清单),与 host 同为 node 环境。
          include: ['tests/host/**/*.spec.ts', 'tests/shared/**/*.spec.ts', 'tests/build/**/*.spec.ts', 'tests/scripts/**/*.spec.ts'],
          environment: 'node',
          // 出站闸门是进程级的,用例之间必须清空(见 tests/host/setup.ts)。
          setupFiles: ['tests/host/setup.ts'],
        },
        resolve: { alias: workspaceSourceAlias },
      },
      {
        test: {
          name: 'client',
          include: ['tests/client/**/*.spec.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['tests/client/setup.ts'],
        },
        // 只有浏览器半会 value-import 宿主原语,所以 alias 也只进这个项目:
        // host 项目的模块图里没有它,给它一条 alias 只会让人以为那边也用。
        resolve: { alias: [...workspaceSourceAlias, ...primitiveStubAlias] },
      },
    ],
  },
});
