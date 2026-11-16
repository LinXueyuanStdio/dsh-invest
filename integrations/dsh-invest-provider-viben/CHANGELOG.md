# Changelog

## [0.1.0] - 2026-11-16

### Added

- 新插件 `dsh-invest-provider-viben`：把 Viben 社区接进 `dsh-invest-home` 首页。
  - host 半：`/dsh-invest-viben/*` 只读代理 + 登录/注册（仅本机、会话只在内存、响应不含 cookie）。
  - 浏览器半：登录协议注入 `ctx.investHome`，四个 tab（关注 / 发现 / 推荐 / 热榜）
    注入 `dsh-invest-home.tabs` 席位。
  - `baseUrl` 配置（volatile，默认 `https://viben.linxueyuan.online`；本地开发改成 `http://localhost:3000`）。
  - 数据态：加载 / 空 / 未登录（关注流）/ 失败可重试；热榜缺快照时退回热门搜索并标明来源。

### Changed

- **登录注册重做**：认证面板改成「登录 / 注册」两档，注册字段（邮箱 / 用户名 / 显示名 / 密码）、
  字段级校验、密码强度、显示/隐藏密码；错误码新增 `account-taken` / `invalid-register-input` /
  `rate-limited` / `register-failed`。协议入口 `LoginPanel` 改名为 `AuthPanel`（同时负责两种模式）。
