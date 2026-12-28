# dsh-invest 文档站

`apps/docs` 是公开中文文档站的源码。Blume 读取 `content/` 下的 MDX 和 `blume.config.ts`，生成静态站点。线上地址为 [docs.dsh-invest.com](https://docs.dsh-invest.com)。

## 本地预览

在仓库根目录使用 Node.js 24 和根 `package.json` 指定的 pnpm 版本。依赖由工作区的 `pnpm-lock.yaml` 管理。

```bash
pnpm install --frozen-lockfile
pnpm --filter dsh-invest-docs dev
```

只编辑正文时可以直接预览。生成参考页需要导入各提供商的声明及其运行时依赖。干净检出第一次生成前，按 Docs 工作流执行 `pnpm run build:all`。

## 选择要修改的文件

| 改动 | 入口 |
| --- | --- |
| 页面标题、摘要、正文 | `content/<slug>.mdx`，首页用 `index.mdx` |
| 分组名称、页面顺序、站点地址 | `blume.config.ts` |
| 参考表内容或格式 | `scripts/gen-reference.mjs` 及对应的源码 |
| 操作截图 | `e2e/docs/NN-*.spec.ts` 和 `content/_screenshots/` |
| 文档验证与部署 | `scripts/check-site.sh`、`.github/workflows/docs.yml` |

侧栏前半段面向工作台使用者，后半段面向插件作者和维护者。新增页面直接放在 `content/`，在侧栏登记一次。移动分组无需修改 URL。写作与接入约定见 [AGENTS.md](./AGENTS.md)。

## 更新生成页

| 页面 | 数据来源 |
| --- | --- |
| `venues.mdx` | `integrations/` 下的 manifest 工厂，展示静态可识别的来源和数据能力 |
| `provider-manifest-fields.mdx` | `VenueManifest` 的字段、类型和可选性 |
| `actions.mdx` | 核心和提供商源码里能静态解析的动作声明 |
| `http-routes.mdx` | 核心的 `src/generated/http-route-index.ts`，由 `scripts/http-routes.mjs` 生成 |
| `config.mdx` | `Config` 的字段、在线修改标识、取值和默认值 |

```bash
pnpm --filter dsh-invest-docs gen:reference
pnpm --filter dsh-invest-docs check:reference
```

第一条写入页面，第二条在内存中生成后与磁盘逐项比较，不修改文件。输出不含时间戳或提交号。提交钩子还会按暂存的源码生成参考页，避免夹带工作区里其他未提交功能。

## 更新截图

在正文中使用相对于当前页面的路径。编号对应 `e2e/docs/` 下的截图用例。

```mdx
<Frame caption="在图表顶部切换标的和周期。">
  ![图表工具栏](./_screenshots/03-charts.png)
</Frame>
```

图表、自选和策略还提供 `--medium.png`、`--narrow.png`。重拍需要已构建的插件、PATH 中的 `dsh`、Chrome 和可访问的上游数据。以下 Bash 命令只运行文档截图套件。

```bash
DSH_E2E_PATH=e2e/docs pnpm run e2e:run
```

检查截图中的账户、密钥和本机路径后再提交。`check:screenshots` 会对照截图用例、图片文件和页面引用，检查孤立图片、重复引用和缺失的基图。

## 验证与部署

```bash
pnpm --filter dsh-invest-docs check:reference
pnpm --filter dsh-invest-docs check:screenshots
pnpm --filter dsh-invest-docs validate
pnpm --filter dsh-invest-docs build
```

`validate` 检查站内链接，`build` 编译 MDX 并将产物写到 `apps/docs/dist/`。构建后可用 `pnpm --filter dsh-invest-docs run audit` 检查页面元数据。需要复现部署检查时，从仓库根目录执行 `sh apps/docs/scripts/check-site.sh`。

单独构建默认使用项目路径 `/dsh-invest`。部署脚本设置 `DOCS_SITE=https://docs.dsh-invest.com` 和 `DOCS_BASE=/`。Docs 工作流在 `main` 上构建，写入 `CNAME`，保留已有的 `e2e/` 报告，再发布到 `docs` 分支。GitHub Pages 的发布来源为该分支的根目录。
