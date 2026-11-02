# Third-party notices

本包没有运行期第三方依赖。

## 浏览器半打包的第三方代码

`lib/client.js` 里有 **`@luxalgo/vela` 0.8.4**(Apache-2.0)的
`providers/binance`,用于浏览器直连模式(`BINANCE:BTCUSDT`)。它随本包产物一起
分发,不是 external —— Vela 不是宿主的种子模块。

- 项目页:<https://velacharts.dev>
- 仓库:<https://github.com/luxalgo/vela>
- 许可:Apache License 2.0

交易所的公开端点同样是**借用的公开端点**:使用前请自行确认其服务条款与限速要求。
