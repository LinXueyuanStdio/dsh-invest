# Changelog

## 0.4.0

- 首页账号:`dsh-invest-home` 左上的头像与账号面板改由本包提供登录协议
  (Token Plan 用户名/密码、两步验证、OAuth 与「在网页注册」);注册仍只在站点完成。
- 登录表单抽出为 `LoginForm`,详情页弹窗与首页账号面板共用。

## 0.1.0

- 新增 Token Plan：ai.dsh-invest.com 的密码登录/注册、两步验证与 OAuth loopback 流程。
- 登录后把 `/api/user/models` 注入宿主模型选择器（provider `dsh-invest-ai`）。
- 新增余额、本期用量、最近一次失败与套餐的详情页，入口在「我的」。
- 新增 `me.token_plan.*` 宿主动作与 `/dsh-invest-ai/*` 本机路由 + SSE。
- 凭据落宿主凭据域；模型请求由 adapter 直达站点，不做本机中转。
