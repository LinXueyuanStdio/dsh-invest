# assets/brand

dsh-invest 的品牌标记 **003 · 大烧货**。方向：火烧旺了，铜钱往上冒。

打开 [`index.html`](./index.html) 看完整样张。调研与出处见 [`research.md`](./research.md)。

## 一句话

**越烧越旺。** 一把火，火里烧出铜钱；铜钱成串，斜着往右上冒。烧到哪儿，钱就到哪儿。

## 三个零件

| 零件 | 说明 | 文件 |
|---|---|---|
| 标记 | 一把火 + 五枚铜钱。铜钱带方孔（对应 token 的方块），从火焰底部出发，越往上越小，排成一条上涨的路。 | `marks/shaohuo-*.svg` |
| 字标 | 「大烧货」思源宋体 Heavy，只有「烧」的火字旁转成火红，火苗右上方冒两枚铜钱。 | `lockups/wordmark-*.svg` |
| 锁合 | 图标 + 大烧货 + dsh-invest + 「越烧越旺」。dsh-invest 永远排在字标下面一行。 | `lockups/lockup-*.svg` |

## 资产

```
marks/
  shaohuo-dark.svg     默认图标（512，圆角 112）——插件图标、favicon、侧栏
  shaohuo-paper.svg    白底版：自带白卡 + 发丝边
  shaohuo-16.svg       16px 简化版：三枚铜钱、去掉方孔
lockups/
  wordmark-paper.svg   大烧货字标（纸面）
  wordmark-dark.svg    大烧货字标（深底）
  lockup-paper.svg     锁合（纸面）
  lockup-dark.svg      锁合（深底）
index.html             品牌样张（自包含，直接浏览器打开）
research.md            调研、出处、判据、被否掉的方向
exports/               样张与锁合的 PNG 导出
```

字标是**转曲**的：字形轮廓取自思源宋体 SC Heavy（SIL OFL 1.1），导出成 path，不依赖字体文件。标记是纯几何，没有字体依赖。

## 颜色

| token | 值 | 用在哪 |
|---|---|---|
| 墨 | `#0B1220` | 字标、深色底 |
| 火红 | `#E8321C` | 火 |
| 足金 | `#F5C542` | 铜钱（深底）；纸面用 `#EFA51B` |
| 纸 | `#F3F5F9` | 底色 |

火红配足金，年画的路子：红是火，金是结果。整套标记只用这两支暖色，其余交给墨与纸。

## 用法

- 图标只出现一次；一个界面里不要重复放火苗，火苗只当招牌用。
- 字标最小宽度 240px；再小火字旁会糊，铜钱会变成点。
- 火红平涂：不加渐变、不加发光，火才有重量。
- 铜钱保持金色；换成别的颜色，火就烧空了。
- 不要旋转、不要镜像：铜钱一路向右上走，翻过来就成了跌。
- 深色底用深色锁合，反相会让红色发脏。

## 下一步

替换 `packages/dsh-invest/icon.svg`、README 头图、npm 页头像；再补 16px 光学校正的实测截图。
