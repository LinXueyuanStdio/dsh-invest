# Third-party notices

本包没有运行期第三方依赖。

## 浏览器半打包的第三方代码

`lib/client.js` 里有 **`@luxalgo/vela` 0.8.4**(Apache-2.0)的
`providers/coinbase` 与 `providers/hyperliquid`,用于浏览器直连模式。

- 项目页:<https://velacharts.dev>
- 仓库:<https://github.com/luxalgo/vela>
- 许可:Apache License 2.0

## 可选运行时依赖

`ccxt`(MIT)是**可选、动态加载**的依赖,由用户自行安装;本包只在第一次取数时
`import('ccxt')`。见 <https://github.com/ccxt/ccxt>。

各交易所的公开端点同样是**借用的公开端点**:使用前请确认其服务条款与限速要求。

## 图标

`icon.svg` 中的四格字母取自 [CCXT 的 Logo 组件](https://github.com/ccxt/ccxt/blob/4c78eaf0e4c209b75e55f2b173ebc772331b4148/docs/playground/components/Logo.tsx)，调整了底色与留白。

```text
MIT License

Copyright © 2024 Igor Kroitor

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
