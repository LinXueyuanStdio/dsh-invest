# Changelog

## 0.1.0

- 新建包：把理杏仁的指数跟踪基金从 `dsh-invest-provider-eastmoney` 里搬出来，
  注册成 `lixinger:tracking-fund`（参数 `index`，过滤出场内 ETF）。
- 新增 Token 配置卡片（`lixinger`）：写进官方凭据域 `LIXINGER_TOKEN`，启动环境兜底；
  不再依赖「恰好进程环境里有这个变量」。
- 指数详情页的「相关 ETF」tab 改订 `lixinger:tracking-fund`。
