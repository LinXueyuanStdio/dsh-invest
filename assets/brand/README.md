# assets/brand

dsh-invest 的品牌标记 **002 · 大烧货**。方向已定：名字照用，火字旁真的在烧，烧的是 token。

打开 [`index.html`](./index.html) 看完整样张。调研与出处见 [`research.md`](./research.md)。

## 一句话

**烧的是 token，不是本金。** 蓝的那块不动，红的那截在烧，飘走的两块是烧掉的 token。

## 三个零件

| 零件 | 说明 | 文件 |
|---|---|---|
| 标记 | 一枚 token 在烧：蓝块是本金，红顶是正在烧的那一段，两块方块是烧掉的 token。 | `marks/token-fire-*.svg` |
| 字标 | 「大烧货」思源宋体 Heavy，只有「烧」的火字旁转成烧红，火苗右上方漂两块 token。 | `lockups/wordmark-*.svg` |
| 锁合 | 图标 + 大烧货 + dsh-invest + 标语。dsh-invest 永远排在字标下面一行。 | `lockups/lockup-*.svg` |

## 资产

```
marks/
  token-fire-dark.svg    默认图标（512，圆角 112）——插件图标、favicon、侧栏
  token-fire-paper.svg   白底版：自带白卡 + 发丝边，贴在任意底色上都不散
  token-fire-16.svg      16px 简化版：去掉方块、加粗火苗
lockups/
  wordmark-paper.svg     大烧货字标（纸面）
  wordmark-dark.svg      大烧货字标（深底）
  lockup-paper.svg       锁合（纸面）
  lockup-dark.svg        锁合（深底）
index.html               品牌样张（自包含，直接浏览器打开）
research.md              调研、出处、判据、被否掉的方向
exports/                 样张与锁合的 PNG 导出
```

字标是**转曲**的：字形轮廓取自思源宋体 SC Heavy（SIL OFL 1.1），导出成 path，不依赖任何字体文件，在任何机器上都长得一样。标记本身是纯几何，没有字体依赖。

## 颜色

| token | 值 | 用在哪 |
|---|---|---|
| 墨 | `#0B1220` | 字标、纸面标记的笔画 |
| DeepSeek 蓝 | `#4D6BFE` | 品牌主色，token 的主体（本金） |
| 烧红 | `#F0442A` | 火、正在烧的那一段 |
| 火星 | `#FFB020` | 飘走的 token、火星 |
| 纸 | `#F3F5F9` | 底色 |

只有火：红是烧，琥珀是火星。红在 A 股是涨，在这里是烧——两者都指向「旺」，这是「大烧货」的语气。品牌色不承载涨跌，方向交给用户的设置。

## 用法

- 图标只出现一次；它不是装饰，不要在一个界面里重复放火苗。
- 字标最小宽度 240px；再小火字旁会糊。
- 不要旋转、不要镜像：火苗向左收口，翻过来就是一片叶子。
- 不要给火苗加渐变：烧红是平的，火才有重量。
- 不要改蓝块的颜色：蓝块是本金，它一变，话就变了。
- 深色底用深色锁合，不要用反相。

## 下一步

替换 `packages/dsh-invest/icon.svg`、README 头图、npm 页头像；再补 16px 光学校正的实测截图。
