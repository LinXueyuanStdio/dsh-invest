# Triage Labels

技能用五个规范角色说话，下表把角色映射到本仓库实际用的标签字符串。

| 技能里的角色 | 本仓库的标签 | 含义 |
| --- | --- | --- |
| `needs-triage` | `needs-triage` | 需要维护者评估 |
| `needs-info` | `needs-info` | 等报告人补信息 |
| `ready-for-agent` | `ready-for-agent` | 已写全，agent 可独立接手 |
| `ready-for-human` | `ready-for-human` | 需要人来做 |
| `wontfix` | `wontfix` | 不处理 |

本地 Markdown 追踪器里没有标签机制，这五个字符串写在 ticket 顶部的 `Status:` 行，
或追加在本地 `docs/superpowers/specs/` 的设计文档头部（该目录不随公开仓库发布）。
