# dsh-invest-calendar

投资日历按北京时间展示从今天起的七天。每个日期下方是符合当前筛选的事件数。选择日期查看单日，再次选择或点击「未来 7 天」回到整周。可按类别、公司、代码或事件搜索。点击股票行打开标的详情。

## 接入

需要 `dsh-invest`。安装 `dsh-invest-home` 时，首页会增加「日历」标签。独立页面不依赖首页。工作台中的其他插件可按需打开页面，省略筛选条件时传入空对象。

```ts
const pages = ctx.invest.pages;
if (pages?.registration('calendar')) {
  pages.open({ kind: 'calendar', params: { category: 'ipo' } });
}
```

`CalendarParams` 可从 `dsh-invest-calendar` 以类型导入。可选的 `category` 为 `ipo`、`lockup` 或 `macro`，`date` 为七天内的 `YYYY-MM-DD`，`search` 为初始搜索词。超出窗口的日期按整周展示。页面和标签共用浏览器入口导出的 `CalendarView`。

## 场景

| 场景 | 事件 | 可供数的插件 |
| --- | --- | --- |
| `calendar:ipo` | 申购、中签公布、上市分别按日列出 | 东财 |
| `calendar:lockup` | 限售解禁按批次列出，展示股数、占总股本比例和市值 | 东财、同花顺、新浪 |
| `calendar:macro` | 财经事件与数据发布，按需展示时间、前值、预期和公布值 | 东财、Forex Factory |

每类场景由核心独立选源。日期、时刻和数值取决于所选来源的披露范围。新股按申购日回看 30 天，以包含已申购、尚待中签或上市的事件。财经日历按来源提供的当周或未来窗口展示，部分来源只返回未公布事件。断线时保留上一次数据并标明状态，可单独重试。
