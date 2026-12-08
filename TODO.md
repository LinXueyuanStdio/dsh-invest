# TODO

## 开源历史重写（暂缓）

现在保留 4029 条提交与全部历史 blob。公开后这些内容仍然可见：

- `packages/dsh-invest/tests/host/feed/fixtures/localhost-key.pem`（测试私钥，当前文件已删除）；
- 已从 HEAD 移出的内部设计稿（`docs/superpowers`、`docs/mvp*`、`docs/watchlist/demos` 等）；
- 历史里出现过的 `lib/**/*.map` 与构建产物。

要做时：

1. 先审计历史图片与旧文档，确认没有需要保留的提交或截图。
2. 用 `git filter-repo` 删除上述路径，或重开一条初始提交。
3. 重写后所有 clone、tag、fork 与已发布的 release 都要重新对齐；通知协作者重新 clone。
4. 重写完成后再打开 secret scanning 的历史扫描。
