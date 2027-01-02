# 会话面板空态分区

| 故事 | 轨迹 | 关键断言 | 截图 |
| --- | --- | --- | --- |
| **US-115 会话面板的空态分区** | 空工作区 → 只发一轮对话，打开会话面板；自选有内容 + 空执行会话 | 工作区自选为空时整个自选区消失；工作区执行会话都为空且没有实盘持仓时整个交易区消失；截图文件 `us115-session-panel-empty.png`、`us115-session-panel-empty-session.png` | 见断言 |

[01-panel-sections.spec.ts](01-panel-sections.spec.ts) 需要脚本化模型触发会话。已构建后在仓库根目录运行，未设置开关会跳过。

```bash
DSH_E2E_SCRIPTED_MODEL=1 DSH_E2E_PATH=e2e/packages/session-panel pnpm run e2e:run
```
