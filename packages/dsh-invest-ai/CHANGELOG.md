# Changelog

## 0.1.0

- 新增 Token Plan：ai.dsh-invest.com 的密码登录/注册、两步验证与 OAuth loopback 流程。
- 登录后把 `/api/user/models` 注入宿主模型选择器（provider `dsh-invest-ai`）。
- 新增余额、本期用量、最近一次失败与套餐的详情页，入口在「我的」。
- 新增 `me.token_plan.*` 宿主动作与 `/dsh-invest-ai/*` 本机路由 + SSE。
- 凭据落宿主凭据域；模型请求由 adapter 直达站点，不做本机中转。
