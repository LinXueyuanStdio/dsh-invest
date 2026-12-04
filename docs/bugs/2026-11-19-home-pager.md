# 首页滑动 / ViewPager 问题（2026-11-19）

> **Status: 已修复（2026-12-05 核对）**。一次手势只翻一页：`522448fbf`；
> 短页下方空白区可交互：`0332e1445`（pager 填满面板）。回归见
> `e2e/packages/home/01-home.spec.ts` 与 `packages/dsh-invest-home/tests/client/pager.spec.tsx`。

原始文本（逐字）：

1. 滑动的时候会切换 2 个两个页面，而不是切换到下一个页面，请修复
2. viewpager 应该高度上占满，但是现在如果某页列表比较短（比如只有 1item），导致只有这 1item 的区域内能响应交互，下边的空白区域无法响应

存到markdown 文件里，忠实的还原原始文本，包括<multi-environments>标签等

---

备注：收到的消息中不含 `<multi-environments>` 标签或块；本文件按实际收到的文本保存，未收到的内容不补写。
