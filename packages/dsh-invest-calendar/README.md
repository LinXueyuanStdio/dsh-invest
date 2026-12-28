<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest-calendar/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-calendar</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-calendar"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-calendar?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest-calendar/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

投资日历默认显示北京时间今天起的七天。用两侧箭头前后翻周，点日期范围展开月历。月历中可以切换月份，用方向键移动焦点，选择日期后回到对应周并显示单日日程。「整周」取消单日筛选，「今天」回到默认周。翻页会保留分类和搜索词。点击 A 股行打开标的详情。

从「解禁日历」卡片进入默认显示未来 90 天。选择「解禁」分类也可以在整周和未来 90 天之间切换。与发现卡一致，范围包含今天和第 90 天。解禁来源每次最多返回 1,000 条，窗口内未返回全部记录时视图会提示。

## 接入

需要 `dsh-invest`。安装 `dsh-invest-home` 时，首页会增加「日历」标签。发现页的「财经日历」「新股申购」「沪深新股待上市」「解禁日历」会压栈打开对应分类，返回后仍在发现页。独立页面不依赖首页。工作台中的其他插件可按需打开页面，省略筛选条件时传入空对象。

```ts
const pages = ctx.invest.pages;
if (pages?.registration('calendar')) {
  pages.open({ kind: 'calendar', params: { category: 'lockup', range: '90d' } });
}
```

`CalendarParams` 可从 `dsh-invest-calendar` 以类型导入。可选的 `category` 为 `ipo`、`lockup`、`macro` 或 `fund`，`date` 为北京日期 `YYYY-MM-DD`，`search` 为初始搜索词。解禁可指定 `range: '90d'`，指定有效的 `date` 时优先显示单日。页面和标签共用浏览器入口导出的 `CalendarView`。

## 场景

| 场景 | 事件 | 可供数的插件 |
| --- | --- | --- |
| `calendar:ipo` | 沪深京新股申购、上市，东财另提供中签公布日 | 东财、同花顺 |
| `calendar:hk-ipo` | 港股公开招股截止、上市，归入新股分类 | 同花顺 |
| `calendar:fund` | 基金募集开始、截止，同日同阶段超过三条时展开查看份额代码 | 同花顺 |
| `calendar:lockup` | 限售解禁按批次列出，展示股数、占总股本比例和市值 | 东财、同花顺、新浪 |
| `calendar:macro` | 财经事件与数据发布，按需展示时间、前值、预期和公布值 | 东财、Forex Factory |

同花顺的新股和基金募集需要配置官方 API Key。港股发行编号和基金份额代码可搜索。港股日期按公开招股截止日展示，各券商截止时间可能不同。基金募集列表仅提供份额代码和起止日期。

每类场景由核心独立选源。日期、时刻和数值取决于所选来源的披露范围。新股从所选周起点回看 30 天，以包含已申购、尚待中签或上市的事件。东财财经日历可按周查询已公布和待公布事件，Forex Factory 只提供当前周。东财和新浪解禁支持指定起止日期。同花顺解禁、港股新股和基金募集受上游当前列表限制。断线时保留上一次数据并标明状态，可单独重试。
