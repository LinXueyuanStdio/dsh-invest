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
const primitiveStubAlias = [{
  find: /^@deepseek-ai\/dsh-client-ui-primitives$/,
  replacement: fileURLToPath(new URL('./tests/client/helpers/primitives-stub.tsx', import.meta.url)),
}];

/*
 * 两个项目而不是一个:host 侧是纯 node,浏览器侧要 jsdom 与 React 的 act 环境。
 * 用 `projects` 而不是按文件加 `@vitest-environment` 文档块,是为了让「哪一侧的
 * 代码坏了」在报告里一眼可辨。
 *
 * 用例一律 import `src/**`,不 import `lib/**`:这样测试不需要先构建,而且覆盖率
 * 反映的是将要发布的源码。**产物**层的验证由 `scripts/verify.mjs`(替身宿主)与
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
          include: ['tests/host/**/*.spec.ts', 'tests/shared/**/*.spec.ts', 'tests/build/**/*.spec.ts'],
          environment: 'node',
        },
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
        resolve: { alias: primitiveStubAlias },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        // 纯类型声明:没有可插桩的运行时面。
        'src/client/types.ts',
        // 同上:wire 契约的类型面刻意与实现面分开存放(见文件头),
        // 所以它整份是类型,没有语句可插桩。
        'src/shared/market/series.ts',
        // 同上:子插件契约的类型面(实现在 service.ts,那份是测的)。
        'src/client/invest/types.ts',
      ],
      reporter: ['text'],
      // 报告的表格只列未达标的文件(全绿时是一张空表)。
      skipFull: true,
      reportsDirectory: './coverage',
      /*
       * 覆盖率是**棘轮**:只许往上调,不许往下调。语句/行要求满格,是因为这套代码
       * 规模还小、而且剩下的每一行都是真会被走到的分支;分支与函数留一点余量给
       * 两处**测不到**的防御性分支(产物里的构建时间戳 `typeof __BUILD_STAMP__`,
       * 只有 esbuild 注入 define 时才为真 —— 见 COMPATIBILITY.md 的「已接受的覆盖
       * 缺口」一节)。
       */
      thresholds: { statements: 100, lines: 100, branches: 95, functions: 95 },
    },
  },
});
