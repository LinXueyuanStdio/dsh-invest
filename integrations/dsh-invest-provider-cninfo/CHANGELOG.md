# Changelog

## 0.1.0

- 首个版本：注册 detail-only venue `cninfo`，提供**公告** section
  （`announcements`，`cninfo:detail`）。
- 两次请求：orgId 映射表（进程内缓存一次，失败不缓存）+ 公告检索（表单 POST）。
- 折成 `NewsItem`：`kind: 'announcement'`、PDF 直链、标题去高亮标签；
  `announcements: null` 是合法空集，结构变化才折 `upstream-error`。
- 覆盖沪深京个股（0/3/6/4/8/92 段）；ETF/基金、指数、加密不覆盖
  （它们不在 orgId 表里，收进来只会换来一次查不到的往返）。
