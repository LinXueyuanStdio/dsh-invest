#!/usr/bin/env sh
# 在仓库根目录完成 build:all 后执行。Docs 工作流与 pre-push 共用，不发布。
set -eu

pnpm --filter dsh-invest-docs check:reference
pnpm --filter dsh-invest exec vitest run tests/host/actions/naming.spec.ts
pnpm --filter dsh-invest exec vitest run --config vitest.returns.config.mjs
pnpm --filter dsh-invest-docs check:screenshots
pnpm --filter dsh-invest-docs validate
DOCS_SITE=https://docs.dsh-invest.com DOCS_BASE=/ pnpm --filter dsh-invest-docs build
node apps/docs/scripts/check-built.mjs

for file in index.html llms.txt; do
  test -f "apps/docs/dist/$file" || { echo "文档构建缺少 $file" >&2; exit 1; }
done
for dir in data-sources provider-manifest venues; do
  test -d "apps/docs/dist/$dir" || { echo "文档构建缺少 $dir/" >&2; exit 1; }
done
