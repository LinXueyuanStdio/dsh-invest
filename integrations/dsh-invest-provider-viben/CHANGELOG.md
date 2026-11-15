# Changelog

## [Unreleased]

### Added

- 新插件 `dsh-invest-provider-viben`：把 Viben 社区接进 `dsh-invest-home` 首页。
  - host 半：`/dsh-invest-viben/*` 只读代理 + 登录（仅本机、会话只在内存、响应不含 cookie）。
  - 浏览器半：登录协议注入 `ctx.investHome`，四个 tab（关注 / 发现 / 推荐 / 热榜）
    注入 `dsh-invest-home.tabs` 席位。
  - `baseUrl` 配置（volatile，默认 `https://viben.linxueyuan.online`；本地开发改成 `http://localhost:3000`）。
  - 数据态：加载 / 空 / 未登录（关注流）/ 失败可重试；热榜缺快照时退回热门搜索并标明来源。
