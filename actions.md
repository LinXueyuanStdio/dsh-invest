---
title: 动作索引与 API 参考
description: 按功能查询 invest_action 的每个动作、调用示例、参数和成功返回 schema，了解执行位置、状态变化与相关动作。
---

{/* 由 scripts/gen-reference.mjs 生成，不要手改 */}

本页收录仓库内置的 196 个动作和 3 个元操作。展开条目即可复制完整调用，查看参数与成功返回的 JSON Schema。首次使用请看 [invest_action 调用指南](/invest-action)。

> **写入前核对工作区、账户和执行模式**
>
> 示例中的标识符和凭据均为占位值。不要把真实密钥贴进对话。标有 `mutable` 的操作可能修改数据、发起交易或扣费，请先取得用户确认。超时后先核对状态，不要重复提交。

## 查询当前环境

在对话中用 `list_actions` 查当前可用的动作，用 `view_action` 查单条定义。启用 `dsh-invest-executor-context` 后，也可以在执行会话的 **上下文 → 动作目录** 中查看参数和复制示例。

用 `GET /dsh-invest/action-catalog` 一次读取已注册的宿主动作。加上 `?sessionId=<DSH 对话 ID>` 后还会包含该对话已就绪的客户端动作。响应的 `actions` 数组不含工具元操作。

| 字段 | 内容 |
| --- | --- |
| `name`、`title`、`args` | 动作名、说明和参数 schema |
| `examples`、`example` | 示例参数列表，以及用第一组参数组成的完整调用 |
| `returns` | 成功结果的结构。按请求分区、数据源或执行模式返回的可选字段可能缺席 |
| `errors`、`links` | 可能的错误码和相关动作 |

第三方插件可能省略示例和返回结构。只查看定义不会执行动作。

- `host` 在宿主执行，`client` 在客户端执行，`tool` 由工具本身处理。
- `headless` 无需展示结果，`display` 提示可查看结果的页面，`render` 需要对应页面就绪。
- `pure` 表示动作声明可重试，`mutable` 表示操作可能改变状态。多个示例任选一个即可。

## 工具元操作（3）

**list_actions · 列出可用动作**

`tool`

列出可用动作。只有显式指定 autoOpenPath 时才会尝试打开面板。

**调用示例**

```json
{
  "name": "list_actions",
  "args": {}
}
```

```json
{
  "name": "list_actions",
  "args": {
    "query": "^data[.]read_"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "autoOpenPath": {
      "type": "string",
      "description": "仅 list_actions:显式要求时才打开右侧栏,并停在 chart = 图表 / watchlist = 自选 / strategy = 策略(插件页用自己的 id);缺省 = 只读清单,不打开面板"
    },
    "query": {
      "type": "string",
      "description": "数据搜索用 query。list_actions 的 query 是匹配动作名和标题的正则，超预算时只给摘要，省略时返回分组索引"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "client",
    "scriptEngines"
  ],
  "properties": {
    "client": {
      "type": "object"
    },
    "scriptEngines": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "actionCount": {
      "type": "integer"
    },
    "hint": {
      "type": "string"
    },
    "reminder": {
      "type": "string"
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "prefix": {
            "type": "string"
          },
          "count": {
            "type": "integer"
          },
          "actions": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        }
      }
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string"
          },
          "title": {
            "type": "string"
          },
          "side": {
            "type": "string"
          },
          "class": {
            "type": "string"
          },
          "idempotency": {
            "type": "string"
          },
          "timeoutMs": {
            "type": "integer"
          },
          "autoOpen": {
            "type": "string"
          },
          "displayAt": {
            "type": "string"
          },
          "args": {
            "type": "object"
          },
          "returns": {
            "type": "object"
          },
          "examples": {
            "type": "array",
            "items": {
              "type": "object"
            }
          },
          "links": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "errors": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        }
      }
    }
  }
}
```

**read_result · 续读当前会话和工作区的结果快照**

`tool`

续读当前会话和工作区的结果快照。实际调用请照抄上一页的 next。

**调用示例**

```json
{
  "name": "read_result",
  "args": {
    "resultId": "<快照 ID>",
    "page": 2
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "resultId": {
      "type": "string",
      "description": "read_result 使用，照抄上页 next.args.resultId"
    },
    "page": {
      "type": "integer",
      "minimum": 1,
      "description": "read_result 使用，从 1 开始的页码"
    }
  },
  "required": [
    "resultId",
    "page"
  ],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "format",
    "page",
    "totalPages",
    "parts",
    "next"
  ],
  "properties": {
    "format": {
      "const": "json-parts"
    },
    "page": {
      "type": "integer"
    },
    "totalPages": {
      "type": "integer"
    },
    "parts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "path": {
            "type": "array",
            "items": {
              "type": [
                "string",
                "integer"
              ]
            }
          },
          "offset": {
            "type": "integer",
            "description": "数组元素或字符串 UTF-16 片段的起始位置"
          },
          "value": {
            "description": "原始 JSON 子树或当前位置的片段"
          }
        }
      }
    },
    "next": {
      "type": [
        "object",
        "null"
      ],
      "properties": {
        "name": {
          "const": "read_result"
        },
        "args": {
          "type": "object",
          "properties": {
            "resultId": {
              "type": "string",
              "description": "read_result 使用，照抄上页 next.args.resultId"
            },
            "page": {
              "type": "integer",
              "minimum": 1,
              "description": "read_result 使用，从 1 开始的页码"
            }
          },
          "required": [
            "resultId",
            "page"
          ],
          "additionalProperties": false
        }
      }
    }
  }
}
```

**view_action · 查看一个已注册动作的定义和示例**

`tool`

**调用示例**

```json
{
  "name": "view_action",
  "args": {
    "actionName": "data.read_quotes"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "actionName"
  ],
  "properties": {
    "actionName": {
      "type": "string",
      "description": "view_action 要查看的动作名，其他动作按其参数定义填写"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "name",
    "title",
    "side",
    "args"
  ],
  "properties": {
    "name": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "side": {
      "type": "string"
    },
    "class": {
      "type": "string"
    },
    "idempotency": {
      "type": "string"
    },
    "timeoutMs": {
      "type": "integer"
    },
    "autoOpen": {
      "type": "string"
    },
    "displayAt": {
      "type": "string"
    },
    "args": {
      "type": "object"
    },
    "returns": {
      "type": "object"
    },
    "examples": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "links": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "errors": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "example": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "args": {
          "type": "object"
        }
      }
    }
  }
}
```

## 账户管理（4）

**account.create · 创建交易账户**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "account.create",
  "args": {
    "label": "测试网账户",
    "mode": "testnet",
    "executorId": "testnet:binance:spot",
    "credentials": {
      "apiKey": "…",
      "apiSecret": "…"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "label",
    "mode",
    "executorId"
  ],
  "properties": {
    "accountId": {
      "type": "string"
    },
    "label": {
      "type": "string"
    },
    "executorId": {
      "type": "string"
    },
    "mode": {
      "type": "string",
      "enum": [
        "paper",
        "testnet",
        "live"
      ]
    },
    "baseRevision": {
      "type": "number"
    },
    "balance": {
      "type": "number"
    },
    "defaultRiskRuleId": {
      "type": "string"
    },
    "leverage": {
      "type": "number"
    },
    "marginMode": {
      "type": "string",
      "enum": [
        "cross",
        "isolated"
      ]
    },
    "positionMode": {
      "type": "string",
      "enum": [
        "one-way",
        "hedge"
      ]
    },
    "credentials": {
      "type": "object",
      "additionalProperties": {
        "type": "string"
      },
      "description": "凭据键见 executor.list 的凭据字段定义"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "accountId": {
      "type": "string"
    },
    "label": {
      "type": "string"
    },
    "mode": {
      "type": "string"
    },
    "executorId": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "defaultRiskRuleId": {
      "type": "string"
    },
    "credentialRef": {
      "type": "object"
    },
    "createdAt": {
      "type": "number"
    },
    "updatedAt": {
      "type": "number"
    },
    "state": {
      "type": "string"
    },
    "leverage": {
      "type": "number"
    },
    "marginMode": {
      "type": "string"
    },
    "positionMode": {
      "type": "string"
    },
    "balance": {
      "type": "number"
    }
  },
  "required": [
    "accountId",
    "label",
    "mode",
    "executorId",
    "revision"
  ],
  "additionalProperties": false,
  "description": "新建账户；随后用 account.test 验证连通"
}
```

可能的错误码包括 `bad-args`、`strategy-in-use`。

相关动作 [`account.test`](#action-account-test)、[`executor.create`](#action-executor-create)

**account.remove · 移除一个交易账户**

`host` · `display` · `mutable`

移除一个交易账户（连它的密钥）

**调用示例**

```json
{
  "name": "account.remove",
  "args": {
    "accountId": "acct_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "accountId"
  ],
  "properties": {
    "accountId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)

**account.test · 测一个账户的连接**

`host` · `display` · `pure`

**调用示例**

```json
{
  "name": "account.test",
  "args": {
    "accountId": "acct_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "accountId"
  ],
  "properties": {
    "accountId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "state": {
      "type": "string"
    },
    "code": {
      "type": "string"
    },
    "message": {
      "type": "string"
    }
  },
  "required": [
    "ok",
    "state"
  ],
  "additionalProperties": false,
  "description": "连通性结果与失败原因"
}
```

可能的错误码包括 `bad-args`、`data-unavailable`。

相关动作 [`executor.read_account`](#action-executor-read_account)、[`settings.configure_provider`](#action-settings-configure_provider)

**account.update · 改一个交易账户**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "account.update",
  "args": {
    "accountId": "acct_demo",
    "label": "研究账户"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "accountId"
  ],
  "properties": {
    "accountId": {
      "type": "string"
    },
    "label": {
      "type": "string"
    },
    "mode": {
      "type": "string",
      "enum": [
        "paper",
        "testnet",
        "live"
      ]
    },
    "executorId": {
      "type": "string"
    },
    "defaultRiskRuleId": {
      "type": "string"
    },
    "balance": {
      "type": "number"
    },
    "leverage": {
      "type": "number"
    },
    "marginMode": {
      "type": "string",
      "enum": [
        "cross",
        "isolated"
      ]
    },
    "positionMode": {
      "type": "string",
      "enum": [
        "one-way",
        "hedge"
      ]
    },
    "credentials": {
      "type": "object",
      "additionalProperties": {
        "type": "string"
      },
      "description": "凭据键见 executor.list 的凭据字段定义"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "accountId": {
      "type": "string"
    },
    "label": {
      "type": "string"
    },
    "mode": {
      "type": "string"
    },
    "executorId": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "defaultRiskRuleId": {
      "type": "string"
    },
    "credentialRef": {
      "type": "object"
    },
    "createdAt": {
      "type": "number"
    },
    "updatedAt": {
      "type": "number"
    },
    "state": {
      "type": "string"
    },
    "leverage": {
      "type": "number"
    },
    "marginMode": {
      "type": "string"
    },
    "positionMode": {
      "type": "string"
    },
    "balance": {
      "type": "number"
    }
  },
  "required": [
    "accountId",
    "label",
    "mode",
    "executorId",
    "revision"
  ],
  "additionalProperties": false,
  "description": "更新后的账户"
}
```

相关动作 [`executor.read_account`](#action-executor-read_account)

## 图表、指标与回测（28）

**backtest.engines · 列出已注册的回测引擎**

`host` · `headless` · `pure`

列出已注册的回测引擎（含它们覆盖的数据源）

**调用示例**

```json
{
  "name": "backtest.engines",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "engineId": {
        "type": "string"
      },
      "sourceIds": {
        "type": "array",
        "items": {
          "type": "string"
        }
      },
      "label": {
        "type": "string"
      },
      "assetClasses": {
        "type": "array",
        "items": {
          "type": "string"
        }
      },
      "capabilities": {
        "type": "object"
      }
    },
    "required": [
      "engineId",
      "sourceIds"
    ],
    "additionalProperties": false
  }
}
```

相关动作 [`backtest.estimate`](#action-backtest-estimate)

**backtest.estimate · 估算一组数据源的回测成本**

`host` · `headless` · `pure`

估算一组数据源的回测成本（费用/滑点）

**调用示例**

```json
{
  "name": "backtest.estimate",
  "args": {
    "sourceIds": [
      "tencent"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "sourceIds"
  ],
  "properties": {
    "sourceIds": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "engine": {
      "type": "object"
    },
    "estimate": {
      "type": "object"
    }
  },
  "required": [
    "engine",
    "estimate"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `data-unavailable`。

相关动作 [`backtest.run`](#action-backtest-run)

**backtest.run · 在工作区文件上跑一次回测**

`host` · `headless` · `mutable`

在工作区文件上跑一次回测（指标脚本按信号线模拟，带 strategy() 的脚本按其券商账本结算），写出 result.json 并把报告追加进指定图的 chart.json（缺省是当前图）

**调用示例**

```json
{
  "name": "backtest.run",
  "args": {
    "runName": "smoke"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "runName"
  ],
  "properties": {
    "runName": {
      "type": "string"
    },
    "chartSlug": {
      "type": "string"
    },
    "from": {
      "type": "number"
    },
    "to": {
      "type": "number"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "runName": {
      "type": "string"
    },
    "chartSlug": {
      "type": "string"
    },
    "metrics": {
      "type": "object"
    },
    "reportAppended": {
      "type": "boolean"
    },
    "warnings": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "resultPath": {
      "type": "string"
    },
    "mode": {
      "type": "string"
    },
    "scriptHash": {
      "type": "string"
    },
    "studyId": {
      "type": "string"
    },
    "contract": {
      "type": "object"
    },
    "warning": {
      "type": "string"
    }
  },
  "required": [
    "runName",
    "resultPath",
    "mode",
    "metrics",
    "reportAppended"
  ],
  "additionalProperties": false,
  "description": "回测结果与统计"
}
```

可能的错误码包括 `bad-args`、`data-unavailable`。

相关动作 [`strategy.nav`](#action-strategy-nav)

**chart.add_drawing · 加一条画线并保存**

`host` · `display` · `mutable`

结果展示页 `chart`

加一条画线并保存(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.add_drawing",
  "args": {
    "drawingType": "hline",
    "points": [
      {
        "time": 1735689600000,
        "price": 100
      }
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "drawingType",
    "points"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "drawingType": {
      "type": "string",
      "description": "Vela 图形类型:trendline / hline / hray / text / parallelchannel / box 等"
    },
    "points": {
      "type": "array",
      "minItems": 1,
      "maxItems": 6,
      "items": {
        "type": "object",
        "required": [
          "time",
          "price"
        ],
        "properties": {
          "time": {
            "type": "integer",
            "description": "bar 时间(epoch 毫秒,取 chart.read_bars 的 time)"
          },
          "price": {
            "type": "number"
          }
        }
      }
    },
    "label": {
      "type": "string",
      "description": "标注文字(text 图形的内容)"
    },
    "color": {
      "type": "string",
      "description": "线色,如 #2962ff"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "drawing": {
      "type": "object",
      "properties": {
        "drawingId": {
          "type": "string"
        },
        "drawingType": {
          "type": "string"
        },
        "points": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "label": {
          "type": "string"
        },
        "style": {
          "type": "object"
        }
      },
      "required": [
        "drawingId",
        "drawingType",
        "points"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "chartSlug",
    "revision",
    "drawing"
  ],
  "additionalProperties": false
}
```

**chart.add_indicator · 把一条指标加到当前图表**

`client` · `display` · `mutable` · `15000 ms`

目标页面 `chart`

把一条指标加到当前图表（原生 type 或指标库 UUID）

**调用示例**

```json
{
  "name": "chart.add_indicator",
  "args": {
    "indicatorId": "native:rsi"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "indicatorId"
  ],
  "properties": {
    "indicatorId": {
      "type": "string"
    },
    "inputs": {
      "type": "object",
      "additionalProperties": true,
      "description": "以指标输入参数名为键"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "added",
    "handleId",
    "count"
  ],
  "properties": {
    "added": {
      "type": "boolean"
    },
    "handleId": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "count": {
      "type": "integer"
    }
  }
}
```

可能的错误码包括 `bad-args`、`client-unavailable`、`already-present`、`data-unavailable`、`ui-not-ready`。

**chart.apply_script · 把脚本指标加到图上并保存**

`host` · `display` · `mutable` · `30000 ms`

结果展示页 `chart`

把脚本指标加到图上并保存(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.apply_script",
  "args": {
    "scriptSource": "//@version=6\nindicator(\"Close\")\nplot(close)"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "scriptSource"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "scriptSource": {
      "type": "string"
    },
    "inputs": {
      "type": "object",
      "additionalProperties": true,
      "description": "按脚本声明的输入名填写覆盖值"
    },
    "props": {
      "type": "object",
      "additionalProperties": true,
      "description": "按脚本声明的策略属性名填写覆盖值"
    },
    "title": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "studyId": {
      "type": "string"
    },
    "projection": {
      "type": "object"
    }
  },
  "required": [
    "chartSlug",
    "studyId",
    "revision"
  ],
  "additionalProperties": false
}
```

**chart.backtest.list · 列出图上的回测报告、本会话后台任务与存储索引里的全部运行**

`host` · `headless` · `pure` · `30000 ms`

**调用示例**

```json
{
  "name": "chart.backtest.list",
  "args": {
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "studyId": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 50
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "reports": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "jobs": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "runs": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "chartSlug",
    "reports",
    "jobs",
    "runs"
  ],
  "additionalProperties": false,
  "description": "图上的回测报告、本会话后台任务与 backtest.sqlite 运行索引;按时间倒序"
}
```

相关动作 [`chart.backtest.result`](#action-chart-backtest-result)、[`chart.backtest.run`](#action-chart-backtest-run)

**chart.backtest.result · 读一次回测的指标、成交与净值采样**

`host` · `headless` · `pure` · `30000 ms`

读一次回测的指标、成交与净值采样；用于比较策略迭代结果

**调用示例**

```json
{
  "name": "chart.backtest.result",
  "args": {
    "runName": "main-20261213-120000000",
    "trades": 20,
    "equity": 24
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "runName"
  ],
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "runName": {
      "type": "string"
    },
    "trades": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "equity": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "runName": {
      "type": "string"
    },
    "chartSlug": {
      "type": "string"
    },
    "mode": {
      "type": "string"
    },
    "metrics": {
      "type": "object"
    },
    "tradeCount": {
      "type": "integer"
    },
    "initialCash": {
      "type": "number"
    },
    "scriptHash": {
      "type": "string"
    },
    "studyId": {
      "type": "string"
    },
    "from": {
      "type": "number"
    },
    "to": {
      "type": "number"
    },
    "trades": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "equity": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "runName",
    "mode",
    "metrics"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `bad-args`。

相关动作 [`chart.backtest.run`](#action-chart-backtest-run)、[`chart.apply_script`](#action-chart-apply_script)

**chart.backtest.run · 在图上按策略源码**

`host` · `display` · `mutable` · `130000 ms`

结果展示页 `chart`

在图上按策略源码（或已应用的策略指标）跑一次回测，返回指标；可等待或转后台，完成后把摘要投回发起会话

**调用示例**

```json
{
  "name": "chart.backtest.run",
  "args": {
    "scriptSource": "//@version=6\nstrategy(\"MA\", initial_capital=100000)\nstrategy.entry(\"L\", strategy.long)",
    "from": "2025-01-01",
    "to": "2025-12-31",
    "wait": false
  }
}
```

```json
{
  "name": "chart.backtest.run",
  "args": {
    "studyId": "s1",
    "from": "2025-01-01",
    "to": "2025-12-31"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图 slug；省略 = 当前图"
    },
    "scriptSource": {
      "type": "string",
      "description": "策略源码；给出时走暂存运行，不修改图"
    },
    "studyId": {
      "type": "string",
      "description": "图上已应用的策略指标 id；省略且没有 scriptSource 时取最后一条策略"
    },
    "props": {
      "type": "object",
      "additionalProperties": true,
      "description": "策略声明属性覆盖"
    },
    "margin": {
      "type": "object",
      "properties": {
        "leverage": {
          "type": "number"
        },
        "makerBps": {
          "type": "number"
        },
        "takerBps": {
          "type": "number"
        },
        "tiers": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "cap": {
                "type": "number"
              },
              "maintenanceBps": {
                "type": "number"
              },
              "maxLeverage": {
                "type": "number"
              }
            }
          }
        }
      },
      "description": "单向全仓，leverage、makerBps、takerBps 和 tiers 数组，每档含 cap（结算币）、maintenanceBps、maxLeverage"
    },
    "inputs": {
      "type": "object",
      "additionalProperties": true,
      "description": "输入参数覆盖；省略时用指标的当前输入"
    },
    "from": {
      "type": [
        "number",
        "string"
      ],
      "description": "开始时间，epoch 毫秒或 ISO 8601"
    },
    "to": {
      "type": [
        "number",
        "string"
      ],
      "description": "结束时间，epoch 毫秒或 ISO 8601"
    },
    "wait": {
      "type": "boolean",
      "description": "是否同步等待（默认 true）；false 立即返回 jobId"
    },
    "waitMs": {
      "type": "integer",
      "minimum": 0,
      "maximum": 120000,
      "description": "同步等待上限，默认 20 秒"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "status": {
      "type": "string"
    },
    "chartSlug": {
      "type": "string"
    },
    "jobId": {
      "type": "string"
    },
    "runName": {
      "type": "string"
    },
    "studyId": {
      "type": "string"
    },
    "metrics": {
      "type": "object"
    },
    "reportAppended": {
      "type": "boolean"
    },
    "mode": {
      "type": "string"
    },
    "staged": {
      "type": "boolean"
    },
    "scriptHash": {
      "type": "string"
    },
    "from": {
      "type": "number"
    },
    "to": {
      "type": "number"
    },
    "warnings": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "message": {
      "type": "string"
    }
  },
  "required": [
    "status",
    "chartSlug"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `bad-args`、`engine-missing`、`data-unavailable`、`script-error`。

相关动作 [`chart.backtest.status`](#action-chart-backtest-status)、[`chart.backtest.result`](#action-chart-backtest-result)、[`chart.apply_script`](#action-chart-apply_script)

**chart.backtest.status · 查询后台回测任务或某次运行的状态**

`host` · `headless` · `pure` · `30000 ms`

**调用示例**

```json
{
  "name": "chart.backtest.status",
  "args": {
    "jobId": "job_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "jobId": {
      "type": "string"
    },
    "chartSlug": {
      "type": "string"
    },
    "runName": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "jobId": {
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "chartSlug": {
      "type": "string"
    },
    "runName": {
      "type": "string"
    },
    "studyId": {
      "type": "string"
    },
    "result": {
      "type": "object"
    },
    "error": {
      "type": "string"
    }
  },
  "required": [
    "status"
  ],
  "additionalProperties": false,
  "description": "后台任务状态与结果摘要;或按 run 返回完成摘要"
}
```

相关动作 [`chart.backtest.result`](#action-chart-backtest-result)、[`chart.backtest.list`](#action-chart-backtest-list)

**chart.close_intraday · 从分时回到进入前的画法与周期**

`host` · `display` · `mutable`

结果展示页 `chart`

从分时回到进入前的画法与周期(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.close_intraday",
  "args": {}
}
```

```json
{
  "name": "chart.close_intraday",
  "args": {
    "chartSlug": "main"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "chartSlug",
    "revision",
    "timeframe",
    "instrument"
  ],
  "description": "恢复后的画法与周期",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图 slug"
    },
    "revision": {
      "type": "integer",
      "description": "写入后的文档 revision"
    },
    "instrument": {
      "type": "object",
      "description": "图的标的(结构化身份)"
    },
    "priceStyle": {
      "type": "string",
      "description": "恢复后的画法"
    },
    "timeframe": {
      "type": "string",
      "description": "恢复后的周期"
    }
  }
}
```

可能的错误码包括 `bad-args`、`stale-revision`。

相关动作 [`chart.open_intraday`](#action-chart-open_intraday)、[`chart.get_state`](#action-chart-get_state)

**chart.get_state · 读图表状态摘要**

`host` · `headless` · `pure`

读图表状态摘要(标的/周期/revision/文档路径);要细节用 include 或 detail:"full"

**调用示例**

```json
{
  "name": "chart.get_state",
  "args": {}
}
```

```json
{
  "name": "chart.get_state",
  "args": {
    "include": [
      "drawings"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "include": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "studies",
          "drawings",
          "reports",
          "workspace",
          "config",
          "instruments"
        ]
      },
      "description": "逐段放大:studies / drawings / reports / workspace / config / instruments(多 cell 的标的)"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 完整图表 文档"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "chartSlug",
    "path",
    "revision",
    "instrument",
    "timeframe",
    "counts"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug"
    },
    "name": {
      "type": "string"
    },
    "path": {
      "type": "string",
      "description": "图表文件路径，完整内容可传 detail=full 获取"
    },
    "revision": {
      "type": "integer"
    },
    "instrument": {
      "type": "object"
    },
    "timeframe": {
      "type": "string"
    },
    "priceStyle": {
      "type": "string"
    },
    "source": {
      "type": "string",
      "description": "file / default / backup"
    },
    "sourceKind": {
      "type": "string",
      "enum": [
        "host"
      ]
    },
    "counts": {
      "type": "object",
      "properties": {
        "studies": {
          "type": "integer"
        },
        "drawings": {
          "type": "integer"
        },
        "reports": {
          "type": "integer"
        }
      }
    },
    "studies": {
      "type": "array",
      "description": "include 带 studies 时才有"
    },
    "drawings": {
      "type": "array",
      "description": "include 带 drawings 时才有"
    },
    "reports": {
      "type": "array",
      "description": "include 带 reports 时才有"
    },
    "workspace": {
      "description": "include 带 workspace 时才有;Vela 的完整工作区状态"
    },
    "config": {
      "description": "include 带 config 时才有;Vela 外观配置"
    },
    "instruments": {
      "type": "object",
      "description": "include 带 instruments 时才有;多 cell 的标的名册"
    },
    "document": {
      "description": "detail:\"full\" 时才有;完整图表"
    }
  }
}
```

相关动作 [`chart.read_bars`](#action-chart-read_bars)

**chart.list · 列出这个工作区的所有图**

`host` · `headless` · `pure`

列出这个工作区的所有图(含当前图与开着的标签)

**调用示例**

```json
{
  "name": "chart.list",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "charts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "chartSlug": {
            "type": "string"
          },
          "revision": {
            "type": "integer"
          },
          "name": {
            "type": "string"
          },
          "instrument": {
            "type": "object"
          },
          "timeframe": {
            "type": "string"
          }
        },
        "required": [
          "chartSlug"
        ],
        "additionalProperties": false
      }
    },
    "activeChartSlug": {
      "type": "string"
    },
    "openChartSlugs": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "charts",
    "openChartSlugs"
  ],
  "additionalProperties": false
}
```

相关动作 [`chart.read_bars`](#action-chart-read_bars)

**chart.list_indicators · 列出当前图表上的原生与脚本指标实例**

`client` · `headless` · `pure` · `15000 ms`

目标页面 `chart`

**调用示例**

```json
{
  "name": "chart.list_indicators",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "count",
    "items"
  ],
  "properties": {
    "instrument": {
      "type": "object"
    },
    "count": {
      "type": "integer"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  }
}
```

可能的错误码包括 `client-unavailable`、`ui-not-ready`。

**chart.open_indicator_picker · 打开指标选择器**

`client` · `display` · `pure` · `15000 ms`

目标页面 `chart`

打开指标选择器（默认热门）

**调用示例**

```json
{
  "name": "chart.open_indicator_picker",
  "args": {
    "tabId": "all",
    "query": "RSI"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "tabId": {
      "type": "string",
      "enum": [
        "onChart",
        "popular",
        "mine",
        "favorites",
        "all"
      ]
    },
    "query": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "opened",
    "tabId"
  ],
  "properties": {
    "opened": {
      "type": "boolean"
    },
    "tabId": {
      "type": "string"
    }
  }
}
```

可能的错误码包括 `bad-args`、`client-unavailable`、`ui-not-ready`。

**chart.open_intraday · 切到分时**

`host` · `display` · `mutable`

结果展示页 `chart`

切到分时(1 分钟 + dsh-intraday 画法)并保存(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.open_intraday",
  "args": {}
}
```

```json
{
  "name": "chart.open_intraday",
  "args": {
    "chartSlug": "main"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "chartSlug",
    "revision",
    "timeframe",
    "instrument"
  ],
  "description": "切到分时后的画法、周期与进入前的一对值;close 用它恢复",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图 slug"
    },
    "revision": {
      "type": "integer",
      "description": "写入后的文档 revision"
    },
    "instrument": {
      "type": "object",
      "description": "图的标的(结构化身份)"
    },
    "priceStyle": {
      "type": "string",
      "description": "画法,固定 dsh-intraday"
    },
    "timeframe": {
      "type": "string",
      "description": "周期,固定 1m"
    },
    "previous": {
      "type": "object",
      "description": "进入前的画法与周期",
      "properties": {
        "priceStyle": {
          "type": "string"
        },
        "timeframe": {
          "type": "string"
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`stale-revision`。

相关动作 [`chart.close_intraday`](#action-chart-close_intraday)、[`chart.get_state`](#action-chart-get_state)、[`chart.read_bars`](#action-chart-read_bars)

**chart.read_bars · 读最近 N 根 K 线**

`host` · `headless` · `pure`

读最近 N 根 K 线(默认 30 根;barOffset 往更早翻页)

**调用示例**

```json
{
  "name": "chart.read_bars",
  "args": {}
}
```

```json
{
  "name": "chart.read_bars",
  "args": {
    "limit": 60
  }
}
```

```json
{
  "name": "chart.read_bars",
  "args": {
    "limit": 60,
    "barOffset": 60
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200,
      "description": "根数,缺省 30,最大 200"
    },
    "barOffset": {
      "type": "integer",
      "minimum": 0,
      "maximum": 4700,
      "description": "跳过最近的多少根(0 = 最新一页);看更早的历史用它翻页"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "chartSlug",
    "instrument",
    "timeframe",
    "count",
    "limit",
    "barOffset",
    "bars"
  ],
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "instrument": {
      "type": "object"
    },
    "timeframe": {
      "type": "string"
    },
    "count": {
      "type": "integer",
      "description": "本页实际根数"
    },
    "limit": {
      "type": "integer"
    },
    "barOffset": {
      "type": "integer"
    },
    "bars": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "time": {
            "type": "integer",
            "description": "bar 起始时刻(epoch 毫秒),画线锚点用它"
          },
          "open": {
            "type": "number"
          },
          "high": {
            "type": "number"
          },
          "low": {
            "type": "number"
          },
          "close": {
            "type": "number"
          },
          "volume": {
            "type": "number"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`data-unavailable`。

相关动作 [`chart.screenshot`](#action-chart-screenshot)

**chart.remove_drawing · 删一条画线**

`host` · `display` · `mutable`

结果展示页 `chart`

删一条画线(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.remove_drawing",
  "args": {
    "drawingId": "drawing_1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "drawingId"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "drawingId": {
      "type": "string",
      "description": "chart.add_drawing 返回的 drawingId"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "drawingId": {
      "type": "string"
    }
  },
  "required": [
    "chartSlug",
    "revision",
    "drawingId"
  ],
  "additionalProperties": false
}
```

**chart.remove_indicator · 按 handle id 移除当前图表上的一个指标实例**

`client` · `display` · `mutable` · `15000 ms`

目标页面 `chart`

**调用示例**

```json
{
  "name": "chart.remove_indicator",
  "args": {
    "handleId": "handle_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "handleId"
  ],
  "properties": {
    "handleId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "removed",
    "handleId",
    "count"
  ],
  "properties": {
    "removed": {
      "type": "boolean"
    },
    "handleId": {
      "type": "string"
    },
    "count": {
      "type": "integer"
    }
  }
}
```

可能的错误码包括 `bad-args`、`client-unavailable`、`not-found`、`ui-not-ready`。

**chart.run_script · 在当前图上运行脚本并返回投影**

`host` · `headless` · `pure` · `30000 ms`

在当前图上运行脚本并返回投影(用宿主行情与指标引擎)

**调用示例**

```json
{
  "name": "chart.run_script",
  "args": {
    "scriptSource": "//@version=6\nindicator(\"Close\")\nplot(close)",
    "lastBars": 5
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "scriptSource"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "scriptSource": {
      "type": "string"
    },
    "inputs": {
      "type": "object",
      "additionalProperties": true,
      "description": "按脚本声明的输入名填写覆盖值"
    },
    "props": {
      "type": "object",
      "additionalProperties": true,
      "description": "按脚本声明的策略属性名填写覆盖值"
    },
    "lastBars": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "include": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "alerts",
          "variables",
          "drawings",
          "broker",
          "strategy"
        ]
      }
    },
    "outputNames": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "按输出名筛选"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "instrument": {
      "type": "object"
    },
    "timeframe": {
      "type": "string"
    },
    "bars": {
      "type": "integer"
    },
    "series": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "crossings": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "warnings": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "crossingCount": {
      "type": "integer"
    },
    "alertConditions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "drawings": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "broker": {
      "type": "object"
    },
    "strategy": {
      "type": "object"
    },
    "variables": {
      "type": "object"
    },
    "alerts": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "chartSlug",
    "instrument",
    "timeframe",
    "bars",
    "series",
    "crossings",
    "crossingCount"
  ],
  "additionalProperties": false
}
```

**chart.screenshot · 截取当前图表**

`client` · `render` · `pure` · `20000 ms`

目标页面 `chart`

截取当前图表(PNG,供 agent 查看)

**调用示例**

```json
{
  "name": "chart.screenshot",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "anyOf": [
    {
      "type": "object",
      "properties": {
        "path": {
          "type": "string"
        },
        "bytes": {
          "type": "integer"
        }
      },
      "required": [
        "path",
        "bytes"
      ],
      "additionalProperties": false
    },
    {
      "type": "object",
      "properties": {
        "error": {
          "type": "string"
        }
      },
      "required": [
        "error"
      ],
      "additionalProperties": false
    },
    {
      "type": "object",
      "properties": {
        "dataUrl": {
          "type": "string"
        }
      },
      "required": [
        "dataUrl"
      ],
      "additionalProperties": false
    }
  ],
  "description": "工具将客户端返回的 dataUrl 保存为 PNG，成功返回 path 和 bytes，保存失败返回 error。"
}
```

可能的错误码包括 `client-unavailable`、`ui-not-ready`。

相关动作 [`chart.read_bars`](#action-chart-read_bars)

**chart.search_indicators · 按关键词 / 分类 / 来源 / 排序分页搜索指标，并带当前图是否已启用**

`client` · `headless` · `pure` · `15000 ms`

目标页面 `chart`

**调用示例**

```json
{
  "name": "chart.search_indicators",
  "args": {
    "query": "RSI",
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string"
    },
    "categories": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "trend",
          "channel",
          "momentum",
          "volatility",
          "volume",
          "statistics",
          "cycle",
          "other"
        ]
      },
      "maxItems": 8
    },
    "indicatorSource": {
      "type": "string",
      "enum": [
        "all",
        "native",
        "library"
      ]
    },
    "sort": {
      "type": "string",
      "enum": [
        "relevance",
        "title",
        "updated"
      ]
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "indicatorIds": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "maxItems": 100
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "total",
    "hasMore"
  ],
  "properties": {
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    },
    "totalNative": {
      "type": "integer"
    },
    "totalLibrary": {
      "type": "integer"
    },
    "hasMore": {
      "type": "boolean"
    }
  }
}
```

可能的错误码包括 `bad-args`、`client-unavailable`、`ui-not-ready`、`data-unavailable`。

**chart.set_instrument · 切换标的并保存**

`host` · `display` · `mutable`

结果展示页 `chart`

切换标的并保存(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.set_instrument",
  "args": {
    "instrument": {
      "venue": "tencent",
      "market": "stock",
      "ticker": "600519"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "instrument"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "instrument": {
      "type": "object",
      "required": [
        "venue",
        "ticker"
      ],
      "properties": {
        "venue": {
          "type": "string",
          "description": "场所 id,例如 binance / tencent"
        },
        "ticker": {
          "type": "string",
          "description": "源侧 ticker,例如 BTCUSDT / 000002"
        },
        "market": {
          "type": "string",
          "description": "规范市场键,例如 spot / linear-usdt / stock"
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "instrument": {
      "type": "object"
    }
  },
  "required": [
    "chartSlug",
    "revision",
    "instrument"
  ],
  "additionalProperties": false
}
```

**chart.set_timeframe · 切换周期并保存**

`host` · `display` · `mutable`

结果展示页 `chart`

切换周期并保存(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.set_timeframe",
  "args": {
    "timeframe": "1d"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "timeframe"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "timeframe": {
      "type": "string",
      "description": "契约周期，例如 1h / 1d / 1y；旧 Vela 写法也接受"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "timeframe": {
      "type": "string"
    }
  },
  "required": [
    "chartSlug",
    "revision",
    "timeframe"
  ],
  "additionalProperties": false
}
```

**chart.update_drawing · 改一条画线的锚点/标注/颜色**

`host` · `display` · `mutable`

结果展示页 `chart`

改一条画线的锚点/标注/颜色(后台可执行;用户打开图表页即可看到)

**调用示例**

```json
{
  "name": "chart.update_drawing",
  "args": {
    "drawingId": "drawing_1",
    "label": "观察价"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "drawingId"
  ],
  "properties": {
    "chartSlug": {
      "type": "string",
      "description": "图的 slug;省略 = 当前图(索引里的 active)"
    },
    "drawingId": {
      "type": "string",
      "description": "chart.add_drawing 返回的 drawingId"
    },
    "points": {
      "type": "array",
      "minItems": 1,
      "maxItems": 6,
      "items": {
        "type": "object",
        "required": [
          "time",
          "price"
        ],
        "properties": {
          "time": {
            "type": "integer",
            "description": "bar 时间(epoch 毫秒,取 chart.read_bars 的 time)"
          },
          "price": {
            "type": "number"
          }
        }
      }
    },
    "label": {
      "type": "string",
      "description": "新的标注文字;空串表示摘掉"
    },
    "color": {
      "type": "string",
      "description": "新的线色,如 #2962ff"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chartSlug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "drawing": {
      "type": "object",
      "properties": {
        "drawingId": {
          "type": "string"
        },
        "drawingType": {
          "type": "string"
        },
        "points": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "label": {
          "type": "string"
        },
        "style": {
          "type": "object"
        }
      },
      "required": [
        "drawingId",
        "drawingType",
        "points"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "chartSlug",
    "revision",
    "drawing"
  ],
  "additionalProperties": false
}
```

**indicator.get · 读一条指标库条目的 Pine 源码、hash、版本与来源**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "indicator.get",
  "args": {
    "indicatorId": "library_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "indicatorId"
  ],
  "properties": {
    "indicatorId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "indicatorId",
    "source",
    "sourceHash",
    "version",
    "plots"
  ],
  "properties": {
    "indicatorId": {
      "type": "string"
    },
    "language": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "nameZh": {
      "type": "string"
    },
    "source": {
      "type": "string"
    },
    "sourceId": {
      "type": "string"
    },
    "sourceSlug": {
      "type": "string"
    },
    "sourceName": {
      "type": "string"
    },
    "sourceHash": {
      "type": "string"
    },
    "version": {
      "type": "string"
    },
    "origin": {
      "type": "string"
    },
    "license": {
      "type": "string"
    },
    "trusted": {
      "type": "boolean"
    },
    "plots": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "plotId": {
            "type": "string"
          },
          "title": {
            "type": "object"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-found`、`data-unavailable`。

**indicator.search · 按关键词 / 分类 / 来源 / 收藏搜索指标库**

`host` · `headless` · `pure`

按关键词 / 分类 / 来源 / 收藏搜索指标库（官方、第三方与我的脚本）

**调用示例**

```json
{
  "name": "indicator.search",
  "args": {
    "query": "均线",
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string",
      "description": "标题、中文名、说明、key"
    },
    "categories": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "trend",
          "channel",
          "momentum",
          "volatility",
          "volume",
          "statistics",
          "cycle",
          "other"
        ]
      }
    },
    "scope": {
      "type": "string",
      "enum": [
        "catalog",
        "mine",
        "all"
      ],
      "description": "缺省 catalog；mine 只读我的；all 含我的"
    },
    "ownership": {
      "type": "string",
      "enum": [
        "official",
        "thirdparty",
        "user"
      ]
    },
    "sort": {
      "type": "string",
      "enum": [
        "relevance",
        "title",
        "updated"
      ]
    },
    "favorite": {
      "type": "boolean"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "limit": {
      "type": "number"
    },
    "indicatorIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "indicatorRefs": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "total",
    "cursor"
  ],
  "properties": {
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "total": {
      "type": "integer"
    },
    "revision": {
      "type": "string"
    },
    "corpusRevision": {
      "type": "string"
    },
    "workspaceKey": {
      "type": "string"
    },
    "limit": {
      "type": "integer"
    },
    "hasMore": {
      "type": "boolean"
    },
    "nativeFavoriteIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "nativeFavoriteAt": {
      "type": "object"
    },
    "sourceTotals": {
      "type": "object"
    },
    "cursor": {
      "type": "string"
    },
    "nextCursor": {
      "type": "string"
    }
  }
}
```

可能的错误码包括 `bad-args`、`data-unavailable`。

**indicator.set_favorite · 收藏 / 取消收藏一条指标**

`client` · `headless` · `pure` · `15000 ms`

目标页面 `chart`

收藏 / 取消收藏一条指标（不改图表）

**调用示例**

```json
{
  "name": "indicator.set_favorite",
  "args": {
    "indicatorId": "library_demo",
    "favorite": true
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "indicatorId",
    "favorite"
  ],
  "properties": {
    "indicatorId": {
      "type": "string"
    },
    "favorite": {
      "type": "boolean"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "indicatorId",
    "favorite"
  ],
  "properties": {
    "indicatorId": {
      "type": "string"
    },
    "favorite": {
      "type": "boolean"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-found`、`client-unavailable`。

## 投资画布（14）

**canvas.add_card · 往画布上加一张卡**

`host` · `display` · `mutable`

结果展示页 `canvas`

往画布上加一张卡(类型 + 坐标 + 可选订阅)

**调用示例**

```json
{
  "name": "canvas.add_card",
  "args": {
    "canvasSlug": "research",
    "cardType": "text",
    "title": "研究笔记"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "cardType": {
      "type": "string",
      "description": "卡片类型:quote / watchlist / kline / session / note / agent,或下游注册的 id"
    },
    "x": {
      "type": "number"
    },
    "y": {
      "type": "number"
    },
    "width": {
      "type": "number"
    },
    "height": {
      "type": "number"
    },
    "title": {
      "type": "string"
    },
    "config": {
      "type": "object",
      "additionalProperties": true,
      "description": "由卡片类型定义的配置"
    },
    "subscription": {
      "type": "object",
      "required": [
        "datasetId"
      ],
      "properties": {
        "datasetId": {
          "type": "string"
        },
        "sceneId": {
          "type": "string"
        },
        "params": {
          "type": "object",
          "additionalProperties": true,
          "description": "参数见 data.view_dataset"
        },
        "sceneParams": {
          "type": "object",
          "additionalProperties": true,
          "description": "参数见 data.view_scene"
        }
      }
    }
  },
  "required": [
    "canvasSlug",
    "cardType"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    },
    "card": {
      "type": "object"
    }
  },
  "required": [
    "canvasSlug",
    "document",
    "card"
  ],
  "additionalProperties": false
}
```

**canvas.apply_ops · 批量改画布:一次事务应用多条操作**

`host` · `display` · `mutable`

结果展示页 `canvas`

批量改画布:一次事务应用多条操作(加删卡 / 挪卡改尺寸 / 连线 / 改订阅),最多 200 条

**调用示例**

```json
{
  "name": "canvas.apply_ops",
  "args": {
    "canvasSlug": "research",
    "operations": [
      {
        "operationType": "move_card",
        "cardId": "card_1",
        "x": 100,
        "y": 50
      }
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "operations": {
      "type": "array",
      "description": "操作数组,最多 200 条;operationType 支持 add_card / remove_card / move_card / resize_card / update_card / connect / disconnect / set_subscription",
      "items": {
        "oneOf": [
          {
            "type": "object",
            "required": [
              "operationType",
              "cardType"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "add_card"
                ]
              },
              "cardType": {
                "type": "string"
              },
              "cardId": {
                "type": "string"
              },
              "title": {
                "type": "string"
              },
              "x": {
                "type": "number"
              },
              "y": {
                "type": "number"
              },
              "width": {
                "type": "number"
              },
              "height": {
                "type": "number"
              },
              "enabled": {
                "type": "boolean"
              },
              "zIndex": {
                "type": "integer"
              },
              "config": {
                "type": "object",
                "additionalProperties": true,
                "description": "由卡片类型定义的配置"
              },
              "subscription": {
                "type": "object",
                "required": [
                  "datasetId"
                ],
                "properties": {
                  "datasetId": {
                    "type": "string"
                  },
                  "sceneId": {
                    "type": "string"
                  },
                  "params": {
                    "type": "object",
                    "additionalProperties": true,
                    "description": "参数见 data.view_dataset"
                  },
                  "sceneParams": {
                    "type": "object",
                    "additionalProperties": true,
                    "description": "参数见 data.view_scene"
                  }
                }
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "cardId"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "remove_card"
                ]
              },
              "cardId": {
                "type": "string"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "cardId",
              "x",
              "y"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "move_card"
                ]
              },
              "cardId": {
                "type": "string"
              },
              "x": {
                "type": "number"
              },
              "y": {
                "type": "number"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "cardId",
              "width",
              "height"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "resize_card"
                ]
              },
              "cardId": {
                "type": "string"
              },
              "width": {
                "type": "number"
              },
              "height": {
                "type": "number"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "cardId"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "update_card"
                ]
              },
              "cardId": {
                "type": "string"
              },
              "enabled": {
                "type": "boolean"
              },
              "zIndex": {
                "type": "integer"
              },
              "config": {
                "type": "object",
                "additionalProperties": true,
                "description": "由卡片类型定义的配置"
              },
              "title": {
                "type": [
                  "string",
                  "null"
                ]
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "fromCardId",
              "toCardId"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "connect"
                ]
              },
              "fromCardId": {
                "type": "string"
              },
              "toCardId": {
                "type": "string"
              },
              "fromSide": {
                "type": "string"
              },
              "toSide": {
                "type": "string"
              },
              "label": {
                "type": "string"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "edgeId"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "disconnect"
                ]
              },
              "edgeId": {
                "type": "string"
              }
            }
          },
          {
            "type": "object",
            "required": [
              "operationType",
              "cardId",
              "subscription"
            ],
            "additionalProperties": false,
            "properties": {
              "operationType": {
                "type": "string",
                "enum": [
                  "set_subscription"
                ]
              },
              "cardId": {
                "type": "string"
              },
              "subscription": {
                "type": [
                  "object",
                  "null"
                ],
                "required": [
                  "datasetId"
                ],
                "properties": {
                  "datasetId": {
                    "type": "string"
                  },
                  "sceneId": {
                    "type": "string"
                  },
                  "params": {
                    "type": "object",
                    "additionalProperties": true,
                    "description": "参数见 data.view_dataset"
                  },
                  "sceneParams": {
                    "type": "object",
                    "additionalProperties": true,
                    "description": "参数见 data.view_scene"
                  }
                }
              }
            }
          }
        ]
      },
      "minItems": 1,
      "maxItems": 200
    }
  },
  "required": [
    "canvasSlug",
    "operations"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    },
    "summary": {
      "type": "object"
    }
  },
  "required": [
    "canvasSlug",
    "document",
    "summary"
  ],
  "additionalProperties": false
}
```

**canvas.connect · 在两张卡之间拉一条有向线**

`host` · `display` · `mutable`

结果展示页 `canvas`

在两张卡之间拉一条有向线(前因 → 后果)

**调用示例**

```json
{
  "name": "canvas.connect",
  "args": {
    "canvasSlug": "research",
    "fromCardId": "card_1",
    "toCardId": "card_2"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "fromCardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    },
    "toCardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    },
    "fromSide": {
      "type": "string",
      "enum": [
        "left",
        "right",
        "top",
        "bottom"
      ]
    },
    "toSide": {
      "type": "string",
      "enum": [
        "left",
        "right",
        "top",
        "bottom"
      ]
    },
    "label": {
      "type": "string"
    }
  },
  "required": [
    "canvasSlug",
    "fromCardId",
    "toCardId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    },
    "edgeId": {
      "type": "string"
    }
  },
  "required": [
    "canvasSlug",
    "document",
    "edgeId"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.get`](#action-canvas-get)、[`canvas.disconnect`](#action-canvas-disconnect)

**canvas.create · 新建一张画布**

`host` · `display` · `mutable`

结果展示页 `canvas`

**调用示例**

```json
{
  "name": "canvas.create",
  "args": {
    "name": "我的研究板"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "name": {
      "type": "string",
      "description": "画布名;缺省 Canvas"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.get`](#action-canvas-get)、[`canvas.connect`](#action-canvas-connect)

**canvas.delete · 删除一张画布**

`host` · `display` · `mutable`

结果展示页 `canvas`

删除一张画布(目录移进 .trash,可找回)

**调用示例**

```json
{
  "name": "canvas.delete",
  "args": {
    "canvasSlug": "research"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    }
  },
  "required": [
    "canvasSlug"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "removed": {
      "type": "boolean"
    }
  },
  "required": [
    "canvasSlug",
    "removed"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.list`](#action-canvas-list)

**canvas.disconnect · 断一条线**

`host` · `display` · `mutable`

结果展示页 `canvas`

**调用示例**

```json
{
  "name": "canvas.disconnect",
  "args": {
    "canvasSlug": "research",
    "edgeId": "edge_1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "edgeId": {
      "type": "string"
    }
  },
  "required": [
    "canvasSlug",
    "edgeId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.connect`](#action-canvas-connect)

**canvas.get · 读一份画布文档**

`host` · `display` · `pure`

结果展示页 `canvas`

读一份画布文档(cards / edges / 订阅 / 视图)

**调用示例**

```json
{
  "name": "canvas.get",
  "args": {
    "canvasSlug": "research"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    }
  },
  "required": [
    "canvasSlug"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.create`](#action-canvas-create)

**canvas.list · 列出一个工作区里的画布**

`host` · `display` · `pure`

结果展示页 `canvas`

列出一个工作区里的画布(名字、卡片数、最近更新时间)

**调用示例**

```json
{
  "name": "canvas.list",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "workspace": {
      "type": "string"
    },
    "canvases": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "canvasSlug": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "summary": {
            "type": "object"
          }
        },
        "required": [
          "canvasSlug"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "workspace",
    "canvases"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.get`](#action-canvas-get)

**canvas.move_card · 挪一张卡**

`host` · `display` · `mutable`

结果展示页 `canvas`

挪一张卡(画布坐标)

**调用示例**

```json
{
  "name": "canvas.move_card",
  "args": {
    "canvasSlug": "research",
    "cardId": "card_1",
    "x": 100,
    "y": 50
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "cardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    },
    "x": {
      "type": "number"
    },
    "y": {
      "type": "number"
    }
  },
  "required": [
    "canvasSlug",
    "cardId",
    "x",
    "y"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

**canvas.remove_card · 删一张卡**

`host` · `display` · `mutable`

结果展示页 `canvas`

删一张卡(与它相连的线一起删)

**调用示例**

```json
{
  "name": "canvas.remove_card",
  "args": {
    "canvasSlug": "research",
    "cardId": "card_1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "cardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    }
  },
  "required": [
    "canvasSlug",
    "cardId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    },
    "removedEdges": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "canvasSlug",
    "document",
    "removedEdges"
  ],
  "additionalProperties": false
}
```

**canvas.rename · 给画布改名**

`host` · `display` · `mutable`

结果展示页 `canvas`

给画布改名(目录 slug 不变)

**调用示例**

```json
{
  "name": "canvas.rename",
  "args": {
    "canvasSlug": "research",
    "name": "行业研究"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "name": {
      "type": "string"
    }
  },
  "required": [
    "canvasSlug",
    "name"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

相关动作 [`canvas.get`](#action-canvas-get)

**canvas.resize_card · 改一张卡的尺寸**

`host` · `display` · `mutable`

结果展示页 `canvas`

改一张卡的尺寸(小于该类型最小值时夹到最小值)

**调用示例**

```json
{
  "name": "canvas.resize_card",
  "args": {
    "canvasSlug": "research",
    "cardId": "card_1",
    "width": 320,
    "height": 200
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "cardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    },
    "width": {
      "type": "number"
    },
    "height": {
      "type": "number"
    }
  },
  "required": [
    "canvasSlug",
    "cardId",
    "width",
    "height"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

**canvas.set_subscription · 改一张卡的数据订阅**

`host` · `display` · `mutable`

结果展示页 `canvas`

改一张卡的数据订阅(null = 取消订阅)

**调用示例**

```json
{
  "name": "canvas.set_subscription",
  "args": {
    "canvasSlug": "research",
    "cardId": "card_1",
    "subscription": null
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "cardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    },
    "subscription": {
      "type": [
        "object",
        "null"
      ],
      "required": [
        "datasetId"
      ],
      "properties": {
        "datasetId": {
          "type": "string"
        },
        "sceneId": {
          "type": "string"
        },
        "params": {
          "type": "object",
          "additionalProperties": true,
          "description": "参数见 data.view_dataset"
        },
        "sceneParams": {
          "type": "object",
          "additionalProperties": true,
          "description": "参数见 data.view_scene"
        }
      }
    }
  },
  "required": [
    "canvasSlug",
    "cardId",
    "subscription"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

**canvas.update_card · 改卡片的标题 / 启用 / 层叠 / 配置**

`host` · `display` · `mutable`

结果展示页 `canvas`

**调用示例**

```json
{
  "name": "canvas.update_card",
  "args": {
    "canvasSlug": "research",
    "cardId": "card_1",
    "title": "行业观察"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string",
      "description": "画布的 slug(目录名);用 canvas.list 查看"
    },
    "cardId": {
      "type": "string",
      "description": "卡片 id(如 c-1)"
    },
    "title": {
      "type": [
        "string",
        "null"
      ],
      "description": "null = 恢复类型名"
    },
    "enabled": {
      "type": "boolean"
    },
    "zIndex": {
      "type": "integer"
    },
    "config": {
      "type": "object",
      "additionalProperties": true,
      "description": "由卡片类型定义的配置"
    }
  },
  "required": [
    "canvasSlug",
    "cardId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "canvasSlug": {
      "type": "string"
    },
    "document": {
      "type": "object",
      "properties": {
        "name": {
          "type": "string"
        },
        "cards": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "edges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "version": {
          "type": "integer"
        },
        "createdAt": {
          "type": "number"
        },
        "updatedAt": {
          "type": "number"
        },
        "revision": {
          "type": "integer"
        },
        "snap": {
          "type": "object"
        },
        "view": {
          "type": "object"
        }
      },
      "required": [
        "cards",
        "edges",
        "version",
        "revision"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "canvasSlug",
    "document"
  ],
  "additionalProperties": false
}
```

## 首页、世界与产业链（5）

**chain.focus · 打开产业链，定位产品并查看对应公司与行情**

`host` · `display` · `pure` · `5000 ms`

**调用示例**

```json
{
  "name": "chain.focus",
  "args": {
    "chainId": "battery"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "chainId": {
      "type": "string",
      "enum": [
        "battery",
        "solar",
        "grid",
        "semiconductor",
        "humanoid",
        "chip-materials",
        "chip-optics",
        "chip-fab",
        "chip-plant",
        "chip-memory",
        "chip-packaging",
        "chip-devices"
      ]
    },
    "nodeId": {
      "type": "string",
      "description": "battery = brine (盐湖提锂), ore (铜矿), graphite (石墨材料), lithium (碳酸锂), copper (阴极铜), anode (负极材料), cathode (磷酸铁锂), foil (锂电铜箔), salt (电解质锂盐), separator (隔膜), coating (极片涂布), electrolyte (电解液), formation (化成设备), battery (锂电池), bms (电池管理), pack (电池包), storage (储能系统), car (新能源汽车), recycling (电池回收) / solar = silicon (工业硅), silverOre (银矿), soda (纯碱), poly (多晶硅), silver (银浆), glass (光伏玻璃), crystal (单晶拉棒), diamond (金刚线), film (封装胶膜), wafer (硅片), tools (电池设备), frame (铝材), cell (电池片), inverter (逆变器), tracker (跟踪支架), module (组件), epc (电站工程), solar (光伏电站), dispatch (光储调度) / grid = ore (铜矿), bauxite (铝土矿), steel (取向硅钢), copper (阴极铜), aluminium (电解铝), insulation (绝缘材料), wire (电磁线), cable (电力电缆), tower (架空线路), transformer (变压器), switchgear (高压开关), powerChip (功率器件), substation (变电站), hvdc (直流换流), relay (继电保护), transmit (输电运营), meter (智能电表), grid (电网系统), distribution (配电运营), charging (充电网络) / semiconductor = ip (芯片 IP), eda (设计软件), silicon (工业硅), design (芯片设计), chem (电子特气), poly (多晶硅), mask (光掩模), resist (光刻胶), substrate (硅晶圆), lithography (光刻系统), etch (等离子刻蚀), deposit (薄膜沉积), inspect (检测量测), fab (晶圆制造), memory (高带宽内存), probe (晶圆测试), carrier (封装载板), bond (键合设备), package (先进封装), test (成品测试), server (算力服务器), cloud (云计算) / humanoid = rare (稀土原料), copper (阴极铜), aluminium (电解铝), magnet (永磁体), wire (电磁线), frameBody (轻量结构), motor (伺服电机), bearing (精密轴承), powerChip (功率器件), reducer (精密减速器), screw (精密丝杠), driver (伺服驱动), encoder (编码器), force (力与触觉), battery (锂电池), rotary (旋转关节), linear (直线执行器), hand (灵巧手), vision (视觉感知), compute (边缘算力), imu (惯性测量), simulation (仿真训练), control (运动控制), humanoid (人形整机), factory (工厂应用) / chip-materials = chip-quartz (高纯石英), chip-metal (工业硅), chip-carbon (碳源), chip-crucible (石英坩埚), chip-eg (电子级多晶硅), chip-sicpowder (碳化硅粉), chip-boule (单晶硅棒), chip-saw (切片设备), chip-sic (碳化硅衬底), chip-slice (切片研磨), chip-slurry (CMP 抛光液), chip-pad (抛光垫), chip-wafer (硅晶圆), chip-precursor (前驱体), chip-sicEpi (SiC 外延), chip-soi (绝缘体上硅), chip-epi (硅外延片), chip-gan (氮化镓外延), chip-rf (射频芯片), chip-logic (逻辑芯片), chip-wide (宽禁带器件) / chip-optics = chip-laser (驱动激光), chip-ip (设计 IP), chip-resin (感光树脂), chip-light (EUV 光源), chip-layout (版图设计), chip-pag (光致产酸剂), chip-mirror (反射光学), chip-blank (掩模基板), chip-resist (光刻胶), chip-stage (精密工件台), chip-mask (光掩模), chip-track (涂胶显影机), chip-scanner (EUV 光刻机), chip-pellicle (掩模保护膜), chip-coat (涂胶晶圆), chip-duv (DUV 光刻机), chip-expose (EUV 曝光), chip-developer (显影液), chip-exposeDUV (DUV 曝光), chip-develop (显影), chip-overlay (套刻量测), chip-etch (图形刻蚀) / chip-fab = chip-gas (电子特气), chip-wafer (硅晶圆), chip-wet (湿电子化学品), chip-oxide (热氧化), chip-clean (晶圆清洗), chip-precursor (薄膜前驱体), chip-cvd (化学气相沉积), chip-ald (原子层沉积), chip-target (溅射靶材), chip-expose (光刻图形化), chip-etchant (蚀刻液), chip-pvd (物理气相沉积), chip-implant (离子注入), chip-etch (刻蚀), chip-slurry (抛光液), chip-anneal (快速退火), chip-metalize (金属互连), chip-pad (抛光垫), chip-check (缺陷检测), chip-cmp (化学机械抛光), chip-metrology (关键尺寸量测), chip-finished (成品晶圆) / chip-plant = chip-quartz (高纯石英), chip-ceramic (精密陶瓷), chip-water (超纯水), chip-quartzPart (石英部件), chip-chuck (静电卡盘), chip-partsClean (零件清洗), chip-vacuum (真空泵), chip-rfpower (射频电源), chip-coatings (部件涂层), chip-valve (真空阀), chip-chamber (工艺腔体), chip-filter (过滤器), chip-gasFlow (流量控制), chip-tool (工艺设备), chip-air (洁净室), chip-abatement (尾气处理), chip-robot (晶圆搬运), chip-foup (晶圆载具), chip-line (晶圆产线) / chip-memory = chip-logic (逻辑设计), chip-wafer (硅晶圆), chip-firmware (存储固件), chip-baseDie (逻辑底片), chip-dram (DRAM), chip-nand (3D NAND), chip-tsv (硅通孔), chip-ddr (DDR 内存), chip-ssdCtl (SSD 主控), chip-stack (芯片堆叠), chip-dimm (内存条), chip-ssd (固态硬盘), chip-hbm (HBM), chip-gpu (GPU), chip-lpddr (移动内存), chip-accelerator (AI 加速卡), chip-mobile (移动设备), chip-server (计算服务器), chip-pc (个人电脑) / chip-packaging = chip-card (探针卡), chip-ate (自动测试机), chip-abf (ABF 膜), chip-sort (晶圆测试), chip-abfBoard (封装载板), chip-lead (引线框架), chip-thin (晶圆减薄), chip-bump (微凸点), chip-wirebond (键合丝), chip-dice (切割分选), chip-interposer (硅中介层), chip-rdl (再布线层), chip-wire (引线键合), chip-hybrid (混合键合), chip-fanout (扇出封装), chip-gpu (GPU), chip-hbm (HBM), chip-balls (焊球), chip-mold (塑封), chip-soic (SoIC), chip-cowos (CoWoS), chip-socket (测试插座), chip-burn (老化筛选), chip-handler (分选机), chip-final (成品测试) / chip-devices = chip-ip (处理器 IP), chip-analog (模拟芯片), chip-wide (宽禁带器件), chip-cpu (CPU), chip-adc (数据转换), chip-power (功率器件), chip-gpu (GPU), chip-mcu (微控制器), chip-pmic (电源管理), chip-asic (专用芯片), chip-mems (微机电传感), chip-cis (图像传感), chip-soc (应用处理器), chip-drive (电机驱动), chip-camera (相机模组), chip-rf (射频前端), chip-fpga (可编程逻辑), chip-npu (神经处理器), chip-mobile (手机), chip-auto (智能汽车), chip-robots (机器人), chip-network (通信设备), chip-industry (工业控制), chip-server (数据中心)"
    }
  },
  "required": [
    "chainId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "chainId": {
      "type": "string"
    },
    "nodeId": {
      "type": "string"
    },
    "companies": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "productMatches": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "inputs": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "outputs": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "required": [
    "chainId",
    "nodeId",
    "companies",
    "productMatches",
    "inputs",
    "outputs"
  ],
  "additionalProperties": false
}
```

**home.cards.list · 列出卡片面**

`host` · `display` · `pure` · `10000 ms`

结果展示页 `home`

列出卡片面(发现页/热榜)的卡片:顺序、启停、跨度与可用性(默认摘要)

**调用示例**

```json
{
  "name": "home.cards.list",
  "args": {
    "board": "discover"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "board": {
      "type": "string",
      "enum": [
        "discover"
      ],
      "description": "卡片面:discover(发现页,缺省)"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 带 dataset/scene/variants 与双语描述的完整行"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "board": {
      "type": "string"
    },
    "surface": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "status": {
      "type": "string"
    },
    "persisted": {
      "type": "boolean"
    },
    "count": {
      "type": "integer"
    },
    "views": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "board",
    "surface",
    "revision",
    "status",
    "persisted",
    "count",
    "views"
  ],
  "additionalProperties": false
}
```

相关动作 [`home.cards.set`](#action-home-cards-set)

**home.cards.reset · 恢复某个卡片面**

`host` · `display` · `mutable` · `10000 ms`

结果展示页 `home`

恢复某个卡片面(发现页/热榜)的默认布局(可覆盖损坏的布局库)

**调用示例**

```json
{
  "name": "home.cards.reset",
  "args": {
    "board": "discover"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "board": {
      "type": "string",
      "enum": [
        "discover"
      ],
      "description": "卡片面:discover(发现页,缺省)"
    },
    "baseRevision": {
      "type": "integer",
      "minimum": 0,
      "description": "给了就做冲突检查;不给则无条件重置(可覆盖读不出来的坏库)"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "board": {
      "type": "string"
    },
    "surface": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "status": {
      "type": "string"
    },
    "persisted": {
      "type": "boolean"
    },
    "count": {
      "type": "integer"
    },
    "views": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "board",
    "surface",
    "revision",
    "status",
    "persisted",
    "count",
    "views"
  ],
  "additionalProperties": false
}
```

相关动作 [`home.cards.list`](#action-home-cards-list)

**home.cards.set · 调整卡片面**

`host` · `display` · `mutable` · `10000 ms`

结果展示页 `home`

调整卡片面(发现页/热榜)的卡片:改顺序、启停与跨度(带 baseRevision)

**调用示例**

```json
{
  "name": "home.cards.set",
  "args": {
    "board": "discover",
    "cards": {
      "market": {
        "enabled": true
      }
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "board": {
      "type": "string",
      "enum": [
        "discover"
      ],
      "description": "卡片面:discover(发现页,缺省)"
    },
    "baseRevision": {
      "type": "integer",
      "minimum": 0,
      "description": "上一次读到的 revision;给了就做冲突检查(不等于当前值回 stale-revision)"
    },
    "order": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "当前卡片集合（期望目录 + 已注册，含禁用卡）的完整 local 排列，各出现一次"
    },
    "cards": {
      "type": "object",
      "description": "按 local 补丁更新卡位，cardId 为完整卡片标识",
      "additionalProperties": {
        "type": "object",
        "properties": {
          "enabled": {
            "type": "boolean"
          },
          "span": {
            "type": "integer",
            "enum": [
              1,
              2
            ]
          },
          "cardId": {
            "type": "string"
          }
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "board": {
      "type": "string"
    },
    "surface": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "status": {
      "type": "string"
    },
    "persisted": {
      "type": "boolean"
    },
    "count": {
      "type": "integer"
    },
    "views": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "board",
    "surface",
    "revision",
    "status",
    "persisted",
    "count",
    "views"
  ],
  "additionalProperties": false
}
```

相关动作 [`home.cards.list`](#action-home-cards-list)

**world.focus · 把世界页定位到一个国家 / 指标 / 年份，并可选加入对比国家**

`host` · `display` · `pure` · `10000 ms`

**调用示例**

```json
{
  "name": "world.focus",
  "args": {
    "country": "CHN",
    "indicatorCode": "NY.GDP.MKTP.CD"
  }
}
```

```json
{
  "name": "world.focus",
  "args": {
    "country": "CHN",
    "compare": [
      "CHN",
      "USA"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "country": {
      "type": "string",
      "description": "国家 ISO3 / ISO2 或中英文名称，如 CHN / China / 中国"
    },
    "indicatorCode": {
      "type": "string",
      "description": "World Bank WDI 指标代码，如 NY.GDP.PCAP.CD；省略则保持当前指标"
    },
    "lens": {
      "type": "string",
      "enum": [
        "growth",
        "people",
        "health",
        "learning",
        "work",
        "food",
        "energy",
        "digital",
        "cities",
        "society"
      ],
      "description": "十个议题之一：growth / people / health / learning / work / food / energy / digital / cities / society"
    },
    "mode": {
      "type": "string",
      "enum": [
        "level",
        "change"
      ],
      "description": "level = 指标水平；change = 年度变化"
    },
    "year": {
      "type": "string",
      "description": "四位年份如 2024；latest 或不传 = 各国最新可用"
    },
    "compare": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "maxItems": 3,
      "description": "最多三个对比国家（ISO3 / ISO2 / 名称）；可与国家档案一起显示"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "focus": {
      "type": "object",
      "properties": {
        "country": {
          "type": "string"
        },
        "indicatorCode": {
          "type": "string"
        },
        "mode": {
          "type": "string"
        },
        "lens": {
          "type": "string"
        },
        "year": {
          "type": [
            "string",
            "null"
          ]
        },
        "compare": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [],
      "additionalProperties": false
    }
  },
  "required": [
    "focus"
  ],
  "additionalProperties": false
}
```

## 目录、行情与研究（21）

**data.list_catalogs · 列出市场目录的覆盖与状态**

`host` · `headless` · `pure` · `5000 ms`

列出市场目录的覆盖与状态（行数 / active / stale / 最近错误 / 下次刷新），回答「哪个市场有标的」

**调用示例**

```json
{
  "name": "data.list_catalogs",
  "args": {
    "venue": "tencent"
  }
}
```

```json
{
  "name": "data.list_catalogs",
  "args": {
    "assetClass": "etf",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "venue": {
      "type": "string",
      "maxLength": 32,
      "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
    },
    "venues": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 32,
        "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
      },
      "minItems": 1,
      "maxItems": 64,
      "description": "只搜这些 venue，与 venue 二选一，省略时搜索全部已注册目录"
    },
    "assetClass": {
      "type": "string",
      "enum": [
        "equity",
        "etf",
        "fund",
        "index",
        "bond",
        "convertible",
        "future",
        "option",
        "fx",
        "crypto",
        "macro",
        "prediction"
      ]
    },
    "assetClasses": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "equity",
          "etf",
          "fund",
          "index",
          "bond",
          "convertible",
          "future",
          "option",
          "fx",
          "crypto",
          "macro",
          "prediction"
        ]
      },
      "minItems": 1,
      "maxItems": 12,
      "description": "只搜这些品种，与 assetClass 二选一"
    },
    "market": {
      "type": "string",
      "maxLength": 64,
      "description": "规范市场键，如 stock、etf、spot、linear-usdt"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "available",
    "catalogs",
    "total"
  ],
  "description": "目录版本、可用性和分页后的市场目录摘要",
  "properties": {
    "available": {
      "type": "boolean",
      "description": "SQLite 索引是否已打开"
    },
    "revision": {
      "type": "integer"
    },
    "total": {
      "type": "integer",
      "description": "过滤后的 slot 数（截断前）"
    },
    "nextCursor": {
      "type": "string"
    },
    "catalogs": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "scheduler": {
      "type": "object",
      "description": "刷新队列：pending / active / 下次到期"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`。

相关动作 [`data.refresh_catalog`](#action-data-refresh_catalog)、[`data.search_instrument`](#action-data-search_instrument)

**data.list_subscriptions · 列出当前 Agent 在当前工作区的研究订阅**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.list_subscriptions",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [],
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "subscriptions"
  ],
  "properties": {
    "subscriptions": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "subscriptionId",
          "status"
        ],
        "properties": {
          "subscriptionId": {
            "type": "string",
            "minLength": 1
          },
          "status": {
            "enum": [
              "pending",
              "open"
            ]
          },
          "kind": {
            "type": "string",
            "minLength": 1
          },
          "instrument": {
            "type": "object"
          },
          "timeframe": {
            "type": "string",
            "minLength": 1
          },
          "alertId": {
            "type": "string",
            "minLength": 1
          },
          "sceneId": {
            "type": "string",
            "minLength": 1
          },
          "datasetId": {
            "type": "string",
            "minLength": 1
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`unknown-path`、`superseded`。

相关动作 [`data.subscribe`](#action-data-subscribe)、[`data.unsubscribe`](#action-data-unsubscribe)

**data.read_bars · 按标的、周期和可选时间范围读取 K 线**

`host` · `headless` · `pure` · `20000 ms`

**调用示例**

```json
{
  "name": "data.read_bars",
  "args": {
    "instrument": {
      "venue": "binance",
      "market": "spot",
      "ticker": "BTCUSDT"
    },
    "timeframe": "1h",
    "limit": 5
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "instrument",
    "timeframe"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "timeframe": {
      "type": "string",
      "description": "例如 1m、1h、1d、1M"
    },
    "from": {
      "type": "integer",
      "minimum": 0,
      "description": "起点，epoch 毫秒"
    },
    "to": {
      "type": "integer",
      "minimum": 0,
      "description": "终点，epoch 毫秒"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200,
      "default": 30
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "instrument",
    "bars",
    "stale"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "limit": {
      "type": "integer"
    },
    "asOf": {
      "type": "integer"
    },
    "stale": {
      "type": "boolean"
    },
    "timeframe": {
      "type": "string"
    },
    "truncated": {
      "type": "boolean"
    },
    "bars": {
      "type": "array",
      "description": "升序 OHLCV，time 为开盘时间（毫秒）",
      "items": {
        "type": "object",
        "required": [
          "time",
          "open",
          "high",
          "low",
          "close"
        ],
        "properties": {
          "time": {
            "type": "number"
          },
          "open": {
            "type": "number"
          },
          "high": {
            "type": "number"
          },
          "low": {
            "type": "number"
          },
          "close": {
            "type": "number"
          },
          "volume": {
            "type": "number"
          },
          "quoteVolume": {
            "type": "number"
          },
          "closeTime": {
            "type": "number"
          },
          "trades": {
            "type": "number"
          },
          "takerBuyVolume": {
            "type": "number"
          },
          "takerBuyQuoteVolume": {
            "type": "number"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`、`data-unavailable`、`superseded`、`timeout`。

相关动作 [`data.search_instrument`](#action-data-search_instrument)、[`data.view_instrument`](#action-data-view_instrument)

**data.read_dataset · 读取一次数据集，返回实际来源、时间和缓存状态**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.read_dataset",
  "args": {
    "datasetId": "dsh-invest:detail-news",
    "params": {
      "venue": "tencent",
      "ticker": "600519"
    },
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "datasetId": {
      "type": "string"
    },
    "params": {
      "type": "object",
      "additionalProperties": true,
      "description": "按资源定义填写查询参数，工作区由宿主绑定"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "fields": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "minItems": 1,
      "maxItems": 128,
      "description": "对象字段或数组行字段"
    }
  },
  "required": [
    "datasetId"
  ],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "datasetId",
    "data",
    "asOf",
    "cached",
    "stale",
    "degraded"
  ],
  "properties": {
    "datasetId": {
      "type": "string"
    },
    "version": {
      "type": "number"
    },
    "asOf": {
      "type": "integer",
      "description": "epoch ms"
    },
    "cached": {
      "type": "boolean"
    },
    "stale": {
      "type": "boolean"
    },
    "degraded": {
      "type": "boolean"
    },
    "floorMs": {
      "type": "number"
    },
    "error": {
      "type": "object"
    },
    "data": {
      "description": "按资源版本和 fields 投影的 JSON"
    },
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`superseded`。

相关动作 [`data.search_dataset`](#action-data-search_dataset)、[`data.view_dataset`](#action-data-view_dataset)

**data.read_orderbook · 读取公开盘口快照，买卖两侧分别限制档数**

`host` · `headless` · `pure` · `20000 ms`

**调用示例**

```json
{
  "name": "data.read_orderbook",
  "args": {
    "instrument": {
      "venue": "binance",
      "market": "spot",
      "ticker": "BTCUSDT"
    },
    "limit": 5
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "instrument"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100,
      "default": 20
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "instrument",
    "orderbook",
    "stale"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "limit": {
      "type": "integer"
    },
    "asOf": {
      "type": "integer"
    },
    "stale": {
      "type": "boolean"
    },
    "replay": {
      "type": "boolean"
    },
    "orderbook": {
      "type": "object",
      "required": [
        "bids",
        "asks",
        "marketClosed"
      ],
      "description": "买卖档从最优价开始，marketClosed 表示休市",
      "properties": {
        "bids": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "price",
              "volume"
            ],
            "properties": {
              "price": {
                "type": "number"
              },
              "volume": {
                "type": "number"
              }
            }
          }
        },
        "asks": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "price",
              "volume"
            ],
            "properties": {
              "price": {
                "type": "number"
              },
              "volume": {
                "type": "number"
              }
            }
          }
        },
        "marketClosed": {
          "type": "boolean"
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`、`data-unavailable`、`superseded`、`timeout`。

相关动作 [`data.search_instrument`](#action-data-search_instrument)、[`data.view_instrument`](#action-data-view_instrument)

**data.read_quotes · 批量读取最新价、涨跌和指定行情字段，列明缺失的标的和字段**

`host` · `headless` · `pure` · `20000 ms`

**调用示例**

```json
{
  "name": "data.read_quotes",
  "args": {
    "instruments": [
      {
        "venue": "binance",
        "market": "spot",
        "ticker": "BTCUSDT"
      }
    ],
    "fields": [
      "amount",
      "volume"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "instruments"
  ],
  "properties": {
    "instruments": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "venue",
          "market",
          "ticker"
        ],
        "description": "取自 data.search_instrument 的 rows[].instrument",
        "properties": {
          "venue": {
            "type": "string",
            "maxLength": 32,
            "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
          },
          "market": {
            "type": "string",
            "maxLength": 64,
            "description": "规范市场键，如 stock、etf、spot、linear-usdt"
          },
          "ticker": {
            "type": "string",
            "maxLength": 128,
            "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
          }
        }
      }
    },
    "fields": {
      "type": "array",
      "minItems": 1,
      "maxItems": 16,
      "items": {
        "type": "string"
      },
      "description": "额外字段 id，例如 volume、amount、turnover、vr、funding 或插件字段。默认含 volume、amount。"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "quotes",
    "missing"
  ],
  "properties": {
    "quotes": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "instrument",
          "missingFields"
        ],
        "properties": {
          "instrument": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "venue",
              "market",
              "ticker"
            ],
            "description": "取自 data.search_instrument 的 rows[].instrument",
            "properties": {
              "venue": {
                "type": "string",
                "maxLength": 32,
                "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
              },
              "market": {
                "type": "string",
                "maxLength": 64,
                "description": "规范市场键，如 stock、etf、spot、linear-usdt"
              },
              "ticker": {
                "type": "string",
                "maxLength": 128,
                "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
              }
            }
          },
          "price": {
            "type": "number",
            "description": "最新价"
          },
          "prevClose": {
            "type": "number",
            "description": "前收，字段 id 为 prev-close"
          },
          "pct": {
            "type": "number",
            "description": "涨跌幅，1.23 表示 +1.23%"
          },
          "chg": {
            "type": "number",
            "description": "涨跌额"
          },
          "open": {
            "type": "number"
          },
          "high": {
            "type": "number"
          },
          "low": {
            "type": "number"
          },
          "volume": {
            "type": "number"
          },
          "amount": {
            "type": "number"
          },
          "turnover": {
            "type": "number",
            "description": "换手率（%）"
          },
          "vr": {
            "type": "number",
            "description": "量比"
          },
          "funding": {
            "type": "number",
            "description": "资金费率（%）"
          },
          "cells": {
            "type": "object",
            "description": "指定的其他行情字段"
          },
          "missingFields": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "field",
                "reason"
              ],
              "properties": {
                "field": {
                  "type": "string"
                },
                "reason": {
                  "type": "string"
                },
                "next": {
                  "type": "object"
                }
              }
            }
          },
          "providerId": {
            "type": "string"
          },
          "asOf": {
            "type": "integer"
          },
          "fetchedAt": {
            "type": "integer"
          },
          "stale": {
            "type": "boolean"
          }
        }
      }
    },
    "missing": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "instrument",
          "reason"
        ],
        "properties": {
          "instrument": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "venue",
              "market",
              "ticker"
            ],
            "description": "取自 data.search_instrument 的 rows[].instrument",
            "properties": {
              "venue": {
                "type": "string",
                "maxLength": 32,
                "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
              },
              "market": {
                "type": "string",
                "maxLength": 64,
                "description": "规范市场键，如 stock、etf、spot、linear-usdt"
              },
              "ticker": {
                "type": "string",
                "maxLength": 128,
                "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
              }
            }
          },
          "reason": {
            "type": "string"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`、`data-unavailable`、`superseded`、`timeout`。

相关动作 [`data.search_instrument`](#action-data-search_instrument)、[`data.view_instrument`](#action-data-view_instrument)

**data.read_scene · 读取一次场景，返回实际来源、时间和缓存状态**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.read_scene",
  "args": {
    "sceneId": "detail:news",
    "params": {
      "venue": "tencent",
      "ticker": "600519"
    },
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "sceneId": {
      "type": "string"
    },
    "params": {
      "type": "object",
      "additionalProperties": true,
      "description": "按资源定义填写查询参数，工作区由宿主绑定"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "fields": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "minItems": 1,
      "maxItems": 128,
      "description": "对象字段或数组行字段"
    }
  },
  "required": [
    "sceneId"
  ],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "sceneId",
    "data",
    "asOf",
    "cached",
    "stale",
    "degraded"
  ],
  "properties": {
    "sceneId": {
      "type": "string"
    },
    "datasetId": {
      "type": "string"
    },
    "version": {
      "type": "number"
    },
    "asOf": {
      "type": "integer",
      "description": "epoch ms"
    },
    "cached": {
      "type": "boolean"
    },
    "stale": {
      "type": "boolean"
    },
    "degraded": {
      "type": "boolean"
    },
    "floorMs": {
      "type": "number"
    },
    "error": {
      "type": "object"
    },
    "data": {
      "description": "按资源版本和 fields 投影的 JSON"
    },
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`superseded`。

相关动作 [`data.search_scene`](#action-data-search_scene)、[`data.view_scene`](#action-data-view_scene)

**data.read_trades · 读取公开成交的首帧，单笔推送源只返回一笔**

`host` · `headless` · `pure` · `20000 ms`

**调用示例**

```json
{
  "name": "data.read_trades",
  "args": {
    "instrument": {
      "venue": "binance",
      "market": "spot",
      "ticker": "BTCUSDT"
    },
    "limit": 5
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "instrument"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100,
      "default": 20
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "instrument",
    "trades",
    "stale"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "limit": {
      "type": "integer"
    },
    "asOf": {
      "type": "integer"
    },
    "stale": {
      "type": "boolean"
    },
    "replay": {
      "type": "boolean"
    },
    "trades": {
      "type": "array",
      "description": "公开逐笔成交，timestamp 为毫秒",
      "items": {
        "type": "object",
        "required": [
          "price",
          "amount",
          "timestamp"
        ],
        "properties": {
          "id": {
            "type": "string"
          },
          "price": {
            "type": "number"
          },
          "amount": {
            "type": "number"
          },
          "timestamp": {
            "type": "number"
          },
          "side": {
            "enum": [
              "buy",
              "sell"
            ]
          },
          "contracts": {
            "type": "number"
          },
          "maxAmountShortfall": {
            "type": "number"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`、`data-unavailable`、`superseded`、`timeout`。

相关动作 [`data.search_instrument`](#action-data-search_instrument)、[`data.view_instrument`](#action-data-view_instrument)

**data.refresh_catalog · 显式刷新一个市场目录**

`host` · `headless` · `mutable` · `15000 ms`

显式刷新一个市场目录（venue + 可选市场/品种；force 忽略冷却）

**调用示例**

```json
{
  "name": "data.refresh_catalog",
  "args": {
    "venue": "tencent",
    "market": "etf"
  }
}
```

```json
{
  "name": "data.refresh_catalog",
  "args": {
    "venue": "binance",
    "market": "spot",
    "force": true
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "venue"
  ],
  "properties": {
    "venue": {
      "type": "string",
      "maxLength": 32,
      "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
    },
    "market": {
      "type": "string",
      "maxLength": 64,
      "description": "规范市场键，如 stock、etf、spot、linear-usdt"
    },
    "assetClass": {
      "type": "string",
      "enum": [
        "equity",
        "etf",
        "fund",
        "index",
        "bond",
        "convertible",
        "future",
        "option",
        "fx",
        "crypto",
        "macro",
        "prediction"
      ]
    },
    "force": {
      "type": "boolean",
      "description": "忽略到期时间与冷却，立刻排一次（缺省 false）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "accepted",
    "skipped"
  ],
  "description": "受理与被跳过的 slot；刷新在后台跑，进度用 data.list_catalogs 看",
  "properties": {
    "accepted": {
      "type": "array",
      "items": {
        "type": "object"
      },
      "description": "每项含 slot / venue / market"
    },
    "skipped": {
      "type": "array",
      "items": {
        "type": "object"
      },
      "description": "每项含 reason（unknown-slot / cooling-down …）"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`。

相关动作 [`data.list_catalogs`](#action-data-list_catalogs)、[`data.search_instrument`](#action-data-search_instrument)

**data.screen_instruments · 对当前目录快照跑一条只读 SQL**

`host` · `headless` · `pure` · `20000 ms`

对当前目录快照跑一条只读 SQL（筛选/排序/取前 N；表只有 screen_instrument）

**调用示例**

```json
{
  "name": "data.screen_instruments",
  "args": {
    "sql": "SELECT * FROM screen_instrument WHERE venue = 'tencent' AND asset_class = 'equity' AND (status IS NULL OR status <> 'delisted') ORDER BY turnover DESC LIMIT 20"
  }
}
```

```json
{
  "name": "data.screen_instruments",
  "args": {
    "sql": "SELECT * FROM screen_instrument WHERE asset_class = 'etf' AND market_cap > 0 ORDER BY market_cap DESC",
    "limit": 50
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "sql"
  ],
  "properties": {
    "sql": {
      "type": "string",
      "maxLength": 4000,
      "description": "单条 SELECT，只能引用 screen_instrument。列：venue, market, ticker, name, base, quote, asset_class, type, status, price, change_pct(百分数), turnover, volume, market_cap, float_market_cap, as_of(epoch ms)。结果必须含 venue、market 与 ticker；宿主强制 LIMIT。"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 2000,
      "description": "最多返回几行，缺省 100"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "rows",
    "truncated"
  ],
  "description": "只读 SQL 的结果行（含 instrument 和目录列）",
  "properties": {
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "instrument"
        ],
        "properties": {
          "instrument": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "venue",
              "market",
              "ticker"
            ],
            "description": "取自 data.search_instrument 的 rows[].instrument",
            "properties": {
              "venue": {
                "type": "string",
                "maxLength": 32,
                "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
              },
              "market": {
                "type": "string",
                "maxLength": 64,
                "description": "规范市场键，如 stock、etf、spot、linear-usdt"
              },
              "ticker": {
                "type": "string",
                "maxLength": 128,
                "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
              }
            }
          },
          "assetClass": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "underlyingType": {
            "type": "string"
          },
          "baseAsset": {
            "type": "string"
          },
          "contractType": {
            "type": "string"
          },
          "underlyingSubType": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "tradFi": {
            "type": "boolean"
          }
        },
        "additionalProperties": true,
        "description": "其余列由目录来源或 SQL 投影决定"
      }
    },
    "truncated": {
      "type": "boolean",
      "description": "结果超过本次 limit 时为 true"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`。

相关动作 [`data.list_catalogs`](#action-data-list_catalogs)、[`watchlist.dynamic.create`](#action-watchlist-dynamic-create)、[`data.view_instrument`](#action-data-view_instrument)

**data.search · 按关键词查标的、场景、数据集和金融动作，返回下一步调用**

`host` · `headless` · `pure`

按关键词查标的、场景、数据集和金融动作，返回下一步调用。venue/market 过滤标的，venue 提升相关数据源排序。

**调用示例**

```json
{
  "name": "data.search",
  "args": {
    "query": "永续 杠杆 资金费率"
  }
}
```

```json
{
  "name": "data.search",
  "args": {
    "query": "财经日历"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "query"
  ],
  "additionalProperties": false,
  "properties": {
    "query": {
      "type": "string",
      "description": "关键词或代码，多个关键词用空格隔开"
    },
    "types": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string",
        "enum": [
          "instrument",
          "scene",
          "dataset",
          "action"
        ]
      }
    },
    "venue": {
      "type": "string"
    },
    "market": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "cursor": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "query",
    "items",
    "total"
  ],
  "description": "items[].next 给出可直接调用的动作。标的候选最多 20 个，更多用 instrumentSearch 翻页。",
  "properties": {
    "query": {
      "type": "string"
    },
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "kind": {
            "type": "string",
            "enum": [
              "instrument",
              "scene",
              "dataset",
              "action"
            ]
          },
          "next": {
            "type": "object"
          },
          "instrument": {
            "type": "object"
          },
          "title": {
            "type": [
              "string",
              "object"
            ]
          },
          "name": {
            "type": "string"
          },
          "description": {
            "type": "object"
          },
          "plugin": {
            "type": "string"
          },
          "required": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "candidates": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "actionName": {
            "type": "string"
          },
          "datasetId": {
            "type": "string"
          },
          "sceneId": {
            "type": "string"
          }
        }
      }
    },
    "instrumentSearch": {
      "type": "object"
    },
    "hint": {
      "type": "string"
    }
  }
}
```

相关动作 [`data.search_instrument`](#action-data-search_instrument)、[`data.search_scene`](#action-data-search_scene)、[`data.search_dataset`](#action-data-search_dataset)、[`data.view_instrument`](#action-data-view_instrument)

**data.search_dataset · 按名称、来源或字段搜索数据集，留空列目录**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.search_dataset",
  "args": {
    "query": "资讯"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    }
  },
  "required": [],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "total"
  ],
  "properties": {
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "datasetId": {
            "type": "string"
          },
          "title": {
            "type": "object"
          },
          "description": {
            "type": "object"
          },
          "plugin": {
            "type": "string"
          },
          "kind": {
            "const": "dataset"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`superseded`。

相关动作 [`data.view_dataset`](#action-data-view_dataset)、[`data.read_dataset`](#action-data-read_dataset)

**data.search_instrument · 按名称、代码或事件搜索标的，支持按来源、市场、品种和合约标的类型筛选**

`host` · `headless` · `pure` · `10000 ms`

**调用示例**

```json
{
  "name": "data.search_instrument",
  "args": {
    "query": "茅台",
    "limit": 10
  }
}
```

```json
{
  "name": "data.search_instrument",
  "args": {
    "venue": "binance",
    "underlyingType": "EQUITY",
    "limit": 20
  }
}
```

```json
{
  "name": "data.search_instrument",
  "args": {
    "query": "BTC",
    "venues": [
      "binance"
    ],
    "assetClass": "crypto",
    "limit": 20
  }
}
```

```json
{
  "name": "data.search_instrument",
  "args": {
    "query": "",
    "venues": [
      "tencent"
    ],
    "assetClasses": [
      "etf"
    ],
    "market": "etf",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "query": {
      "type": "string",
      "maxLength": 200,
      "description": "关键词（代码 / 名称 / 事件标题）；留空 = 按市值→成交额→价格浏览，用来列一个市场的标的"
    },
    "venue": {
      "type": "string",
      "maxLength": 32,
      "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
    },
    "venues": {
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 32,
        "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
      },
      "minItems": 1,
      "maxItems": 64,
      "description": "只搜这些 venue，与 venue 二选一，省略时搜索全部已注册目录"
    },
    "assetClass": {
      "type": "string",
      "enum": [
        "equity",
        "etf",
        "fund",
        "index",
        "bond",
        "convertible",
        "future",
        "option",
        "fx",
        "crypto",
        "macro",
        "prediction"
      ]
    },
    "assetClasses": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "equity",
          "etf",
          "fund",
          "index",
          "bond",
          "convertible",
          "future",
          "option",
          "fx",
          "crypto",
          "macro",
          "prediction"
        ]
      },
      "minItems": 1,
      "maxItems": 12,
      "description": "只搜这些品种，与 assetClass 二选一"
    },
    "underlyingType": {
      "type": "string",
      "description": "按来源提供的合约标的类型筛选，如 EQUITY。返回 underlyingTypes 列出该市场的其他类别，各地区股票可能单独分类。须指定单个 venue，不与 assetClass 或 assetClasses 合用。"
    },
    "market": {
      "type": "string",
      "maxLength": 64,
      "description": "规范市场键，如 stock、etf、spot、linear-usdt"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200,
      "description": "本次最多几行，缺省 20"
    },
    "cursor": {
      "type": "string",
      "maxLength": 4096,
      "description": "翻页游标：上一次返回的 nextCursor"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "query",
    "rows",
    "total"
  ],
  "description": "将 rows[].instrument 传给 data.view_instrument，用 nextCursor 翻页。合约清单可包含 underlyingType、baseAsset 和 contractType。",
  "properties": {
    "query": {
      "type": "string"
    },
    "underlyingTypes": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "instrument"
        ],
        "properties": {
          "instrument": {
            "type": "object",
            "additionalProperties": false,
            "required": [
              "venue",
              "market",
              "ticker"
            ],
            "description": "取自 data.search_instrument 的 rows[].instrument",
            "properties": {
              "venue": {
                "type": "string",
                "maxLength": 32,
                "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
              },
              "market": {
                "type": "string",
                "maxLength": 64,
                "description": "规范市场键，如 stock、etf、spot、linear-usdt"
              },
              "ticker": {
                "type": "string",
                "maxLength": 128,
                "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
              }
            }
          },
          "assetClass": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "underlyingType": {
            "type": "string"
          },
          "baseAsset": {
            "type": "string"
          },
          "contractType": {
            "type": "string"
          },
          "underlyingSubType": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "tradFi": {
            "type": "boolean"
          }
        },
        "additionalProperties": true,
        "description": "其余列由目录来源或 SQL 投影决定"
      }
    },
    "total": {
      "type": "integer"
    },
    "limit": {
      "type": "integer"
    },
    "revision": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    },
    "staleSlots": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "asOf": {
      "type": "integer",
      "description": "这批行的上游时刻（epoch ms）"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-implemented`、`data-unavailable`、`superseded`。

相关动作 [`data.view_instrument`](#action-data-view_instrument)、[`data.list_catalogs`](#action-data-list_catalogs)、[`watchlist.add`](#action-watchlist-add)

**data.search_scene · 按名称、来源或字段搜索场景，留空列目录**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.search_scene",
  "args": {
    "query": "资讯"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    }
  },
  "required": [],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "total"
  ],
  "properties": {
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sceneId": {
            "type": "string"
          },
          "title": {
            "type": "object"
          },
          "candidates": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "kind": {
            "const": "scene"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`superseded`。

相关动作 [`data.view_scene`](#action-data-view_scene)、[`data.read_scene`](#action-data-read_scene)

**data.subscribe · 当前 Agent 临时订阅研究数据**

`host` · `headless` · `mutable`

当前 Agent 临时订阅研究数据。交易、账户、执行信号请优先用 executor.subscribe，传 executorSessionId 和订阅条件

**调用示例**

```json
{
  "name": "data.subscribe",
  "args": {
    "kind": "bars",
    "instrument": {
      "venue": "binance",
      "market": "spot",
      "ticker": "BTCUSDT"
    },
    "timeframe": "1m"
  }
}
```

```json
{
  "name": "data.subscribe",
  "args": {
    "kind": "alerts"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [],
  "description": "选择 datasetId、sceneId 或 kind 之一。K 线只推收线，行情和普通数据集、场景每分钟合计最多通知一次。",
  "oneOf": [
    {
      "required": [
        "datasetId"
      ]
    },
    {
      "required": [
        "sceneId"
      ]
    },
    {
      "required": [
        "kind"
      ]
    }
  ],
  "properties": {
    "datasetId": {
      "type": "string",
      "minLength": 1,
      "description": "取自 data.search_dataset"
    },
    "sceneId": {
      "type": "string",
      "minLength": 1,
      "description": "取自 data.search_scene"
    },
    "params": {
      "type": "object",
      "additionalProperties": true,
      "description": "仅普通数据集或场景，按资源定义填写，工作区与会话由宿主绑定"
    },
    "kind": {
      "type": "string",
      "enum": [
        "bars",
        "alerts"
      ],
      "description": "bars 必填 instrument、timeframe，alerts 可选 alertId"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "timeframe": {
      "type": "string",
      "minLength": 1,
      "description": "K 线周期，例如 1m、1h、1d"
    },
    "alertId": {
      "type": "string",
      "minLength": 1
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "subscriptionId",
    "status"
  ],
  "properties": {
    "subscriptionId": {
      "type": "string",
      "minLength": 1
    },
    "status": {
      "const": "open"
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`unknown-path`、`superseded`。

相关动作 [`data.list_subscriptions`](#action-data-list_subscriptions)、[`data.unsubscribe`](#action-data-unsubscribe)、[`executor.subscribe`](#action-executor-subscribe)

**data.unsubscribe · 退订当前 Agent 的研究订阅**

`host` · `headless` · `mutable`

退订当前 Agent 的研究订阅。执行会话请用 executor.unsubscribe

**调用示例**

```json
{
  "name": "data.unsubscribe",
  "args": {
    "subscriptionId": "data_1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "subscriptionId"
  ],
  "properties": {
    "subscriptionId": {
      "type": "string",
      "minLength": 1
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "subscriptionId",
    "status"
  ],
  "properties": {
    "subscriptionId": {
      "type": "string",
      "minLength": 1
    },
    "status": {
      "const": "closed"
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`unknown-path`、`superseded`。

相关动作 [`data.list_subscriptions`](#action-data-list_subscriptions)、[`data.subscribe`](#action-data-subscribe)

**data.view_dataset · 查看数据集定义、参数和来源**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.view_dataset",
  "args": {
    "datasetId": "dsh-invest:detail-news"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "datasetId": {
      "type": "string"
    }
  },
  "required": [
    "datasetId"
  ],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "datasetId",
    "version",
    "title"
  ],
  "properties": {
    "datasetId": {
      "type": "string"
    },
    "title": {
      "type": "object"
    },
    "description": {
      "type": "object"
    },
    "plugin": {
      "type": "string"
    },
    "version": {
      "type": "number"
    },
    "minIntervalMs": {
      "type": "number"
    },
    "schema": {
      "description": "当前版本的结构，未声明时为 opaque"
    },
    "params": {
      "type": "object"
    },
    "versions": {
      "type": "array",
      "items": {
        "type": "number"
      }
    },
    "fields": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "delivery": {
      "type": "string"
    },
    "control": {
      "type": "boolean"
    },
    "hasSubscribe": {
      "type": "boolean"
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`superseded`。

相关动作 [`data.search_dataset`](#action-data-search_dataset)、[`data.read_dataset`](#action-data-read_dataset)

**data.view_instrument · 标的档案与可用分区**

`host` · `headless` · `pure` · `60000 ms`

标的档案与可用分区。按需查跨市场候选、同事件选项、公司、新闻、公告、研报、主题、财务、合约规格、杠杆档位、保证金和资金费率

**调用示例**

```json
{
  "name": "data.view_instrument",
  "args": {
    "instrument": {
      "venue": "tencent",
      "ticker": "600519",
      "market": "stock"
    },
    "sections": [
      "identity",
      "alternatives",
      "profile",
      "news",
      "reports"
    ]
  }
}
```

```json
{
  "name": "data.view_instrument",
  "args": {
    "instrument": {
      "venue": "binance",
      "market": "linear-usdt",
      "ticker": "TSLA/USDT:USDT"
    },
    "sections": [
      "underlying",
      "specification",
      "leverage",
      "funding",
      "margin"
    ],
    "notional": 5000,
    "leverage": 25
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "oneOf": [
    {
      "required": [
        "instrument"
      ]
    },
    {
      "required": [
        "instruments"
      ]
    }
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "instruments": {
      "type": "array",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "venue",
          "market",
          "ticker"
        ],
        "description": "取自 data.search_instrument 的 rows[].instrument",
        "properties": {
          "venue": {
            "type": "string",
            "maxLength": 32,
            "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
          },
          "market": {
            "type": "string",
            "maxLength": 64,
            "description": "规范市场键，如 stock、etf、spot、linear-usdt"
          },
          "ticker": {
            "type": "string",
            "maxLength": 128,
            "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
          }
        }
      },
      "minItems": 1,
      "maxItems": 20
    },
    "sections": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "identity",
          "alternatives",
          "outcomes",
          "news",
          "profile",
          "announcements",
          "quote",
          "underlying",
          "specification",
          "leverage",
          "funding",
          "margin",
          "industry",
          "themes",
          "reports",
          "financials",
          "valuation",
          "events",
          "related",
          "datasets",
          "scenes"
        ]
      },
      "minItems": 1,
      "maxItems": 21,
      "description": "缺省仅查 identity 和可用能力。alternatives 按名称与类型匹配其他场所的候选，outcomes 列出预测市场同一事件的选项。合约按需读取 underlying/specification/leverage/funding/margin；参考费率与已结算费率分开。"
    },
    "notional": {
      "type": "number",
      "minimum": 0,
      "description": "标的计价币名义金额，选择适用杠杆档位和保证金"
    },
    "leverage": {
      "type": "integer",
      "minimum": 1,
      "description": "测算保证金时指定杠杆倍数"
    },
    "side": {
      "type": "string",
      "enum": [
        "buy",
        "sell"
      ]
    },
    "locale": {
      "type": "string",
      "enum": [
        "zh",
        "en"
      ]
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 50
    },
    "cursor": {
      "type": "string"
    },
    "fields": {
      "type": "array",
      "minItems": 1,
      "maxItems": 1,
      "items": {
        "type": "string",
        "enum": [
          "summary"
        ]
      },
      "description": "新闻和公告按需返回摘要"
    },
    "profileSectionIds": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "minItems": 1,
      "maxItems": 32,
      "description": "profile 的段落 id，省略则返回目录"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "description": "单个标的返回分区，批量返回 items。缺失分区不表示零值。",
  "anyOf": [
    {
      "type": "object",
      "required": [
        "instrument",
        "sections",
        "availableSections",
        "providers"
      ],
      "properties": {
        "instrument": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "venue",
            "market",
            "ticker"
          ],
          "description": "取自 data.search_instrument 的 rows[].instrument",
          "properties": {
            "venue": {
              "type": "string",
              "maxLength": 32,
              "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
            },
            "market": {
              "type": "string",
              "maxLength": 64,
              "description": "规范市场键，如 stock、etf、spot、linear-usdt"
            },
            "ticker": {
              "type": "string",
              "maxLength": 128,
              "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
            }
          }
        },
        "sections": {
          "type": "object"
        },
        "availableSections": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "providers": {
          "type": "array",
          "items": {
            "type": "object"
          }
        }
      }
    },
    {
      "type": "object",
      "required": [
        "items"
      ],
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "instrument",
              "sections",
              "availableSections",
              "providers"
            ],
            "properties": {
              "instrument": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "venue",
                  "market",
                  "ticker"
                ],
                "description": "取自 data.search_instrument 的 rows[].instrument",
                "properties": {
                  "venue": {
                    "type": "string",
                    "maxLength": 32,
                    "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
                  },
                  "market": {
                    "type": "string",
                    "maxLength": 64,
                    "description": "规范市场键，如 stock、etf、spot、linear-usdt"
                  },
                  "ticker": {
                    "type": "string",
                    "maxLength": 128,
                    "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
                  }
                }
              },
              "sections": {
                "type": "object"
              },
              "availableSections": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "providers": {
                "type": "array",
                "items": {
                  "type": "object"
                }
              }
            }
          }
        }
      }
    }
  ]
}
```

相关动作 [`data.search_instrument`](#action-data-search_instrument)、[`data.read_quotes`](#action-data-read_quotes)、[`data.view_scene`](#action-data-view_scene)、[`data.view_dataset`](#action-data-view_dataset)、[`executor.read_account`](#action-executor-read_account)

**data.view_scene · 查看场景定义、参数和来源**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "data.view_scene",
  "args": {
    "sceneId": "detail:news"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "sceneId": {
      "type": "string"
    },
    "params": {
      "type": "object",
      "additionalProperties": true,
      "description": "按资源定义填写查询参数，工作区由宿主绑定"
    }
  },
  "required": [
    "sceneId"
  ],
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "sceneId",
    "version",
    "title"
  ],
  "properties": {
    "sceneId": {
      "type": "string"
    },
    "title": {
      "type": "object"
    },
    "candidates": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "version": {
      "type": "number"
    },
    "minIntervalMs": {
      "type": "number"
    },
    "nextDatasetId": {
      "type": [
        "string",
        "null"
      ]
    },
    "push": {
      "type": "boolean"
    },
    "configured": {
      "type": [
        "boolean",
        "null"
      ]
    },
    "reason": {
      "type": "string"
    },
    "pinnedDatasetId": {
      "type": [
        "string",
        "null"
      ]
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`superseded`。

相关动作 [`data.search_scene`](#action-data-search_scene)、[`data.read_scene`](#action-data-read_scene)

**research.eastmoney.download_pdf · 下载东财研报 PDF 到工作区**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "research.eastmoney.download_pdf",
  "args": {
    "infoCode": "AP202601010000000001"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "infoCode": {
      "type": "string",
      "description": "研报条目的 id（个股/行业研报 dataset 的 items[].id）"
    },
    "url": {
      "type": "string",
      "description": "完整 PDF 地址；只接受 pdf.dfcfw.com（与 infoCode 二选一）"
    },
    "outputDir": {
      "type": "string",
      "description": "相对工作区的目录，缺省 .dsh/invest/reports"
    }
  },
  "required": []
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "file": {
      "type": "string"
    },
    "bytes": {
      "type": "integer"
    },
    "url": {
      "type": "string"
    },
    "infoCode": {
      "type": "string"
    }
  },
  "required": [
    "file",
    "bytes"
  ],
  "additionalProperties": false
}
```

**research.finnhub.download_filing · 下载 Finnhub 全球公告原文到工作区**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "research.finnhub.download_filing",
  "args": {
    "documentId": "filing_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "documentId": {
      "type": "string",
      "description": "公告文档 id（全球公告搜索结果的 documents[].documentId）"
    },
    "outputDir": {
      "type": "string",
      "description": "相对工作区的目录，缺省 .dsh/invest/filings"
    }
  },
  "required": [
    "documentId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "path": {
      "type": "string"
    },
    "bytes": {
      "type": "integer"
    }
  },
  "required": [
    "path",
    "bytes"
  ],
  "additionalProperties": false
}
```

## 标的详情（8）

**detail.chart.get_state · 读详情页当前图表的 VelaWorkspace 状态**

`client` · `render` · `pure` · `10000 ms`

读详情页当前图表的 VelaWorkspace 状态(指标/画线/图表设置/可视窗口)

**调用示例**

```json
{
  "name": "detail.chart.get_state",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "state": {
      "type": "object"
    }
  },
  "required": [
    "state"
  ],
  "additionalProperties": false
}
```

**detail.chart.screenshot · 截取详情页当前 K 线**

`client` · `render` · `pure` · `20000 ms`

截取详情页当前 K 线(PNG,供 agent 查看)

**调用示例**

```json
{
  "name": "detail.chart.screenshot",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "dataUrl": {
      "type": "string"
    }
  },
  "required": [
    "dataUrl"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `client-unavailable`。

相关动作 [`detail.open`](#action-detail-open)

**detail.chart.set_instrument · 切换详情页的标的**

`client` · `render` · `mutable` · `20000 ms`

切换详情页的标的;详情页/自选跟随选中

**调用示例**

```json
{
  "name": "detail.chart.set_instrument",
  "args": {
    "instrument": {
      "venue": "tencent",
      "market": "stock",
      "ticker": "600519"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "instrument"
  ],
  "properties": {
    "instrument": {
      "type": "object",
      "required": [
        "venue",
        "ticker"
      ],
      "properties": {
        "venue": {
          "type": "string",
          "description": "场所 id,例如 binance / tencent"
        },
        "ticker": {
          "type": "string",
          "description": "源侧 ticker,例如 BTCUSDT / 000002"
        },
        "market": {
          "type": "string",
          "description": "规范市场键,例如 spot / linear-usdt / stock"
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "instrument": {
      "type": "object"
    },
    "timeframe": {
      "type": "string"
    }
  },
  "required": [
    "instrument",
    "timeframe"
  ],
  "additionalProperties": false
}
```

**detail.chart.set_timeframe · 切换详情页当前 K 线的周期**

`client` · `render` · `mutable` · `30000 ms`

切换详情页当前 K 线的周期;状态会写回详情图表数据库

**调用示例**

```json
{
  "name": "detail.chart.set_timeframe",
  "args": {
    "timeframe": "1d"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "timeframe"
  ],
  "properties": {
    "timeframe": {
      "type": "string",
      "description": "Vela 周期写法,如 15 / 60 / 240 / D / W"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "timeframe": {
      "type": "string"
    },
    "state": {
      "type": "object"
    }
  },
  "required": [
    "timeframe",
    "state"
  ],
  "additionalProperties": false
}
```

**detail.close · 关闭标的详情浮层**

`client` · `render` · `mutable` · `10000 ms`

关闭标的详情浮层（实例常驻，不销毁）

**调用示例**

```json
{
  "name": "detail.close",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "open": {
      "type": "boolean"
    }
  },
  "required": [
    "open"
  ],
  "additionalProperties": false
}
```

相关动作 [`detail.open`](#action-detail-open)

**detail.open · 打开标的详情**

`client` · `render` · `mutable` · `20000 ms`

打开标的详情（全局浮层）；无参时恢复最后一只标的

**调用示例**

```json
{
  "name": "detail.open",
  "args": {
    "instrument": {
      "venue": "tencent",
      "market": "stock",
      "ticker": "600519"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "instrument": {
      "type": "object",
      "required": [
        "ticker"
      ],
      "properties": {
        "venue": {
          "type": "string",
          "description": "行情 venue，已知时提供"
        },
        "ticker": {
          "type": "string",
          "description": "源侧 ticker（结构化身份，必填）"
        },
        "market": {
          "type": "string",
          "description": "规范市场键（结构化身份，可选）"
        }
      }
    },
    "templateId": {
      "type": "string",
      "description": "显式模板 id（可选）"
    },
    "tabId": {
      "type": "string",
      "description": "初始 tab id（可选）"
    },
    "name": {
      "type": "string"
    },
    "code": {
      "type": "string"
    },
    "assetClass": {
      "type": "string"
    },
    "providerId": {
      "type": "string",
      "description": "provider id（可选，裸 ticker 时帮助消歧）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "instanceId": {
      "type": "string"
    },
    "templateId": {
      "type": "string"
    }
  },
  "required": [
    "ok",
    "instanceId",
    "templateId"
  ],
  "additionalProperties": false
}
```

相关动作 [`data.view_instrument`](#action-data-view_instrument)

**detail.set_tab · 切换当前/聚焦详情实例的活动 tab**

`client` · `render` · `mutable` · `10000 ms`

**调用示例**

```json
{
  "name": "detail.set_tab",
  "args": {
    "tabId": "chart"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "tabId"
  ],
  "properties": {
    "tabId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "tabId": {
      "type": "string"
    }
  },
  "required": [
    "tabId"
  ],
  "additionalProperties": false
}
```

**detail.state · 读当前/聚焦详情实例的快照与图表状态**

`client` · `render` · `pure` · `10000 ms`

**调用示例**

```json
{
  "name": "detail.state",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "snapshot": {
      "type": "object"
    },
    "chartState": {
      "type": [
        "object",
        "null"
      ]
    }
  },
  "required": [
    "snapshot",
    "chartState"
  ],
  "additionalProperties": false
}
```

相关动作 [`detail.open`](#action-detail-open)

## 数据下载（16）

**download.compact · 压实 tail/合并 part**

`host` · `display` · `mutable` · `60000 ms`

结果展示页 `downloads`

压实 tail/合并 part（一轮）

**调用示例**

```json
{
  "name": "download.compact",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "readOnly": {
      "type": "boolean"
    },
    "writerPid": {
      "type": [
        "integer",
        "null"
      ]
    },
    "revision": {
      "type": "integer"
    },
    "generatedAt": {
      "type": "number"
    },
    "compacted": {
      "type": "integer"
    },
    "merged": {
      "type": "integer"
    }
  },
  "required": [
    "compacted",
    "merged"
  ],
  "additionalProperties": false,
  "description": "压缩后状态"
}
```

相关动作 [`download.storage`](#action-download-storage)

**download.create · 创建静态/最新/订阅下载**

`host` · `display` · `mutable` · `30000 ms`

结果展示页 `downloads`

创建静态/最新/订阅下载（requestId 幂等）

**调用示例**

```json
{
  "name": "download.create",
  "args": {
    "venue": "binance",
    "market": "linear-usdt",
    "mode": "static",
    "tickers": [
      "BTCUSDT"
    ],
    "timeframes": [
      "1h"
    ],
    "from": "2026-01-01",
    "to": "2026-01-02"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "venue",
    "market",
    "mode",
    "from"
  ],
  "properties": {
    "venue": {
      "type": "string",
      "description": "交易所/数据源 venue，例如 binance"
    },
    "market": {
      "type": "string",
      "description": "市场类型，例如 linear-usdt / stock / etf"
    },
    "mode": {
      "type": "string",
      "enum": [
        "static",
        "latest",
        "follow"
      ]
    },
    "tickers": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "selector": {
      "type": "object",
      "required": [
        "kind"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "list",
            "all",
            "rank"
          ]
        },
        "tickers": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "string"
          }
        },
        "rank": {
          "type": "integer",
          "minimum": 1
        },
        "order": {
          "type": "string",
          "enum": [
            "volume",
            "ticker"
          ]
        }
      }
    },
    "kinds": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "timeframes": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "from": {
      "type": [
        "integer",
        "string"
      ],
      "description": "epoch ms 或 ISO-8601"
    },
    "to": {
      "type": [
        "integer",
        "string"
      ],
      "description": "static 必填；latest/follow 禁止"
    },
    "requestId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "created": {
      "type": "boolean"
    },
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    },
    "truncated": {
      "type": "boolean"
    }
  },
  "required": [
    "created",
    "intent"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `bad-args`、`read-only`。

相关动作 [`download.wait`](#action-download-wait)、[`download.status`](#action-download-status)、[`download.series`](#action-download-series)

**download.delete · 删下载 Intent**

`host` · `display` · `mutable` · `10000 ms`

结果展示页 `downloads`

删下载 Intent（保留已下载文件）

**调用示例**

```json
{
  "name": "download.delete",
  "args": {
    "intentId": "intent_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "intentId": {
      "type": "string"
    },
    "deleted": {
      "type": "boolean"
    }
  },
  "required": [
    "intentId",
    "deleted"
  ],
  "additionalProperties": false
}
```

相关动作 [`download.list`](#action-download-list)

**download.extend · 延长静态下载，或改 latest/follow 的 kinds/timeframes**

`host` · `display` · `mutable` · `30000 ms`

结果展示页 `downloads`

**调用示例**

```json
{
  "name": "download.extend",
  "args": {
    "intentId": "intent_demo",
    "to": "2026-02-01"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    },
    "to": {
      "type": [
        "integer",
        "string"
      ]
    },
    "kinds": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "timeframes": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "requestId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "previousIntentId": {
      "type": "string"
    },
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "previousIntentId",
    "intent"
  ],
  "additionalProperties": false
}
```

相关动作 [`download.wait`](#action-download-wait)

**download.instruments · 搜索/翻页一个市场的标的**

`host` · `headless` · `pure` · `15000 ms`

**调用示例**

```json
{
  "name": "download.instruments",
  "args": {
    "venue": "tencent",
    "market": "stock",
    "query": "600519"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "venue",
    "market"
  ],
  "properties": {
    "venue": {
      "type": "string",
      "description": "交易所/数据源 venue，例如 binance"
    },
    "market": {
      "type": "string",
      "description": "市场类型，例如 linear-usdt / stock / etf"
    },
    "query": {
      "type": "string",
      "description": "子串搜索，大小写不敏感"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "cursor": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "readOnly": {
      "type": "boolean"
    },
    "writerPid": {
      "type": [
        "integer",
        "null"
      ]
    },
    "revision": {
      "type": "integer"
    },
    "generatedAt": {
      "type": "number"
    },
    "tickers": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "order": {
      "type": "string"
    },
    "nextCursor": {
      "type": [
        "string",
        "null"
      ]
    },
    "total": {
      "type": "integer"
    }
  },
  "required": [
    "tickers",
    "total",
    "order"
  ],
  "additionalProperties": false
}
```

相关动作 [`download.create`](#action-download-create)

**download.list · 列出下载 Intent**

`host` · `headless` · `pure` · `10000 ms`

列出下载 Intent(默认摘要行、游标分页;detail:"full" 才展开 target/selector)

**调用示例**

```json
{
  "name": "download.list",
  "args": {
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "state": {
      "type": "string",
      "description": "queued / running / done / failed / paused 等"
    },
    "venue": {
      "type": "string",
      "description": "交易所/数据源 venue，例如 binance"
    },
    "market": {
      "type": "string",
      "description": "市场类型，例如 linear-usdt / stock / etf"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100,
      "description": "每页条数,默认 20"
    },
    "cursor": {
      "type": "string",
      "description": "上一次返回的 nextCursor"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 带 target/selector/lastAttempt 的完整行"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "total": {
      "type": "integer"
    },
    "stateCounts": {
      "type": "object"
    },
    "intents": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "requestId": {
            "type": "string"
          },
          "target": {
            "type": "object"
          },
          "selector": {
            "type": "object"
          },
          "kinds": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "timeframes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "createdAt": {
            "type": "number"
          },
          "startedAt": {
            "type": "number"
          },
          "finishedAt": {
            "type": "number"
          },
          "detail": {
            "type": "string"
          },
          "lastAttempt": {
            "type": "object"
          },
          "degraded": {
            "type": "boolean"
          },
          "revision": {
            "type": "integer"
          },
          "intentId": {
            "type": "string"
          },
          "state": {
            "type": "string"
          },
          "venue": {
            "type": "string"
          },
          "market": {
            "type": "string"
          },
          "seriesTotal": {
            "type": "integer"
          },
          "seriesDone": {
            "type": "integer"
          },
          "coveragePct": {
            "type": "number"
          }
        },
        "required": [
          "intentId",
          "state",
          "venue",
          "market"
        ],
        "additionalProperties": false
      }
    },
    "nextCursor": {
      "type": [
        "string",
        "null"
      ]
    }
  },
  "required": [
    "total",
    "stateCounts",
    "intents",
    "nextCursor"
  ],
  "additionalProperties": false,
  "description": "Intent 摘要行 + total/stateCounts + nextCursor;detail:\"full\" 带 target/selector"
}
```

相关动作 [`download.status`](#action-download-status)

**download.markets · 列出可下载的市场、能力、标的数与健康**

`host` · `headless` · `pure` · `5000 ms`

**调用示例**

```json
{
  "name": "download.markets",
  "args": {
    "venue": "tencent"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "venue": {
      "type": "string",
      "description": "交易所/数据源 venue，例如 binance"
    },
    "market": {
      "type": "string",
      "description": "市场类型，例如 linear-usdt / stock / etf"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "markets": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "markets"
  ],
  "additionalProperties": false
}
```

相关动作 [`download.instruments`](#action-download-instruments)

**download.pause · pause 一条下载 Intent**

`host` · `display` · `mutable` · `10000 ms`

结果展示页 `downloads`

**调用示例**

```json
{
  "name": "download.pause",
  "args": {
    "intentId": "intent_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "intent"
  ],
  "additionalProperties": false
}
```

**download.progress · 单条下载的进度估算**

`host` · `headless` · `pure` · `5000 ms`

单条下载的进度估算（按序列水位，不解析覆盖段）

**调用示例**

```json
{
  "name": "download.progress",
  "args": {
    "intentId": "intent_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "intentId": {
      "type": "string"
    },
    "state": {
      "type": "string"
    },
    "seriesTotal": {
      "type": "integer"
    },
    "seriesDone": {
      "type": "integer"
    },
    "coveragePct": {
      "type": "integer"
    },
    "attemptsPerMinute": {
      "type": "number"
    },
    "note": {
      "type": "string"
    }
  },
  "required": [
    "intentId",
    "state",
    "seriesTotal",
    "seriesDone",
    "coveragePct"
  ],
  "additionalProperties": false,
  "description": "进度与预计剩余"
}
```

相关动作 [`download.status`](#action-download-status)

**download.reindex · 补覆盖索引**

`host` · `display` · `mutable` · `30000 ms`

结果展示页 `downloads`

补覆盖索引（有界批次）

**调用示例**

```json
{
  "name": "download.reindex",
  "args": {
    "seriesId": "series_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "seriesId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "readOnly": {
      "type": "boolean"
    },
    "writerPid": {
      "type": [
        "integer",
        "null"
      ]
    },
    "revision": {
      "type": "integer"
    },
    "generatedAt": {
      "type": "number"
    },
    "reindexed": {
      "type": "integer"
    },
    "done": {
      "type": "boolean"
    },
    "remaining": {
      "type": "integer"
    },
    "failed": {
      "type": "integer"
    }
  },
  "required": [
    "reindexed",
    "done"
  ],
  "additionalProperties": false
}
```

相关动作 [`download.status`](#action-download-status)

**download.resume · resume 一条下载 Intent**

`host` · `display` · `mutable` · `10000 ms`

结果展示页 `downloads`

**调用示例**

```json
{
  "name": "download.resume",
  "args": {
    "intentId": "intent_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "intent"
  ],
  "additionalProperties": false
}
```

**download.retry · retry 一条下载 Intent**

`host` · `display` · `mutable` · `10000 ms`

结果展示页 `downloads`

**调用示例**

```json
{
  "name": "download.retry",
  "args": {
    "intentId": "intent_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "intent"
  ],
  "additionalProperties": false
}
```

**download.series · 单条下载的序列行**

`host` · `headless` · `pure` · `10000 ms`

单条下载的序列行（覆盖段分页）

**调用示例**

```json
{
  "name": "download.series",
  "args": {
    "intentId": "intent_demo",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    },
    "cursor": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "nextCursor": {
      "type": [
        "string",
        "null"
      ]
    },
    "truncated": {
      "type": "boolean"
    }
  },
  "required": [
    "items",
    "nextCursor",
    "truncated"
  ],
  "additionalProperties": false,
  "description": "已落盘的序列与分页"
}
```

相关动作 [`chart.read_bars`](#action-chart-read_bars)

**download.status · 单条下载的状态、序列覆盖分页与最近一次失败**

`host` · `headless` · `pure` · `10000 ms`

**调用示例**

```json
{
  "name": "download.status",
  "args": {
    "intentId": "intent_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    },
    "seriesLimit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    },
    "series": {
      "type": "object",
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "nextCursor": {
          "type": [
            "string",
            "null"
          ]
        },
        "truncated": {
          "type": "boolean"
        }
      },
      "required": [
        "items",
        "nextCursor",
        "truncated"
      ],
      "additionalProperties": false
    },
    "lastAttempt": {
      "type": [
        "object",
        "null"
      ]
    }
  },
  "required": [
    "intent",
    "series",
    "lastAttempt"
  ],
  "additionalProperties": false,
  "description": "单个 intent 的状态与进度"
}
```

相关动作 [`download.wait`](#action-download-wait)、[`download.pause`](#action-download-pause)

**download.storage · 行情湖存储占用、按市场与压实候选**

`host` · `headless` · `pure` · `5000 ms`

**调用示例**

```json
{
  "name": "download.storage",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "readOnly": {
      "type": "boolean"
    },
    "writerPid": {
      "type": [
        "integer",
        "null"
      ]
    },
    "revision": {
      "type": "integer"
    },
    "generatedAt": {
      "type": "number"
    },
    "bytes": {
      "type": "object"
    },
    "markets": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "compaction": {
      "type": "object"
    },
    "cache": {
      "type": "object"
    },
    "series": {
      "type": "object"
    },
    "freeBytes": {
      "type": [
        "number",
        "null"
      ]
    }
  },
  "required": [
    "bytes",
    "markets",
    "cache"
  ],
  "additionalProperties": false,
  "description": "占用与配额"
}
```

相关动作 [`download.list`](#action-download-list)

**download.wait · 短轮询直到 Intent 达到目标状态**

`host` · `headless` · `pure` · `30000 ms`

短轮询直到 Intent 达到目标状态（超时返回 reached:false）

**调用示例**

```json
{
  "name": "download.wait",
  "args": {
    "intentId": "intent_demo",
    "timeoutMs": 3000
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "intentId"
  ],
  "properties": {
    "intentId": {
      "type": "string",
      "description": "Intent id（download.create/list/status 返回）"
    },
    "until": {
      "type": "string",
      "enum": [
        "terminal",
        "done",
        "live",
        "idle"
      ]
    },
    "timeoutMs": {
      "type": "integer",
      "minimum": 1000,
      "maximum": 30000
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "reached": {
      "type": "boolean"
    },
    "intent": {
      "type": "object",
      "properties": {
        "requestId": {
          "type": "string"
        },
        "target": {
          "type": "object"
        },
        "selector": {
          "type": "object"
        },
        "kinds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "timeframes": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "createdAt": {
          "type": "number"
        },
        "startedAt": {
          "type": "number"
        },
        "finishedAt": {
          "type": "number"
        },
        "detail": {
          "type": "string"
        },
        "lastAttempt": {
          "type": "object"
        },
        "degraded": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer"
        },
        "intentId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "venue": {
          "type": "string"
        },
        "market": {
          "type": "string"
        },
        "seriesTotal": {
          "type": "integer"
        },
        "seriesDone": {
          "type": "integer"
        },
        "coveragePct": {
          "type": "number"
        }
      },
      "required": [
        "intentId",
        "state",
        "venue",
        "market"
      ],
      "additionalProperties": false
    },
    "series": {
      "type": "object",
      "properties": {
        "items": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "nextCursor": {
          "type": [
            "string",
            "null"
          ]
        },
        "truncated": {
          "type": "boolean"
        }
      },
      "required": [
        "items",
        "nextCursor",
        "truncated"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "reached",
    "intent",
    "series"
  ],
  "additionalProperties": false,
  "description": "等到目标状态的 intent 摘要"
}
```

可能的错误码包括 `timeout`。

相关动作 [`download.series`](#action-download-series)

## 执行会话（36）

**executor.api_key.create · 创建具名 API Key**

`host` · `headless` · `mutable`

创建具名 API Key。完整密钥仅在本次结果的 apiKey 字段返回，请妥善保存。

**调用示例**

```json
{
  "name": "executor.api_key.create",
  "args": {
    "executorSessionId": "es_demo",
    "name": "研究客户端"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "name"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "apiKeyId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "suffix": {
      "type": "string"
    },
    "createdAt": {
      "type": "number"
    },
    "apiKey": {
      "type": "string"
    }
  },
  "required": [
    "apiKeyId",
    "name",
    "suffix",
    "createdAt",
    "apiKey"
  ],
  "additionalProperties": false
}
```

**executor.api_key.delete · 按 apiKeyId 删除一把 API Key，使用该密钥的连接将失效**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "executor.api_key.delete",
  "args": {
    "executorSessionId": "es_demo",
    "apiKeyId": "key_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "apiKeyId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "apiKeyId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "deleted": {
      "type": "boolean"
    }
  },
  "required": [
    "deleted"
  ],
  "additionalProperties": false
}
```

**executor.api_key.list · 列出 API Key 名称、ID、尾号和创建时间**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.api_key.list",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "apiKeyId": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "suffix": {
            "type": "string"
          },
          "createdAt": {
            "type": "number"
          }
        },
        "required": [
          "apiKeyId",
          "name",
          "suffix",
          "createdAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "items"
  ],
  "additionalProperties": false
}
```

**executor.attach_indicator · 把指标库脚本写进一个执行会话，并返回 script id 与会话**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.attach_indicator",
  "args": {
    "executorSessionId": "es_demo",
    "indicatorId": "library_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "indicatorId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "indicatorId": {
      "type": "string",
      "description": "指标库 UUID；原生 id 不支持"
    },
    "scriptName": {
      "type": "string",
      "description": "会话里的脚本名；缺省用指标标题"
    },
    "plotId": {
      "type": "string",
      "description": "输出 plot id；缺省取 plots[0]"
    },
    "timeframe": {
      "type": "string",
      "description": "默认周期；缺省沿用会话当前周期"
    },
    "timeline": {
      "type": "string",
      "description": "旧参数名，等价于 timeframe"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "attached",
    "executorSessionId",
    "indicatorId",
    "sourceHash"
  ],
  "properties": {
    "attached": {
      "type": "boolean"
    },
    "executorSessionId": {
      "type": "string"
    },
    "indicatorId": {
      "type": "string"
    },
    "scriptName": {
      "type": "string"
    },
    "scriptId": {
      "type": "string"
    },
    "sourceHash": {
      "type": "string"
    },
    "digest": {
      "type": "string"
    },
    "version": {
      "type": "string"
    },
    "result": {
      "type": "object"
    },
    "plotId": {
      "type": "string"
    },
    "timeframe": {
      "type": "string"
    },
    "chars": {
      "type": "integer"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-found`、`plot-not-found`、`untrusted-source`、`not-implemented`、`blocked-session`、`timeout`。

**executor.automation.list · 列出执行会话的自动策略和进度**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.automation.list",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "automationId": {
        "type": "string"
      },
      "accountId": {
        "type": "string"
      },
      "status": {
        "type": "string"
      },
      "plan": {
        "type": "object"
      },
      "instrument": {
        "type": "object"
      },
      "contract": {
        "type": "object"
      },
      "budget": {
        "type": "number"
      },
      "progress": {
        "type": "object"
      },
      "reason": {
        "type": "string"
      }
    },
    "required": [
      "automationId",
      "accountId",
      "status",
      "plan",
      "instrument"
    ],
    "additionalProperties": false
  }
}
```

**executor.automation.preview · 预演策略的限价、数量、名义本金和资金占用**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.automation.preview",
  "args": {
    "executorSessionId": "es_demo",
    "accountId": "acct_demo",
    "instrument": {
      "venue": "tencent",
      "market": "stock",
      "ticker": "600519"
    },
    "automationId": "8f8b3ddc-9076-4678-9391-c63497bf1551",
    "plan": {
      "kind": "twap",
      "side": "buy",
      "qty": 200,
      "count": 2,
      "price": 100,
      "intervalMs": 60000
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "automationId",
    "accountId",
    "instrument",
    "plan"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "automationId": {
      "type": "string",
      "description": "策略实例 UUID，预演、启动、重试都用同一个 id。"
    },
    "accountId": {
      "type": "string",
      "description": "从 executor.read_snapshot 的 accounts 取会话内账户。"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "plan": {
      "type": "object",
      "required": [
        "kind",
        "qty"
      ],
      "description": "grid 提供 lower、upper、levels、cycles。condition 提供 direction、threshold、side、price。定时策略提供 price、intervalMs、count，TWAP 和 VWAP 还需 side。不要自行计算 slices。",
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "grid",
            "condition",
            "dca",
            "twap",
            "vwap"
          ]
        },
        "qty": {
          "type": "number",
          "description": "VWAP 是计划总量，其余是每一笔的数量。"
        },
        "side": {
          "type": "string",
          "enum": [
            "buy",
            "sell"
          ]
        },
        "price": {
          "type": "number",
          "description": "委托限价"
        },
        "direction": {
          "type": "string",
          "enum": [
            "above",
            "below"
          ]
        },
        "threshold": {
          "type": "number",
          "description": "一分钟收盘价穿越阈值"
        },
        "lower": {
          "type": "number"
        },
        "upper": {
          "type": "number"
        },
        "levels": {
          "type": "integer"
        },
        "cycles": {
          "type": "integer"
        },
        "count": {
          "type": "integer"
        },
        "intervalMs": {
          "type": "integer",
          "description": "毫秒，VWAP 要求整分钟。"
        }
      }
    },
    "budget": {
      "type": "number",
      "description": "计价币名义本金上限，合约必填。"
    },
    "contract": {
      "type": "object",
      "description": "仅合约必填，减仓时 side 与持仓方向相反。",
      "required": [
        "direction",
        "leverage",
        "reduceOnly"
      ],
      "properties": {
        "direction": {
          "type": "string",
          "enum": [
            "long",
            "short"
          ]
        },
        "leverage": {
          "type": "integer"
        },
        "reduceOnly": {
          "type": "boolean"
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "accountId": {
      "type": "string"
    },
    "instrument": {
      "type": "object"
    },
    "plan": {
      "type": "object"
    },
    "contract": {
      "type": "object"
    },
    "budget": {
      "type": "number"
    },
    "notional": {
      "type": "number"
    },
    "reserved": {
      "type": "number"
    },
    "currency": {
      "type": "string"
    },
    "reserveCurrency": {
      "type": "string"
    },
    "unit": {
      "type": "string"
    }
  },
  "required": [
    "accountId",
    "instrument",
    "plan"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.automation.start`](#action-executor-automation-start)

**executor.automation.start · 启动已核对的自动策略，实盘另需用户确认和逐单审批**

`host` · `display` · `mutable` · `180000 ms`

**调用示例**

```json
{
  "name": "executor.automation.start",
  "args": {
    "executorSessionId": "es_demo",
    "accountId": "acct_demo",
    "instrument": {
      "venue": "tencent",
      "market": "stock",
      "ticker": "600519"
    },
    "automationId": "8f8b3ddc-9076-4678-9391-c63497bf1551",
    "plan": {
      "kind": "twap",
      "side": "buy",
      "qty": 200,
      "count": 2,
      "price": 100,
      "intervalMs": 60000
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "automationId",
    "accountId",
    "instrument",
    "plan"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "automationId": {
      "type": "string",
      "description": "策略实例 UUID，预演、启动、重试都用同一个 id。"
    },
    "accountId": {
      "type": "string",
      "description": "从 executor.read_snapshot 的 accounts 取会话内账户。"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "plan": {
      "type": "object",
      "required": [
        "kind",
        "qty"
      ],
      "description": "grid 提供 lower、upper、levels、cycles。condition 提供 direction、threshold、side、price。定时策略提供 price、intervalMs、count，TWAP 和 VWAP 还需 side。不要自行计算 slices。",
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "grid",
            "condition",
            "dca",
            "twap",
            "vwap"
          ]
        },
        "qty": {
          "type": "number",
          "description": "VWAP 是计划总量，其余是每一笔的数量。"
        },
        "side": {
          "type": "string",
          "enum": [
            "buy",
            "sell"
          ]
        },
        "price": {
          "type": "number",
          "description": "委托限价"
        },
        "direction": {
          "type": "string",
          "enum": [
            "above",
            "below"
          ]
        },
        "threshold": {
          "type": "number",
          "description": "一分钟收盘价穿越阈值"
        },
        "lower": {
          "type": "number"
        },
        "upper": {
          "type": "number"
        },
        "levels": {
          "type": "integer"
        },
        "cycles": {
          "type": "integer"
        },
        "count": {
          "type": "integer"
        },
        "intervalMs": {
          "type": "integer",
          "description": "毫秒，VWAP 要求整分钟。"
        }
      }
    },
    "budget": {
      "type": "number",
      "description": "计价币名义本金上限，合约必填。"
    },
    "contract": {
      "type": "object",
      "description": "仅合约必填，减仓时 side 与持仓方向相反。",
      "required": [
        "direction",
        "leverage",
        "reduceOnly"
      ],
      "properties": {
        "direction": {
          "type": "string",
          "enum": [
            "long",
            "short"
          ]
        },
        "leverage": {
          "type": "integer"
        },
        "reduceOnly": {
          "type": "boolean"
        }
      }
    },
    "reviewed": {
      "type": "object",
      "required": [
        "accountId",
        "instrument",
        "plan",
        "budget",
        "notional",
        "reserved",
        "currency",
        "reserveCurrency",
        "unit"
      ],
      "properties": {
        "accountId": {
          "type": "string",
          "description": "从 executor.read_snapshot 的 accounts 取会话内账户。"
        },
        "instrument": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "venue",
            "market",
            "ticker"
          ],
          "description": "取自 data.search_instrument 的 rows[].instrument",
          "properties": {
            "venue": {
              "type": "string",
              "maxLength": 32,
              "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
            },
            "market": {
              "type": "string",
              "maxLength": 64,
              "description": "规范市场键，如 stock、etf、spot、linear-usdt"
            },
            "ticker": {
              "type": "string",
              "maxLength": 128,
              "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
            }
          }
        },
        "contract": {
          "type": "object",
          "description": "仅合约必填，减仓时 side 与持仓方向相反。",
          "required": [
            "direction",
            "leverage",
            "reduceOnly"
          ],
          "properties": {
            "direction": {
              "type": "string",
              "enum": [
                "long",
                "short"
              ]
            },
            "leverage": {
              "type": "integer"
            },
            "reduceOnly": {
              "type": "boolean"
            }
          }
        },
        "budget": {
          "type": "number",
          "description": "计价币名义本金上限，合约必填。"
        },
        "plan": {
          "type": "object",
          "required": [
            "kind",
            "qty"
          ],
          "description": "grid 提供 lower、upper、levels、cycles。condition 提供 direction、threshold、side、price。定时策略提供 price、intervalMs、count，TWAP 和 VWAP 还需 side。不要自行计算 slices。",
          "properties": {
            "kind": {
              "type": "string",
              "enum": [
                "grid",
                "condition",
                "dca",
                "twap",
                "vwap"
              ]
            },
            "qty": {
              "type": "number",
              "description": "VWAP 是计划总量，其余是每一笔的数量。"
            },
            "side": {
              "type": "string",
              "enum": [
                "buy",
                "sell"
              ]
            },
            "price": {
              "type": "number",
              "description": "委托限价"
            },
            "direction": {
              "type": "string",
              "enum": [
                "above",
                "below"
              ]
            },
            "threshold": {
              "type": "number",
              "description": "一分钟收盘价穿越阈值"
            },
            "lower": {
              "type": "number"
            },
            "upper": {
              "type": "number"
            },
            "levels": {
              "type": "integer"
            },
            "cycles": {
              "type": "integer"
            },
            "count": {
              "type": "integer"
            },
            "intervalMs": {
              "type": "integer",
              "description": "毫秒，VWAP 要求整分钟。"
            },
            "slices": {
              "type": "array",
              "items": {
                "type": "number"
              }
            }
          }
        },
        "notional": {
          "type": "number"
        },
        "reserved": {
          "type": "number"
        },
        "currency": {
          "type": "string"
        },
        "reserveCurrency": {
          "type": "string"
        },
        "unit": {
          "type": "string"
        },
        "step": {
          "type": "number"
        },
        "priceStep": {
          "type": "number"
        },
        "leverageMax": {
          "type": "number"
        }
      },
      "description": "原样传回 executor.automation.preview 的结果。实盘由宿主再次预演并请求用户确认。"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "automationId": {
      "type": "string"
    },
    "accountId": {
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "plan": {
      "type": "object"
    },
    "instrument": {
      "type": "object"
    },
    "contract": {
      "type": "object"
    },
    "budget": {
      "type": "number"
    },
    "progress": {
      "type": "object"
    },
    "reason": {
      "type": "string"
    }
  },
  "required": [
    "automationId",
    "accountId",
    "status",
    "plan",
    "instrument"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.link`](#action-executor-link)、[`executor.automation.preview`](#action-executor-automation-preview)、[`executor.automation.list`](#action-executor-automation-list)、[`executor.automation.stop`](#action-executor-automation-stop)

**executor.automation.stop · 停用自动策略，保留交易所已有挂单**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.automation.stop",
  "args": {
    "executorSessionId": "es_demo",
    "automationId": "8f8b3ddc-9076-4678-9391-c63497bf1551"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "automationId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "automationId": {
      "type": "string",
      "description": "策略实例 UUID，预演、启动、重试都用同一个 id。"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "automationId": {
      "type": "string"
    },
    "accountId": {
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "plan": {
      "type": "object"
    },
    "instrument": {
      "type": "object"
    },
    "contract": {
      "type": "object"
    },
    "budget": {
      "type": "number"
    },
    "progress": {
      "type": "object"
    },
    "reason": {
      "type": "string"
    }
  },
  "required": [
    "automationId",
    "accountId",
    "status",
    "plan",
    "instrument"
  ],
  "additionalProperties": false
}
```

**executor.create · 创建一个新的执行会话**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.create",
  "args": {
    "accounts": [
      {
        "executorId": "paper:binance:linear-usdt",
        "accountId": "paper:paper-binance-linear-usdt-20261208a",
        "accountRef": "paper:paper-binance-linear-usdt-20261208a",
        "pluginId": "binance",
        "venue": "binance",
        "kind": "perp",
        "mode": "paper",
        "leverage": 3,
        "marginMode": "cross",
        "positionMode": "one-way",
        "initialCash": 10000
      }
    ],
    "purpose": "strategy",
    "riskMode": "full-access",
    "strategyId": "strat_xxx"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "accounts"
  ],
  "properties": {
    "accounts": {
      "type": "array",
      "minItems": 1,
      "description": "执行会话里的账户，每项都是执行体。字段写全；executorId 从 executor.list 取。",
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "executorId",
          "pluginId",
          "kind",
          "mode",
          "venue",
          "accountId",
          "accountRef"
        ],
        "properties": {
          "executorId": {
            "type": "string",
            "description": "执行器 id，从 executor.list 取，例如 paper:tencent:stock。"
          },
          "pluginId": {
            "type": "string",
            "description": "执行器 provider 的插件 id，例如 tencent / binance。"
          },
          "kind": {
            "type": "string",
            "description": "账户品种，例如 stock / etf / spot / perp。"
          },
          "mode": {
            "type": "string",
            "enum": [
              "paper",
              "testnet"
            ],
            "description": "executor.create 只收 paper / testnet；live 账户在资产页连接。"
          },
          "venue": {
            "type": "string",
            "description": "行情 venue 与交易所/数据源身份，例如 tencent / binance。"
          },
          "accountId": {
            "type": "string",
            "description": "会话内的唯一账户 id（1–200 字符，不会自动生成），例如 paper:es_xxx:paper-tencent-stock。"
          },
          "accountRef": {
            "type": "string",
            "description": "宿主侧账户引用（1–200 字符，不会自动生成）；paper 可写 `paper:es_xxx:paper:tencent:stock`。"
          },
          "instruments": {
            "type": "array",
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "venue",
                "market",
                "ticker"
              ],
              "description": "取自 data.search_instrument 的 rows[].instrument",
              "properties": {
                "venue": {
                  "type": "string",
                  "maxLength": 32,
                  "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
                },
                "market": {
                  "type": "string",
                  "maxLength": 64,
                  "description": "规范市场键，如 stock、etf、spot、linear-usdt"
                },
                "ticker": {
                  "type": "string",
                  "maxLength": 128,
                  "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
                }
              }
            },
            "description": "这个账户允许的标的；省略时按 strategy 的 instrumentAllowlist 中同 venue 的项推导。"
          },
          "initialCash": {
            "type": "number",
            "minimum": 0,
            "description": "paper 账户的起始资金（权益对比基准）。live / testnet 忽略。"
          },
          "leverage": {
            "type": "number",
            "description": "衍生品账户的建议杠杆；现货账户省略。"
          },
          "marginMode": {
            "type": "string",
            "enum": [
              "cross",
              "isolated"
            ],
            "description": "衍生品账户的保证金模式。"
          },
          "positionMode": {
            "type": "string",
            "enum": [
              "one-way",
              "hedge"
            ],
            "description": "衍生品账户的持仓模式。"
          }
        }
      }
    },
    "executorSessionId": {
      "type": "string"
    },
    "timezone": {
      "type": "string"
    },
    "scheduler": {
      "type": "object",
      "required": [
        "kind"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "every",
            "cron",
            "rrule"
          ]
        },
        "everyMs": {
          "type": "integer",
          "minimum": 1
        },
        "expression": {
          "type": "string"
        },
        "timeZone": {
          "type": "string"
        },
        "rrule": {
          "type": "string"
        }
      }
    },
    "riskMode": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    },
    "strategyId": {
      "type": "string"
    },
    "purpose": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "accounts": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "positions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "orders": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "inbox": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "executors": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "title": {
      "type": "string"
    },
    "strategyId": {
      "type": "string"
    },
    "strategies": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "strategyReports": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "clock": {
      "type": "object"
    },
    "portfolio": {
      "type": "object"
    },
    "connectivity": {
      "type": "object"
    },
    "link": {
      "type": "object"
    },
    "policy": {
      "type": "object"
    },
    "activity": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "turns": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "history": {
      "type": "object"
    },
    "reconcile": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "counts": {
      "type": "object"
    },
    "fills": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "approvals": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "subscriptions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "injects": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "attention": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "executorSessionId"
  ],
  "additionalProperties": false,
  "description": "新会话视图（等同 executor.read_snapshot）"
}
```

可能的错误码包括 `bad-args`、`strategy-in-use`。

相关动作 [`executor.list_actions`](#action-executor-list_actions)、[`executor.submit`](#action-executor-submit)

**executor.detach_live · 释放实盘执行会话的写锁**

`host` · `headless` · `mutable`

释放实盘执行会话的写锁（让另一个 DSH 实例接管）

**调用示例**

```json
{
  "name": "executor.detach_live",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "executorSessionId": {
      "type": "string"
    }
  },
  "required": [
    "ok",
    "executorSessionId"
  ],
  "additionalProperties": false
}
```

**executor.link · 把执行会话链接到 agent session**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.link",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "executorSessionId": {
      "type": "string"
    },
    "alreadyLinked": {
      "type": "boolean"
    },
    "title": {
      "type": "string"
    }
  },
  "required": [
    "ok"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.read_snapshot`](#action-executor-read_snapshot)

**executor.list · 按名称或市场查找执行器，传 executorId 读取费用、手数和凭据字段**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list",
  "args": {}
}
```

```json
{
  "name": "executor.list",
  "args": {
    "executorId": "paper:binance:spot"
  }
}
```

```json
{
  "name": "executor.list",
  "args": {
    "query": "paper:tencent"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "executorId": {
      "type": "string"
    },
    "query": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full 展开整页执行器详情"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "total"
  ],
  "properties": {
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "executorId",
          "modes"
        ],
        "properties": {
          "executorId": {
            "type": "string"
          },
          "venue": {
            "type": "string"
          },
          "modes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "orderTypes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "orderEntryTypes": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "timeInForces": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "postOnly": {
            "type": "boolean"
          },
          "liveMarketOrder": {
            "type": "object",
            "properties": {
              "timeInForces": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            }
          },
          "market": {
            "type": "string"
          },
          "marketType": {
            "type": "string"
          },
          "timeframe": {
            "type": "string"
          },
          "accountKind": {
            "type": "string"
          },
          "settleCurrency": {
            "type": "string"
          },
          "supportsLeverage": {
            "type": "boolean"
          },
          "maxLeverage": {
            "type": "number"
          },
          "supportsShort": {
            "type": "boolean"
          },
          "fees": {
            "type": "object"
          },
          "lotSize": {
            "type": "number"
          },
          "settlementDays": {
            "type": "integer"
          },
          "description": {
            "type": [
              "object",
              "string"
            ]
          },
          "credentialFields": {
            "type": "array",
            "items": {
              "type": "object"
            }
          }
        }
      }
    },
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    }
  }
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

**executor.list_accounts · 列出常驻实盘和工作区执行会话中的账户**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_accounts",
  "args": {}
}
```

```json
{
  "name": "executor.list_accounts",
  "args": {
    "executorSessionId": "live"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "指定时只看这一条执行会话，常驻实盘用 live"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "scope",
    "items",
    "complete",
    "failures"
  ],
  "properties": {
    "scope": {
      "type": "string",
      "enum": [
        "workspace",
        "session"
      ]
    },
    "scopeHint": {
      "type": "string"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "executorSessionId": {
            "type": "string",
            "description": "执行会话 id，从 executor.list_sessions 取"
          },
          "accountId": {
            "type": "string",
            "description": "会话内的账户 id，从 executor.list_accounts 取"
          },
          "executorId": {
            "type": "string"
          },
          "venue": {
            "type": "string"
          },
          "mode": {
            "type": "string"
          },
          "market": {
            "type": "string"
          },
          "label": {
            "type": "string"
          },
          "currency": {
            "type": "string"
          },
          "status": {
            "type": "string"
          },
          "reads": {
            "type": "object",
            "description": "orders、fills 为可读范围，ledger 为 true 时才支持资金流水"
          }
        }
      }
    },
    "complete": {
      "type": "boolean",
      "description": "有会话读取失败时为 false，请查看 failures"
    },
    "failures": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.read_account`](#action-executor-read_account)、[`executor.list_positions`](#action-executor-list_positions)

**executor.list_actions · 列出执行会话里的 action**

`host` · `headless` · `pure`

列出执行会话里的 action（默认摘要）

**调用示例**

```json
{
  "name": "executor.list_actions",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "actionName": {
      "type": "string",
      "description": "只读这一个动作的完整 schema"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 旧版整份 schema 数组"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "anyOf": [
    {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "actionName": {
            "type": "string"
          },
          "owner": {
            "type": "string"
          },
          "actionId": {
            "type": "string"
          },
          "available": {
            "type": "boolean"
          },
          "target": {
            "type": "object"
          },
          "kind": {
            "type": "string"
          },
          "mode": {
            "type": "string"
          },
          "pluginId": {
            "type": "string"
          },
          "executorId": {
            "type": "string"
          },
          "accountId": {
            "type": "string"
          },
          "inputSchema": {
            "type": "object"
          },
          "riskClass": {
            "type": "string"
          },
          "admission": {
            "type": "string"
          },
          "capabilities": {
            "type": "object"
          },
          "returns": {
            "type": "object"
          },
          "examples": {
            "type": "array",
            "items": {
              "type": "object"
            }
          },
          "errors": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "argumentNames": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "required": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        },
        "required": [
          "actionName"
        ],
        "additionalProperties": false
      }
    },
    {
      "type": "object",
      "properties": {
        "actionName": {
          "type": "string"
        },
        "owner": {
          "type": "string"
        },
        "actionId": {
          "type": "string"
        },
        "available": {
          "type": "boolean"
        },
        "target": {
          "type": "object"
        },
        "kind": {
          "type": "string"
        },
        "mode": {
          "type": "string"
        },
        "pluginId": {
          "type": "string"
        },
        "executorId": {
          "type": "string"
        },
        "accountId": {
          "type": "string"
        },
        "inputSchema": {
          "type": "object"
        },
        "riskClass": {
          "type": "string"
        },
        "admission": {
          "type": "string"
        },
        "capabilities": {
          "type": "object"
        },
        "returns": {
          "type": "object"
        },
        "examples": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "errors": {
          "type": "array",
          "items": {
            "type": "string"
          }
        }
      },
      "required": [
        "actionName",
        "inputSchema"
      ],
      "additionalProperties": false
    }
  ],
  "description": "这条会话能提交的 action（含 inputSchema/target）"
}
```

相关动作 [`executor.submit`](#action-executor-submit)

**executor.list_events · 读执行会话的原始事件**

`host` · `headless` · `pure`

读执行会话的原始事件（已脱敏）

**调用示例**

```json
{
  "name": "executor.list_events",
  "args": {
    "executorSessionId": "es_demo",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "fromSeq": {
      "type": "number",
      "description": "起点（含）；返回范围内的尾页，完整回放时每段不超过 limit 条"
    },
    "waitMs": {
      "type": "integer",
      "minimum": 0,
      "maximum": 1000,
      "description": "从日志下一条开始读时，最多等多少毫秒，有新事件即返回"
    },
    "toSeq": {
      "type": "number",
      "description": "终点（含）；省略时取日志末条"
    },
    "limit": {
      "type": "number",
      "description": "最多几条；缺省 20，上限 200"
    },
    "types": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "精确 type 或 `order/*` 前缀"
    },
    "includeData": {
      "type": "boolean",
      "description": "false = 只回 seq/type/time"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "firstSeq": {
      "type": "integer"
    },
    "lastSeq": {
      "type": "integer"
    },
    "events": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "executorSessionId",
    "events"
  ],
  "additionalProperties": false
}
```

**executor.list_fills · 按账户或委托分页查询成交**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_fills",
  "args": {
    "executorSessionId": "es_1",
    "accountId": "a1",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "from": {
      "type": "integer",
      "minimum": 0,
      "description": "起始时间，Unix 毫秒（含）"
    },
    "to": {
      "type": "integer",
      "minimum": 0,
      "description": "结束时间，Unix 毫秒（含）"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "scope": {
      "type": "string",
      "enum": [
        "session",
        "account"
      ],
      "description": "默认 session 只看本会话。account 需要执行器支持全账户读取，实际范围以结果 scope 为准。"
    },
    "clientOrderId": {
      "type": "string"
    },
    "orderId": {
      "type": "string"
    },
    "cursor": {
      "type": "string",
      "description": "沿用上页 nextCursor，保持筛选条件不变"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "scope",
    "items",
    "complete"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "scope": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "nextCursor": {
      "type": "string"
    },
    "complete": {
      "type": "boolean"
    }
  },
  "description": "scope 是实际读取范围，asOfSeq 是快照序号。"
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`executor.read_account`](#action-executor-read_account)

**executor.list_inbox · 列出执行会话的 action 回执**

`host` · `headless` · `pure`

列出执行会话的 action 回执(默认 pending,tail 20)

**调用示例**

```json
{
  "name": "executor.list_inbox",
  "args": {
    "executorSessionId": "es_xxx"
  }
}
```

```json
{
  "name": "executor.list_inbox",
  "args": {
    "executorSessionId": "es_xxx",
    "status": "settled"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "actionId": {
      "type": "string",
      "description": "按提交时的 actionId 查单条回执，省略 status 时匹配任意状态"
    },
    "status": {
      "type": "string",
      "description": "pending(默认)/ claimed / settled"
    },
    "limit": {
      "type": "number",
      "description": "尾页条数;缺省 20,上限 200"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 整条 InboxView(含 admission/target)"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "total"
  ],
  "properties": {
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "total": {
      "type": "integer",
      "description": "该 status 下的总条数(不是本页)"
    },
    "status": {
      "type": "string"
    }
  }
}
```

相关动作 [`executor.submit`](#action-executor-submit)

**executor.list_ledger_entries · 按账户与时间查询资金流水，先确认 executor.list_accounts 的 reads.ledger 为 true**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_ledger_entries",
  "args": {
    "executorSessionId": "es_1",
    "accountId": "a1",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "from": {
      "type": "integer",
      "minimum": 0,
      "description": "起始时间，Unix 毫秒（含）"
    },
    "to": {
      "type": "integer",
      "minimum": 0,
      "description": "结束时间，Unix 毫秒（含）"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "scope": {
      "type": "string",
      "enum": [
        "session",
        "account"
      ],
      "description": "默认 session 只看本会话。account 需要执行器支持全账户读取，实际范围以结果 scope 为准。"
    },
    "cursor": {
      "type": "string",
      "description": "沿用上页 nextCursor，保持筛选条件不变"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "scope",
    "items",
    "complete"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "scope": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "nextCursor": {
      "type": "string"
    },
    "complete": {
      "type": "boolean"
    }
  },
  "description": "scope 是实际读取范围，asOfSeq 是快照序号。"
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`executor.read_account`](#action-executor-read_account)

**executor.list_orders · 按账户查询委托与挂单**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_orders",
  "args": {
    "executorSessionId": "es_1",
    "accountId": "a1",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "from": {
      "type": "integer",
      "minimum": 0,
      "description": "起始时间，Unix 毫秒（含）"
    },
    "to": {
      "type": "integer",
      "minimum": 0,
      "description": "结束时间，Unix 毫秒（含）"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "scope": {
      "type": "string",
      "enum": [
        "session",
        "account"
      ],
      "description": "默认 session 只看本会话。account 需要执行器支持全账户读取，实际范围以结果 scope 为准。"
    },
    "clientOrderId": {
      "type": "string"
    },
    "orderId": {
      "type": "string"
    },
    "openOnly": {
      "type": "boolean"
    },
    "cursor": {
      "type": "string",
      "description": "沿用上页 nextCursor，保持筛选条件不变"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "scope",
    "items",
    "complete"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "scope": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "nextCursor": {
      "type": "string"
    },
    "complete": {
      "type": "boolean"
    }
  },
  "description": "scope 是实际读取范围，asOfSeq 是快照序号。"
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`executor.read_account`](#action-executor-read_account)

**executor.list_positions · 分页读取账户持仓、标的和权重**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_positions",
  "args": {
    "executorSessionId": "live",
    "accountId": "a1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 200,
      "description": "默认 20 条"
    },
    "cursor": {
      "type": "string",
      "description": "上一页的 nextCursor，保持账户和会话不变"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId",
    "scope",
    "items",
    "complete",
    "total"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "scope": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "nextCursor": {
      "type": "string"
    },
    "complete": {
      "type": "boolean"
    },
    "positionsComplete": {
      "type": "boolean"
    },
    "scopeHint": {
      "type": "string"
    },
    "total": {
      "type": "integer"
    }
  },
  "description": "items[].instrument 为标的，weight 为有符号持仓价值占权益比例，缺估值或权益不可用时为 null。分页用 nextCursor。"
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`executor.read_account`](#action-executor-read_account)

**executor.list_reconcile_policies · 列出对账差异处理策略**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_reconcile_policies",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "reconcilePolicyId": {
        "type": "string"
      },
      "label": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "builtin": {
        "type": "boolean"
      }
    },
    "required": [
      "reconcilePolicyId",
      "label",
      "description",
      "builtin"
    ],
    "additionalProperties": false
  }
}
```

相关动作 [`strategy.create`](#action-strategy-create)、[`strategy.update`](#action-strategy-update)、[`executor.reconcile`](#action-executor-reconcile)

**executor.list_risk_rules · 列出已注册风控规则**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_risk_rules",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "riskRuleId": {
        "type": "string"
      },
      "label": {
        "type": "string"
      },
      "description": {
        "type": "string"
      },
      "version": {
        "type": "string"
      },
      "builtin": {
        "type": "boolean"
      }
    },
    "required": [
      "riskRuleId"
    ],
    "additionalProperties": false
  }
}
```

相关动作 [`strategy.create`](#action-strategy-create)、[`strategy.update`](#action-strategy-update)、[`executor.create`](#action-executor-create)

**executor.list_sessions · 列出新的执行会话**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_sessions",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "array",
  "items": {
    "type": "object",
    "properties": {
      "executorSessionId": {
        "type": "string"
      },
      "status": {
        "type": "string"
      },
      "title": {
        "type": "string"
      },
      "mode": {
        "type": "string"
      },
      "createdAt": {
        "type": "number"
      },
      "lastSeq": {
        "type": "integer"
      },
      "strategyId": {
        "type": "string"
      },
      "riskRuleId": {
        "type": "string"
      },
      "sessionIds": {
        "type": "array",
        "items": {
          "type": "string"
        }
      },
      "accountIds": {
        "type": "array",
        "items": {
          "type": "string"
        }
      },
      "startedAt": {
        "type": "number"
      }
    },
    "required": [
      "executorSessionId"
    ],
    "additionalProperties": false
  }
}
```

相关动作 [`executor.read_snapshot`](#action-executor-read_snapshot)

**executor.list_subscriptions · 列出当前 Agent 在指定执行会话内的订阅**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.list_subscriptions",
  "args": {
    "executorSessionId": "es_1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "minLength": 1,
      "description": "已通过 executor.create 或 executor.link 关联的执行会话"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "subscriptions"
  ],
  "properties": {
    "subscriptions": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "subscriptionId",
          "status",
          "executorSessionId"
        ],
        "properties": {
          "subscriptionId": {
            "type": "string",
            "minLength": 1
          },
          "status": {
            "enum": [
              "pending",
              "open"
            ]
          },
          "executorSessionId": {
            "type": "string",
            "minLength": 1,
            "description": "已通过 executor.create 或 executor.link 关联的执行会话"
          },
          "accountId": {
            "type": "string",
            "minLength": 1
          },
          "kind": {
            "type": "string",
            "minLength": 1
          },
          "instrument": {
            "type": "object"
          },
          "timeframe": {
            "type": "string",
            "minLength": 1
          },
          "alertId": {
            "type": "string",
            "minLength": 1
          },
          "sceneId": {
            "type": "string",
            "minLength": 1
          },
          "datasetId": {
            "type": "string",
            "minLength": 1
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`unknown-path`、`superseded`。

相关动作 [`executor.subscribe`](#action-executor-subscribe)、[`executor.unsubscribe`](#action-executor-unsubscribe)

**executor.read_account · 按分区读取账户余额、权益、敞口、盈亏和对账记录**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.read_account",
  "args": {
    "executorSessionId": "live",
    "accountId": "a1",
    "sections": [
      "summary",
      "exposure"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "sections": {
      "type": "array",
      "minItems": 1,
      "maxItems": 4,
      "items": {
        "type": "string",
        "enum": [
          "summary",
          "exposure",
          "performance",
          "reconciliation"
        ]
      },
      "description": "默认 summary，可同时选择敞口、盈亏和对账记录"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId",
    "scope",
    "sections",
    "availableSections"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "scope": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "positionsComplete": {
      "type": "boolean"
    },
    "scopeHint": {
      "type": "string"
    },
    "sections": {
      "type": "object"
    },
    "availableSections": {
      "type": "array",
      "items": {
        "type": "string"
      }
    }
  },
  "description": "sections 含所选分区，availableSections 列出可选分区。持仓不完整或缺估值时 exposure 返回原因。"
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`executor.list_positions`](#action-executor-list_positions)

**executor.read_market · 读会话标的报价与规格，或按账户环境查询执行器行情**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "executor.read_market",
  "args": {
    "executorSessionId": "es_1",
    "instrument": {
      "venue": "binance",
      "market": "linear-usdt",
      "ticker": "BTCUSDT"
    }
  }
}
```

```json
{
  "name": "executor.read_market",
  "args": {
    "executorSessionId": "es_1",
    "accountId": "a1",
    "kind": "time"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "from": {
      "type": "integer",
      "minimum": 0,
      "description": "起始时间，Unix 毫秒（含）"
    },
    "to": {
      "type": "integer",
      "minimum": 0,
      "description": "结束时间，Unix 毫秒（含）"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "kind": {
      "type": "string",
      "enum": [
        "time",
        "instruments",
        "marks",
        "fundingIntervals",
        "bars",
        "funding"
      ],
      "description": "省略时只传 executorSessionId 和 instrument 查报价与规格。指定时须带 accountId，bars 和 funding 还要 instrument，bars 还要 timeframe。"
    },
    "timeframe": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 1000,
      "description": "bars 和 funding 每页条数，默认 500"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "anyOf": [
    {
      "type": "object",
      "properties": {
        "executorSessionId": {
          "type": "string"
        },
        "instrument": {
          "type": "object"
        },
        "executor": {
          "type": "object"
        },
        "session": {
          "type": "object"
        },
        "price": {
          "type": "object",
          "properties": {
            "last": {
              "type": "number"
            },
            "at": {
              "type": "number"
            },
            "source": {
              "type": "string"
            },
            "open": {
              "type": "number"
            },
            "high": {
              "type": "number"
            },
            "low": {
              "type": "number"
            }
          },
          "required": [
            "last"
          ],
          "additionalProperties": false
        },
        "spec": {
          "type": "object"
        },
        "specSource": {
          "type": "string"
        }
      },
      "required": [
        "executorSessionId",
        "instrument"
      ],
      "additionalProperties": false
    },
    {
      "type": "object",
      "properties": {
        "executorSessionId": {
          "type": "string"
        },
        "accountId": {
          "type": "string"
        },
        "kind": {
          "const": "time"
        },
        "time": {
          "type": "number"
        }
      },
      "required": [
        "executorSessionId",
        "accountId",
        "kind",
        "time"
      ],
      "additionalProperties": false
    },
    {
      "type": "object",
      "properties": {
        "executorSessionId": {
          "type": "string"
        },
        "accountId": {
          "type": "string"
        },
        "instrument": {
          "type": "object"
        },
        "kind": {
          "enum": [
            "instruments",
            "marks",
            "fundingIntervals",
            "funding",
            "bars"
          ]
        },
        "items": {
          "type": "array",
          "items": {
            "type": "object"
          }
        }
      },
      "required": [
        "executorSessionId",
        "accountId",
        "kind",
        "items"
      ],
      "additionalProperties": false
    }
  ]
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`data.search_instrument`](#action-data-search_instrument)、[`executor.read_order_form`](#action-executor-read_order_form)

**executor.read_order_form · 读一个账户与标的的下单表单**

`host` · `headless` · `pure`

读一个账户与标的的下单表单（只读）

**调用示例**

```json
{
  "name": "executor.read_order_form",
  "args": {
    "executorSessionId": "es_demo",
    "accountId": "acct_demo",
    "instrument": {
      "venue": "tencent",
      "market": "stock",
      "ticker": "600519"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accountId",
    "instrument"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，从 executor.list_sessions 取"
    },
    "accountId": {
      "type": "string",
      "description": "会话内的账户 id，从 executor.list_accounts 取"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "form": {
      "type": [
        "object",
        "null"
      ]
    }
  },
  "required": [
    "form"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`executor.list_accounts`](#action-executor-list_accounts)、[`executor.read_market`](#action-executor-read_market)、[`executor.list_actions`](#action-executor-list_actions)

**executor.read_paths · 读执行会话的落盘路径**

`host` · `headless` · `pure`

读执行会话的落盘路径（sqlite/锁）

**调用示例**

```json
{
  "name": "executor.read_paths",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "workspace": {
      "type": "string"
    },
    "directory": {
      "type": "string"
    },
    "sqlite": {
      "type": "string"
    },
    "wal": {
      "type": "string"
    },
    "shm": {
      "type": "string"
    },
    "lock": {
      "type": "string"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "schema": {
      "type": "object"
    }
  },
  "required": [
    "executorSessionId"
  ],
  "additionalProperties": false
}
```

**executor.read_snapshot · 读执行会话视图**

`host` · `headless` · `pure`

读执行会话视图（默认精简）

**调用示例**

```json
{
  "name": "executor.read_snapshot",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 全量视图"
    },
    "include": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "strategyReports",
          "actions",
          "activity",
          "turns",
          "positions"
        ]
      },
      "description": "positions 展开全部持仓，strategyReports 为策略主动上报的最近记录"
    },
    "limit": {
      "type": "number",
      "description": "orders/fills/inbox 的尾页条数；缺省 20，上限 200"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "accounts": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "positions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "orders": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "inbox": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "executors": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "title": {
      "type": "string"
    },
    "strategyId": {
      "type": "string"
    },
    "strategies": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "strategyReports": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "clock": {
      "type": "object"
    },
    "portfolio": {
      "type": "object"
    },
    "connectivity": {
      "type": "object"
    },
    "link": {
      "type": "object"
    },
    "policy": {
      "type": "object"
    },
    "activity": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "turns": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "history": {
      "type": "object"
    },
    "reconcile": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "counts": {
      "type": "object"
    },
    "fills": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "approvals": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "subscriptions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "injects": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "attention": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "executorSessionId"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.list_actions`](#action-executor-list_actions)、[`executor.list_inbox`](#action-executor-list_inbox)、[`executor.submit`](#action-executor-submit)

**executor.reconcile · 与 venue 对账一个执行会话**

`host` · `display` · `pure`

**调用示例**

```json
{
  "name": "executor.reconcile",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "checked": {
      "type": "integer"
    },
    "drift": {
      "type": "integer"
    },
    "resolved": {
      "type": "integer"
    },
    "failed": {
      "type": "integer"
    }
  },
  "required": [
    "checked",
    "drift",
    "resolved",
    "failed"
  ],
  "additionalProperties": false,
  "description": "一轮对账的计数"
}
```

可能的错误码包括 `bad-args`。

相关动作 [`executor.read_snapshot`](#action-executor-read_snapshot)

**executor.seed_positions · 把纸面执行会话设成一份持仓快照**

`host` · `display` · `mutable`

把纸面执行会话设成一份持仓快照（复刻持仓）

**调用示例**

```json
{
  "name": "executor.seed_positions",
  "args": {
    "executorSessionId": "es_xxx",
    "accounts": [
      {
        "accountId": "paper:es_xxx:paper-tencent-stock",
        "cash": 80,
        "positions": [
          {
            "instrument": {
              "venue": "tencent",
              "ticker": "603667",
              "market": "stock"
            },
            "qty": 2200,
            "avgPrice": 52.405,
            "sellableQty": 2200
          }
        ]
      }
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "accounts"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "刚创建、还没有成交的纸面执行会话 id。"
    },
    "accounts": {
      "type": "array",
      "minItems": 1,
      "description": "要复刻的账户快照；必须覆盖这条会话里的每个账户，每个 accountId 只出现一次。",
      "items": {
        "type": "object",
        "required": [
          "accountId",
          "cash",
          "positions"
        ],
        "properties": {
          "accountId": {
            "type": "string",
            "description": "会话里的账户 id（executor.read_snapshot.accounts[].accountId）。"
          },
          "cash": {
            "type": "number",
            "description": "该账户当前的可用现金（不是初始资金）。"
          },
          "positions": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "instrument",
                "qty",
                "avgPrice"
              ],
              "properties": {
                "instrument": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "venue",
                    "market",
                    "ticker"
                  ],
                  "description": "取自 data.search_instrument 的 rows[].instrument",
                  "properties": {
                    "venue": {
                      "type": "string",
                      "maxLength": 32,
                      "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
                    },
                    "market": {
                      "type": "string",
                      "maxLength": 64,
                      "description": "规范市场键，如 stock、etf、spot、linear-usdt"
                    },
                    "ticker": {
                      "type": "string",
                      "maxLength": 128,
                      "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
                    }
                  }
                },
                "qty": {
                  "type": "number",
                  "description": "持仓数量（股 / 份），不是手数。"
                },
                "avgPrice": {
                  "type": "number",
                  "description": "券商成本价；不要填现价。"
                },
                "sellableQty": {
                  "type": "number",
                  "description": "当前可卖数量；缺省 = qty − todayQty。"
                },
                "todayQty": {
                  "type": "number",
                  "description": "今日买入、受 T+1 锁定的数量；缺省 0。"
                },
                "frozenQty": {
                  "type": "number",
                  "description": "挂单冻结的数量；缺省 0。"
                },
                "markPrice": {
                  "type": "number",
                  "description": "快照时的现价；缺省按当前行情标记。"
                }
              }
            }
          }
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "status": {
      "type": "string"
    },
    "asOfSeq": {
      "type": "integer"
    },
    "accounts": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "positions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "orders": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "actions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "inbox": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "executors": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "title": {
      "type": "string"
    },
    "strategyId": {
      "type": "string"
    },
    "strategies": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "strategyReports": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "clock": {
      "type": "object"
    },
    "portfolio": {
      "type": "object"
    },
    "connectivity": {
      "type": "object"
    },
    "link": {
      "type": "object"
    },
    "policy": {
      "type": "object"
    },
    "activity": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "turns": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "history": {
      "type": "object"
    },
    "reconcile": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "counts": {
      "type": "object"
    },
    "fills": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "approvals": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "subscriptions": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "injects": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "attention": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "executorSessionId"
  ],
  "additionalProperties": false,
  "description": "同 executor.read_snapshot：seed 完成后重新读到的会话视图"
}
```

可能的错误码包括 `bad-args`、`executor-not-seedable`、`executor-session-not-empty`、`executor-session-not-running`。

相关动作 [`executor.read_snapshot`](#action-executor-read_snapshot)

**executor.stop · 停止一个执行会话**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.stop",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    }
  },
  "required": [
    "ok"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.list_sessions`](#action-executor-list_sessions)

**executor.submit · 提交一个执行会话 action**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.submit",
  "args": {
    "executorSessionId": "es_xxx",
    "actionName": "order.place",
    "target": {
      "kind": "executor",
      "executorId": "paper:binance:linear-usdt",
      "accountId": "paper:paper-binance-linear-usdt-20261207f",
      "pluginId": "binance",
      "mode": "paper",
      "kindLabel": "perp"
    },
    "actionArgs": {
      "instrument": {
        "venue": "binance",
        "ticker": "NVDAUSDT",
        "market": "linear-usdt"
      },
      "side": "buy",
      "type": "limit",
      "qty": "0.5",
      "price": "130"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId",
    "actionName",
    "target"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "description": "执行会话 id，例如 es_xxx；先用 executor.create 或 executor.list_sessions 拿。"
    },
    "actionId": {
      "type": "string",
      "description": "幂等键；省略时由宿主生成。"
    },
    "actionName": {
      "type": "string",
      "description": "要提交的 action 名；用 executor.list_actions 列出这条会话能用的名字。"
    },
    "target": {
      "type": "object",
      "description": "执行体；用 executor.list_actions 里同名 action 的 target 原样抄。",
      "required": [
        "kind"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "executor",
            "compose"
          ],
          "description": "executor=账户动作，compose=会话动作（订阅/触发器）"
        },
        "executorId": {
          "type": "string",
          "description": "kind=executor 时必填，例如 paper:binance:linear-usdt。"
        },
        "accountId": {
          "type": "string",
          "description": "kind=executor 时必填，例如 paper:paper-binance-linear-usdt-20261207f。"
        },
        "pluginId": {
          "type": "string"
        },
        "mode": {
          "type": "string"
        },
        "kindLabel": {
          "type": "string"
        }
      }
    },
    "actionArgs": {
      "type": "object",
      "additionalProperties": true,
      "description": "被提交 action 自己的参数；形状看 executor.list_actions 里那条 action 的 inputSchema。"
    },
    "actor": {
      "type": "string",
      "enum": [
        "agent",
        "human",
        "loop",
        "automation"
      ]
    },
    "agentSessionId": {
      "type": "string"
    },
    "admission": {
      "type": "string",
      "enum": [
        "next-step",
        "immediate",
        "next-turn",
        "inject"
      ]
    },
    "rationale": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "ok",
    "actionId",
    "status"
  ],
  "description": "受理回执；真正成交与否看 executor.read_snapshot 的 positions / orders",
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "actionId": {
      "type": "string"
    },
    "status": {
      "type": "string",
      "enum": [
        "queued",
        "accepted",
        "rejected"
      ]
    }
  }
}
```

可能的错误码包括 `bad-args`、`action-unknown`、`blocked-session`、`unknown-path`、`timeout`。

相关动作 [`executor.read_snapshot`](#action-executor-read_snapshot)、[`executor.list_inbox`](#action-executor-list_inbox)、[`executor.list_orders`](#action-executor-list_orders)

**executor.subscribe · 订阅执行会话的信号、账户或行情**

`host` · `headless` · `mutable`

订阅执行会话的信号、账户或行情。提交后用 executor.list_subscriptions 查询订阅号

**调用示例**

```json
{
  "name": "executor.subscribe",
  "args": {
    "executorSessionId": "es_1",
    "datasetId": "dsh-invest:session-signals"
  }
}
```

```json
{
  "name": "executor.subscribe",
  "args": {
    "executorSessionId": "es_1",
    "kind": "orders"
  }
}
```

```json
{
  "name": "executor.subscribe",
  "args": {
    "executorSessionId": "es_1",
    "kind": "bars",
    "instrument": {
      "venue": "binance",
      "market": "spot",
      "ticker": "BTCUSDT"
    },
    "timeframe": "1m"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "executorSessionId"
  ],
  "description": "选择 datasetId、sceneId 或 kind 之一。K 线只推收线，行情和普通数据集、场景每分钟合计最多通知一次。",
  "oneOf": [
    {
      "required": [
        "datasetId"
      ]
    },
    {
      "required": [
        "sceneId"
      ]
    },
    {
      "required": [
        "kind"
      ]
    }
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "minLength": 1,
      "description": "已通过 executor.create 或 executor.link 关联的执行会话"
    },
    "datasetId": {
      "type": "string",
      "minLength": 1,
      "description": "执行信号用 dsh-invest:session-signals，成交提示用 dsh-invest:session-execution-events"
    },
    "sceneId": {
      "type": "string",
      "minLength": 1,
      "description": "取自 data.search_scene"
    },
    "params": {
      "type": "object",
      "additionalProperties": true,
      "description": "仅普通数据集或场景，按资源定义填写，工作区与会话由宿主绑定"
    },
    "kind": {
      "type": "string",
      "enum": [
        "bars",
        "alerts",
        "orders",
        "positions",
        "balance",
        "myTrades"
      ],
      "description": "bars 必填 instrument、timeframe，alerts 可选 alertId"
    },
    "instrument": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "venue",
        "market",
        "ticker"
      ],
      "description": "取自 data.search_instrument 的 rows[].instrument",
      "properties": {
        "venue": {
          "type": "string",
          "maxLength": 32,
          "description": "数据源或交易所 id，如 tencent、binance、ccxt.okx"
        },
        "market": {
          "type": "string",
          "maxLength": 64,
          "description": "规范市场键，如 stock、etf、spot、linear-usdt"
        },
        "ticker": {
          "type": "string",
          "maxLength": 128,
          "description": "源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT"
        }
      }
    },
    "timeframe": {
      "type": "string",
      "minLength": 1,
      "description": "K 线周期，例如 1m、1h、1d"
    },
    "alertId": {
      "type": "string",
      "minLength": 1
    },
    "accountId": {
      "type": "string",
      "minLength": 1,
      "description": "筛选会话内的账户流或成交提示"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "ok",
    "actionId",
    "status"
  ],
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "actionId": {
      "type": "string",
      "minLength": 1
    },
    "status": {
      "const": "queued"
    },
    "code": {
      "type": "string",
      "minLength": 1
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`unknown-path`、`superseded`。

相关动作 [`executor.list_subscriptions`](#action-executor-list_subscriptions)、[`executor.unsubscribe`](#action-executor-unsubscribe)

**executor.unlink · 解除 Agent 或策略实例关联**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "executor.unlink",
  "args": {
    "executorSessionId": "es_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "executorSessionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    },
    "strategy": {
      "type": "object",
      "required": [
        "kind",
        "strategySessionId"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "strategy"
          ]
        },
        "strategySessionId": {
          "type": "string"
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ok": {
      "type": "boolean"
    }
  },
  "required": [
    "ok"
  ],
  "additionalProperties": false
}
```

相关动作 [`executor.link`](#action-executor-link)

**executor.unsubscribe · 退订当前 Agent 在指定执行会话内已打开的订阅**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "executor.unsubscribe",
  "args": {
    "executorSessionId": "es_1",
    "subscriptionId": "sub_1"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "executorSessionId",
    "subscriptionId"
  ],
  "properties": {
    "executorSessionId": {
      "type": "string",
      "minLength": 1,
      "description": "已通过 executor.create 或 executor.link 关联的执行会话"
    },
    "subscriptionId": {
      "type": "string",
      "minLength": 1
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "ok",
    "actionId",
    "status"
  ],
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "actionId": {
      "type": "string",
      "minLength": 1
    },
    "status": {
      "const": "queued"
    },
    "code": {
      "type": "string",
      "minLength": 1
    }
  }
}
```

可能的错误码包括 `bad-args`、`blocked-session`、`data-unavailable`、`unknown-path`、`superseded`。

相关动作 [`executor.list_subscriptions`](#action-executor-list_subscriptions)、[`executor.subscribe`](#action-executor-subscribe)

## 设置与服务（10）

**network.egress_ip · 探测宿主出口 IP**

`host` · `headless` · `pure`

探测宿主出口 IP（填交易所白名单用）

**调用示例**

```json
{
  "name": "network.egress_ip",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "ip": {
      "type": "string"
    },
    "ipv4": {
      "type": "string"
    },
    "ipv6": {
      "type": "string"
    },
    "source": {
      "type": "string"
    },
    "at": {
      "type": "integer"
    }
  },
  "required": [
    "ip",
    "source",
    "at"
  ],
  "additionalProperties": false
}
```

**profile.get · 读取用户初步投资画像**

`host` · `headless` · `pure` · `5000 ms`

读取用户初步投资画像（首次引导问卷的产物）

**调用示例**

```json
{
  "name": "profile.get",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "exists": {
      "type": "boolean"
    },
    "profile": {
      "type": "object"
    }
  },
  "required": [
    "exists"
  ],
  "additionalProperties": false,
  "description": "投资画像"
}
```

相关动作 [`profile.set`](#action-profile-set)

**profile.set · 写入用户初步投资画像**

`host` · `headless` · `mutable` · `5000 ms`

写入用户初步投资画像（整份替换；未回答的字段缺席，不填默认值）

**调用示例**

```json
{
  "name": "profile.set",
  "args": {
    "profile": {
      "version": 1,
      "updatedAt": "2026-01-01T00:00:00Z",
      "markets": [
        "cn"
      ],
      "goal": "research"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "profile"
  ],
  "properties": {
    "profile": {
      "type": "object",
      "properties": {
        "version": {
          "type": "integer",
          "enum": [
            1
          ]
        },
        "updatedAt": {
          "type": "string"
        },
        "markets": {
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "cn",
              "us",
              "crypto",
              "hk",
              "prediction"
            ]
          }
        },
        "goal": {
          "type": "string",
          "enum": [
            "watch",
            "research",
            "paper-trade",
            "browse"
          ]
        },
        "experience": {
          "type": "string",
          "enum": [
            "new",
            "some",
            "pro"
          ]
        },
        "horizon": {
          "type": "string",
          "enum": [
            "intraday",
            "swing",
            "long"
          ]
        },
        "risk": {
          "type": "string",
          "enum": [
            "conservative",
            "balanced",
            "aggressive"
          ]
        },
        "style": {
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "technical",
              "fundamental",
              "news",
              "social"
            ]
          }
        },
        "paperCapital": {
          "type": "object",
          "required": [
            "currency",
            "amount"
          ],
          "properties": {
            "currency": {
              "type": "string"
            },
            "amount": {
              "type": "number"
            }
          }
        },
        "notes": {
          "type": "string"
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "profile": {
      "type": "object"
    }
  },
  "required": [
    "profile"
  ],
  "additionalProperties": false
}
```

相关动作 [`profile.get`](#action-profile-get)

**settings.configure_provider · 写一个 provider 的配置**

`host` · `headless` · `mutable`

写一个 provider 的配置（含 API Key）

**调用示例**

```json
{
  "name": "settings.configure_provider",
  "args": {
    "providerId": "binance",
    "values": {
      "apiKey": "…",
      "secret": "…"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "providerId",
    "values"
  ],
  "properties": {
    "providerId": {
      "type": "string"
    },
    "values": {
      "type": "object",
      "additionalProperties": {
        "type": [
          "string",
          "boolean",
          "number"
        ]
      },
      "description": "键名和取值见 settings.list_providers({providerId}) 的 fields"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "providerId": {
      "type": "string"
    },
    "configured": {
      "type": "boolean"
    },
    "fields": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "label": {
      "type": "object"
    },
    "description": {
      "type": "object"
    },
    "plugin": {
      "type": "string"
    },
    "values": {
      "type": "object"
    },
    "secrets": {
      "type": "object"
    },
    "writable": {
      "type": "boolean"
    }
  },
  "required": [
    "providerId",
    "configured",
    "fields"
  ],
  "additionalProperties": false,
  "description": "配置结果；secret 只写不读"
}
```

可能的错误码包括 `bad-args`。

相关动作 [`settings.list_providers`](#action-settings-list_providers)、[`account.test`](#action-account-test)

**settings.configure_source · 修改已有内置源或自定义源的开关与地址**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "settings.configure_source",
  "args": {
    "sourceId": "custom_source_id",
    "enabled": true
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "sourceId"
  ],
  "properties": {
    "sourceId": {
      "type": "string"
    },
    "enabled": {
      "type": "boolean"
    },
    "baseUrl": {
      "type": "string"
    },
    "urlTemplate": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "settings": {
      "type": "object",
      "properties": {
        "schemaVersion": {
          "type": "integer"
        },
        "builtins": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "custom": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "exchanges": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "exchangeSources": {
          "type": "array",
          "items": {
            "type": "object"
          }
        },
        "proxy": {
          "type": "object"
        },
        "general": {
          "type": "object"
        },
        "replay": {
          "type": "object"
        }
      },
      "required": [
        "schemaVersion",
        "builtins",
        "custom",
        "exchanges",
        "exchangeSources",
        "proxy",
        "general",
        "replay"
      ],
      "additionalProperties": false
    },
    "source": {
      "type": "object"
    }
  },
  "required": [
    "settings",
    "source"
  ],
  "additionalProperties": false,
  "description": "更新后的设置与数据源"
}
```

可能的错误码包括 `bad-args`。

相关动作 [`settings.list_sources`](#action-settings-list_sources)、[`settings.configure_provider`](#action-settings-configure_provider)、[`account.test`](#action-account-test)

**settings.get · 读全局设置、数据源和当前工作区代理**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "settings.get",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object"
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "schemaVersion": {
      "type": "integer"
    },
    "builtins": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "custom": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "exchanges": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "exchangeSources": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "proxy": {
      "type": "object"
    },
    "general": {
      "type": "object"
    },
    "replay": {
      "type": "object"
    }
  },
  "required": [
    "schemaVersion",
    "builtins",
    "custom",
    "exchanges",
    "exchangeSources",
    "proxy",
    "general",
    "replay"
  ],
  "additionalProperties": false
}
```

相关动作 [`settings.set`](#action-settings-set)

**settings.list_providers · 列出 provider 配置**

`host` · `headless` · `pure`

列出 provider 配置(默认只给 id/label/是否已配置;字段与值用 providerId 或 detail:"full";query 也匹配字段的 env 名)

**调用示例**

```json
{
  "name": "settings.list_providers",
  "args": {}
}
```

```json
{
  "name": "settings.list_providers",
  "args": {
    "providerId": "lixinger"
  }
}
```

```json
{
  "name": "settings.list_providers",
  "args": {
    "query": "binance",
    "detail": "full"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "providerId": {
      "type": "string",
      "description": "只看这一个 provider(完整字段、值、脱敏后的 secret 状态)"
    },
    "query": {
      "type": "string",
      "description": "按 id / 双语名 / 插件名 / 字段的 env 名子串过滤"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "description": "每页条数,默认 20,最大 100"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 整页完整字段"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "providers",
    "errors",
    "revision"
  ],
  "properties": {
    "providers": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "total": {
      "type": "integer"
    },
    "counts": {
      "type": "object",
      "properties": {
        "total": {
          "type": "integer"
        },
        "configured": {
          "type": "integer"
        }
      }
    },
    "errors": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "revision": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    }
  }
}
```

相关动作 [`settings.configure_provider`](#action-settings-configure_provider)

**settings.list_sources · 列出已注册的插件源和内置源，自定义源见 settings.get 的 custom**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "settings.list_sources",
  "args": {
    "query": "tencent"
  }
}
```

```json
{
  "name": "settings.list_sources",
  "args": {
    "marketType": "spot"
  }
}
```

```json
{
  "name": "settings.list_sources",
  "args": {
    "assetClass": "crypto",
    "limit": 50
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string"
    },
    "assetClass": {
      "type": "string"
    },
    "marketType": {
      "type": "string"
    },
    "builtin": {
      "type": "boolean"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "description": "每页条数,默认 20,最大 200"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "total",
    "sources"
  ],
  "properties": {
    "total": {
      "type": "integer",
      "description": "过滤后的数据源总数"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "limit": {
      "type": "integer"
    },
    "counts": {
      "type": "object",
      "description": "全量(不受分页影响)的分布,用来决定往哪类收窄",
      "properties": {
        "builtin": {
          "type": "integer"
        },
        "plugin": {
          "type": "integer"
        },
        "byAssetClass": {
          "type": "object"
        },
        "byMarketType": {
          "type": "object"
        }
      }
    },
    "sources": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "label": {
            "type": "object",
            "description": "{zh,en}"
          },
          "builtin": {
            "type": "boolean"
          },
          "configurable": {
            "type": "boolean",
            "description": "能否调用 settings.configure_source 修改该源。插件配置另查 settings.list_providers"
          },
          "assetClass": {
            "type": "string"
          },
          "marketType": {
            "type": "string"
          }
        }
      }
    },
    "nextCursor": {
      "type": "string",
      "description": "还有下一页时给下一次的 cursor"
    },
    "hint": {
      "type": "string"
    }
  }
}
```

相关动作 [`settings.get`](#action-settings-get)、[`settings.configure_source`](#action-settings-configure_source)、[`settings.list_providers`](#action-settings-list_providers)

**settings.set · 按顶层字段合并设置，数组整份替换，代理仅作用于当前工作区**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "settings.set",
  "args": {
    "settings": {
      "general": {
        "compact": true
      }
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "settings"
  ],
  "properties": {
    "settings": {
      "type": "object",
      "properties": {
        "schemaVersion": {
          "type": "integer"
        },
        "general": {
          "type": "object",
          "properties": {
            "compact": {
              "type": "boolean"
            }
          }
        },
        "replay": {
          "type": "object",
          "properties": {
            "intervalMs": {
              "type": "integer"
            },
            "autoPlay": {
              "type": "boolean"
            },
            "watermark": {
              "type": "boolean"
            }
          }
        },
        "proxy": {
          "type": "object",
          "properties": {
            "enabled": {
              "type": "boolean"
            },
            "url": {
              "type": "string"
            }
          }
        },
        "builtins": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "sourceId"
            ],
            "properties": {
              "sourceId": {
                "type": "string"
              },
              "label": {
                "type": "string"
              },
              "enabled": {
                "type": "boolean"
              },
              "proxy": {
                "type": "object",
                "properties": {
                  "mode": {
                    "type": "string",
                    "enum": [
                      "global",
                      "none",
                      "custom"
                    ]
                  },
                  "url": {
                    "type": "string"
                  }
                }
              },
              "baseUrl": {
                "type": "string"
              }
            }
          }
        },
        "custom": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "sourceId"
            ],
            "properties": {
              "sourceId": {
                "type": "string"
              },
              "label": {
                "type": "string"
              },
              "enabled": {
                "type": "boolean"
              },
              "proxy": {
                "type": "object",
                "properties": {
                  "mode": {
                    "type": "string",
                    "enum": [
                      "global",
                      "none",
                      "custom"
                    ]
                  },
                  "url": {
                    "type": "string"
                  }
                }
              },
              "urlTemplate": {
                "type": "string"
              }
            }
          }
        },
        "exchangeSources": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "sourceId"
            ],
            "properties": {
              "sourceId": {
                "type": "string"
              },
              "label": {
                "type": "string"
              },
              "enabled": {
                "type": "boolean"
              },
              "proxy": {
                "type": "object",
                "properties": {
                  "mode": {
                    "type": "string",
                    "enum": [
                      "global",
                      "none",
                      "custom"
                    ]
                  },
                  "url": {
                    "type": "string"
                  }
                }
              },
              "baseUrl": {
                "type": "string"
              },
              "connectionId": {
                "type": "string"
              },
              "exchangeId": {
                "type": "string"
              },
              "market": {
                "type": "string"
              }
            }
          }
        },
        "exchanges": {
          "type": "array",
          "items": {
            "type": "object",
            "required": [
              "connectionId"
            ],
            "properties": {
              "connectionId": {
                "type": "string"
              },
              "exchangeId": {
                "type": "string"
              },
              "exchangeLabel": {
                "type": "string"
              },
              "mode": {
                "type": "string"
              },
              "label": {
                "type": "string"
              },
              "createdAt": {
                "type": "number"
              },
              "updatedAt": {
                "type": "number"
              },
              "credentialHint": {
                "type": "string"
              },
              "proxy": {
                "type": "object",
                "properties": {
                  "mode": {
                    "type": "string",
                    "enum": [
                      "global",
                      "none",
                      "custom"
                    ]
                  },
                  "url": {
                    "type": "string"
                  }
                }
              },
              "sourceIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "accountIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "capabilities": {
                "type": "array",
                "items": {
                  "type": "object",
                  "required": [
                    "capabilityId"
                  ],
                  "properties": {
                    "capabilityId": {
                      "type": "string"
                    },
                    "label": {
                      "type": "string"
                    },
                    "kind": {
                      "type": "string"
                    },
                    "market": {
                      "type": "string"
                    },
                    "available": {
                      "type": "boolean"
                    },
                    "state": {
                      "type": "string"
                    },
                    "message": {
                      "type": "string"
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "schemaVersion": {
      "type": "integer"
    },
    "builtins": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "custom": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "exchanges": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "exchangeSources": {
      "type": "array",
      "items": {
        "type": "object"
      }
    },
    "proxy": {
      "type": "object"
    },
    "general": {
      "type": "object"
    },
    "replay": {
      "type": "object"
    }
  },
  "required": [
    "schemaVersion",
    "builtins",
    "custom",
    "exchanges",
    "exchangeSources",
    "proxy",
    "general",
    "replay"
  ],
  "additionalProperties": false,
  "description": "写入后的设置"
}
```

可能的错误码包括 `stale-revision`。

相关动作 [`settings.get`](#action-settings-get)

**update.check · 检查投资插件**

`host` · `headless` · `pure`

检查投资插件（提供首页的 bundle）是否有新版本

**调用示例**

```json
{
  "name": "update.check",
  "args": {
    "force": false
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "force": {
      "type": "boolean"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "check": {
      "type": "object",
      "properties": {
        "state": {
          "type": "string"
        },
        "bundle": {
          "type": "object"
        },
        "latest": {
          "type": "string"
        },
        "reason": {
          "type": "string"
        },
        "code": {
          "type": "string"
        },
        "message": {
          "type": "string"
        }
      },
      "required": [
        "state"
      ],
      "additionalProperties": false
    },
    "channel": {
      "type": "string"
    },
    "checkedAt": {
      "type": "number"
    },
    "cached": {
      "type": "boolean"
    }
  },
  "required": [
    "check",
    "channel",
    "checkedAt",
    "cached"
  ],
  "additionalProperties": false,
  "description": "版本比较结果"
}
```

## 提醒与自动化（14）

**schedule.event_alert.create · Create an event reminder**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.event_alert.create",
  "args": {
    "title": "回购公告",
    "payload": {
      "spec": {
        "title": "回购公告",
        "query": "股份回购",
        "everyMs": 3600000,
        "lookbackMs": 86400000
      }
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "title": {
      "type": "string",
      "description": "Task title (1..120 chars)"
    },
    "workspace": {
      "type": "string",
      "description": "Absolute workspace path"
    },
    "payload": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "type": "object",
      "properties": {
        "spec": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "query": {
              "type": "string",
              "minLength": 1,
              "maxLength": 2000
            },
            "instruments": {
              "maxItems": 50,
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "venue": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64
                  },
                  "ticker": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 128
                  },
                  "market": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64
                  },
                  "assetClass": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 32
                  },
                  "family": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 32
                  }
                },
                "required": [
                  "venue",
                  "ticker"
                ],
                "additionalProperties": false
              }
            },
            "sourceIds": {
              "maxItems": 24,
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 64
              }
            },
            "everyMs": {
              "type": "integer",
              "minimum": 60000,
              "maximum": 86400000,
              "multipleOf": 60000
            },
            "lookbackMs": {
              "type": "integer",
              "minimum": 60000,
              "maximum": 2592000000
            },
            "locale": {
              "type": "string",
              "enum": [
                "zh",
                "en"
              ]
            },
            "agentSessionIds": {
              "maxItems": 16,
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 256
              }
            },
            "judge": {
              "type": "object",
              "properties": {
                "keywords": {
                  "maxItems": 64,
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64
                  }
                },
                "prompt": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 4000
                },
                "modelProvider": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 64
                },
                "modelName": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 128
                }
              },
              "additionalProperties": false
            }
          },
          "required": [
            "title",
            "query",
            "everyMs",
            "lookbackMs"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "spec"
      ],
      "additionalProperties": false
    },
    "timing": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "oneOf": [
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "cron"
            },
            "expression": {
              "type": "string",
              "minLength": 1
            },
            "timeZone": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "expression",
            "timeZone"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "rrule"
            },
            "rrule": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "rrule"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "once"
            },
            "at": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$"
            }
          },
          "required": [
            "kind",
            "at"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "every"
            },
            "everyMs": {
              "type": "integer",
              "minimum": 60000,
              "maximum": 86400000,
              "multipleOf": 60000
            },
            "anchor": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$"
            }
          },
          "required": [
            "kind",
            "everyMs",
            "anchor"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "daily"
            },
            "time": {
              "type": "string",
              "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
            },
            "timeZone": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "time",
            "timeZone"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "weekly"
            },
            "time": {
              "type": "string",
              "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
            },
            "weekdays": {
              "minItems": 1,
              "maxItems": 7,
              "type": "array",
              "items": {
                "type": "integer",
                "minimum": 0,
                "maximum": 6
              }
            },
            "timeZone": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "time",
            "weekdays",
            "timeZone"
          ],
          "additionalProperties": false
        }
      ]
    }
  },
  "required": [
    "title",
    "payload"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "handler": {
      "type": "string"
    },
    "lastResult": {
      "type": "object"
    },
    "disabledReason": {
      "type": "string"
    },
    "nextAttemptAt": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    },
    "workspace": {
      "type": "string"
    },
    "rule": {
      "type": "object"
    },
    "scheduledAt": {
      "type": "string"
    },
    "failures": {
      "type": "integer"
    },
    "nextAt": {
      "type": "string"
    },
    "createdAt": {
      "type": "string"
    },
    "payload": {
      "type": "object"
    },
    "timing": {
      "type": "object"
    },
    "status": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "taskId",
    "handler",
    "title",
    "status",
    "payload",
    "timing"
  ],
  "additionalProperties": false
}
```

**schedule.event_alert.list · List event reminders**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "schedule.event_alert.list",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "status": {
      "type": "string",
      "enum": [
        "active",
        "paused",
        "ended",
        "all"
      ]
    },
    "query": {
      "type": "string"
    }
  },
  "required": []
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "tasks": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "taskId": {
            "type": "string"
          },
          "title": {
            "type": "string"
          },
          "handler": {
            "type": "string"
          },
          "lastResult": {
            "type": "object"
          },
          "disabledReason": {
            "type": "string"
          },
          "nextAttemptAt": {
            "type": "string"
          },
          "agentSessionId": {
            "type": "string"
          },
          "workspace": {
            "type": "string"
          },
          "rule": {
            "type": "object"
          },
          "scheduledAt": {
            "type": "string"
          },
          "failures": {
            "type": "integer"
          },
          "nextAt": {
            "type": "string"
          },
          "createdAt": {
            "type": "string"
          },
          "payload": {
            "type": "object"
          },
          "timing": {
            "type": "object"
          },
          "status": {
            "type": "string"
          },
          "updatedAt": {
            "type": "string"
          }
        },
        "required": [
          "taskId",
          "handler",
          "title",
          "status",
          "payload",
          "timing"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "tasks"
  ],
  "additionalProperties": false
}
```

**schedule.event_alert.pause · Pause an event reminder**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.event_alert.pause",
  "args": {
    "taskId": "task_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string",
      "description": "Task id"
    },
    "expectedUpdatedAt": {
      "type": "string",
      "description": "Last observed updatedAt for optimistic concurrency"
    }
  },
  "required": [
    "taskId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "handler": {
      "type": "string"
    },
    "lastResult": {
      "type": "object"
    },
    "disabledReason": {
      "type": "string"
    },
    "nextAttemptAt": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    },
    "workspace": {
      "type": "string"
    },
    "rule": {
      "type": "object"
    },
    "scheduledAt": {
      "type": "string"
    },
    "failures": {
      "type": "integer"
    },
    "nextAt": {
      "type": "string"
    },
    "createdAt": {
      "type": "string"
    },
    "payload": {
      "type": "object"
    },
    "timing": {
      "type": "object"
    },
    "status": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "taskId",
    "handler",
    "title",
    "status",
    "payload",
    "timing"
  ],
  "additionalProperties": false
}
```

**schedule.event_alert.read_history · 读取事件提醒及运行记录**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "schedule.event_alert.read_history",
  "args": {
    "taskId": "task_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string",
      "description": "Task id"
    }
  },
  "required": [
    "taskId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "task": {
      "type": "object",
      "properties": {
        "taskId": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "handler": {
          "type": "string"
        },
        "lastResult": {
          "type": "object"
        },
        "disabledReason": {
          "type": "string"
        },
        "nextAttemptAt": {
          "type": "string"
        },
        "agentSessionId": {
          "type": "string"
        },
        "workspace": {
          "type": "string"
        },
        "rule": {
          "type": "object"
        },
        "scheduledAt": {
          "type": "string"
        },
        "failures": {
          "type": "integer"
        },
        "nextAt": {
          "type": "string"
        },
        "createdAt": {
          "type": "string"
        },
        "payload": {
          "type": "object"
        },
        "timing": {
          "type": "object"
        },
        "status": {
          "type": "string"
        },
        "updatedAt": {
          "type": "string"
        }
      },
      "required": [
        "taskId",
        "handler",
        "title",
        "status",
        "payload",
        "timing"
      ],
      "additionalProperties": false
    },
    "runs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "runId": {
            "type": "string"
          },
          "taskId": {
            "type": "string"
          },
          "trigger": {
            "type": "string"
          },
          "occurrenceAt": {
            "type": "string"
          },
          "ok": {
            "type": "boolean"
          },
          "durationMs": {
            "type": "number"
          },
          "startedAt": {
            "type": "string"
          },
          "finishedAt": {
            "type": "string"
          },
          "error": {
            "type": "string"
          }
        },
        "required": [
          "runId",
          "taskId",
          "ok",
          "trigger",
          "startedAt",
          "finishedAt"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "task",
    "runs"
  ],
  "additionalProperties": false
}
```

**schedule.event_alert.resume · Resume an event reminder**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.event_alert.resume",
  "args": {
    "taskId": "task_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string",
      "description": "Task id"
    },
    "expectedUpdatedAt": {
      "type": "string",
      "description": "Last observed updatedAt for optimistic concurrency"
    }
  },
  "required": [
    "taskId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "handler": {
      "type": "string"
    },
    "lastResult": {
      "type": "object"
    },
    "disabledReason": {
      "type": "string"
    },
    "nextAttemptAt": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    },
    "workspace": {
      "type": "string"
    },
    "rule": {
      "type": "object"
    },
    "scheduledAt": {
      "type": "string"
    },
    "failures": {
      "type": "integer"
    },
    "nextAt": {
      "type": "string"
    },
    "createdAt": {
      "type": "string"
    },
    "payload": {
      "type": "object"
    },
    "timing": {
      "type": "object"
    },
    "status": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "taskId",
    "handler",
    "title",
    "status",
    "payload",
    "timing"
  ],
  "additionalProperties": false
}
```

**schedule.event_alert.run · Run an event reminder now**

`host` · `headless` · `mutable` · `70000 ms`

**调用示例**

```json
{
  "name": "schedule.event_alert.run",
  "args": {
    "taskId": "task_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string",
      "description": "Task id"
    }
  },
  "required": [
    "taskId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "runId": {
      "type": "string"
    },
    "taskId": {
      "type": "string"
    },
    "trigger": {
      "type": "string"
    },
    "occurrenceAt": {
      "type": "string"
    },
    "ok": {
      "type": "boolean"
    },
    "durationMs": {
      "type": "number"
    },
    "startedAt": {
      "type": "string"
    },
    "finishedAt": {
      "type": "string"
    },
    "error": {
      "type": "string"
    }
  },
  "required": [
    "runId",
    "taskId",
    "ok",
    "trigger",
    "startedAt",
    "finishedAt"
  ],
  "additionalProperties": false
}
```

**schedule.event_alert.update · Update an event reminder**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.event_alert.update",
  "args": {
    "taskId": "task_demo",
    "title": "回购进展"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string",
      "description": "Task id"
    },
    "expectedUpdatedAt": {
      "type": "string",
      "description": "Last observed updatedAt for optimistic concurrency"
    },
    "title": {
      "type": "string"
    },
    "payload": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "type": "object",
      "properties": {
        "spec": {
          "type": "object",
          "properties": {
            "title": {
              "type": "string",
              "minLength": 1,
              "maxLength": 120
            },
            "query": {
              "type": "string",
              "minLength": 1,
              "maxLength": 2000
            },
            "instruments": {
              "maxItems": 50,
              "type": "array",
              "items": {
                "type": "object",
                "properties": {
                  "venue": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64
                  },
                  "ticker": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 128
                  },
                  "market": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64
                  },
                  "assetClass": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 32
                  },
                  "family": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 32
                  }
                },
                "required": [
                  "venue",
                  "ticker"
                ],
                "additionalProperties": false
              }
            },
            "sourceIds": {
              "maxItems": 24,
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 64
              }
            },
            "everyMs": {
              "type": "integer",
              "minimum": 60000,
              "maximum": 86400000,
              "multipleOf": 60000
            },
            "lookbackMs": {
              "type": "integer",
              "minimum": 60000,
              "maximum": 2592000000
            },
            "locale": {
              "type": "string",
              "enum": [
                "zh",
                "en"
              ]
            },
            "agentSessionIds": {
              "maxItems": 16,
              "type": "array",
              "items": {
                "type": "string",
                "minLength": 1,
                "maxLength": 256
              }
            },
            "judge": {
              "type": "object",
              "properties": {
                "keywords": {
                  "maxItems": 64,
                  "type": "array",
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 64
                  }
                },
                "prompt": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 4000
                },
                "modelProvider": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 64
                },
                "modelName": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 128
                }
              },
              "additionalProperties": false
            }
          },
          "required": [
            "title",
            "query",
            "everyMs",
            "lookbackMs"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "spec"
      ],
      "additionalProperties": false
    },
    "timing": {
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "oneOf": [
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "cron"
            },
            "expression": {
              "type": "string",
              "minLength": 1
            },
            "timeZone": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "expression",
            "timeZone"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "rrule"
            },
            "rrule": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "rrule"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "once"
            },
            "at": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$"
            }
          },
          "required": [
            "kind",
            "at"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "every"
            },
            "everyMs": {
              "type": "integer",
              "minimum": 60000,
              "maximum": 86400000,
              "multipleOf": 60000
            },
            "anchor": {
              "type": "string",
              "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$"
            }
          },
          "required": [
            "kind",
            "everyMs",
            "anchor"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "daily"
            },
            "time": {
              "type": "string",
              "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
            },
            "timeZone": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "time",
            "timeZone"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "type": "string",
              "const": "weekly"
            },
            "time": {
              "type": "string",
              "pattern": "^([01]\\d|2[0-3]):[0-5]\\d$"
            },
            "weekdays": {
              "minItems": 1,
              "maxItems": 7,
              "type": "array",
              "items": {
                "type": "integer",
                "minimum": 0,
                "maximum": 6
              }
            },
            "timeZone": {
              "type": "string",
              "minLength": 1
            }
          },
          "required": [
            "kind",
            "time",
            "weekdays",
            "timeZone"
          ],
          "additionalProperties": false
        }
      ]
    },
    "workspace": {
      "type": [
        "string",
        "null"
      ],
      "description": "Absolute path; null clears to global"
    }
  },
  "required": [
    "taskId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "handler": {
      "type": "string"
    },
    "lastResult": {
      "type": "object"
    },
    "disabledReason": {
      "type": "string"
    },
    "nextAttemptAt": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    },
    "workspace": {
      "type": "string"
    },
    "rule": {
      "type": "object"
    },
    "scheduledAt": {
      "type": "string"
    },
    "failures": {
      "type": "integer"
    },
    "nextAt": {
      "type": "string"
    },
    "createdAt": {
      "type": "string"
    },
    "payload": {
      "type": "object"
    },
    "timing": {
      "type": "object"
    },
    "status": {
      "type": "string"
    },
    "updatedAt": {
      "type": "string"
    }
  },
  "required": [
    "taskId",
    "handler",
    "title",
    "status",
    "payload",
    "timing"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.create · Create a price alert**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.price_alert.create",
  "args": {
    "title": "价格提醒",
    "rule": {
      "instrument": {
        "venue": "tencent",
        "market": "stock",
        "ticker": "600519"
      },
      "direction": "above",
      "level": 100,
      "timeframe": "5m"
    }
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "title": {
      "type": "string",
      "description": "Alert title (1..120 chars)"
    },
    "rule": {
      "type": "object",
      "required": [
        "instrument",
        "direction",
        "level"
      ],
      "properties": {
        "instrument": {
          "type": "object",
          "required": [
            "venue",
            "ticker"
          ],
          "properties": {
            "venue": {
              "type": "string"
            },
            "market": {
              "type": "string"
            },
            "ticker": {
              "type": "string"
            }
          }
        },
        "timeframe": {
          "type": "string",
          "enum": [
            "1m",
            "5m",
            "15m",
            "30m",
            "1h"
          ],
          "default": "1m"
        },
        "direction": {
          "type": "string",
          "enum": [
            "above",
            "below"
          ]
        },
        "level": {
          "type": "number"
        },
        "assetClass": {
          "type": "string"
        },
        "venueLabel": {
          "type": "object",
          "required": [
            "zh",
            "en"
          ],
          "properties": {
            "zh": {
              "type": "string"
            },
            "en": {
              "type": "string"
            }
          }
        }
      }
    },
    "agentSessionIds": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "Agent session ids to deliver to; omit → caller session, [] → record only"
    },
    "workspace": {
      "type": "string"
    },
    "locale": {
      "type": "string",
      "enum": [
        "zh",
        "en"
      ]
    }
  },
  "required": [
    "title",
    "rule"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "rule": {
          "type": "object"
        },
        "agentSessionIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "enabled": {
          "type": "boolean"
        },
        "createdAt": {
          "type": "string"
        },
        "updatedAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "rule",
        "enabled"
      ],
      "additionalProperties": false
    },
    "status": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "attempts": {
          "type": "integer"
        },
        "transport": {
          "type": "string"
        },
        "lastBarAt": {
          "type": "string"
        },
        "lastClose": {
          "type": "number"
        },
        "lastError": {
          "type": "string"
        },
        "retryAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "state",
        "attempts"
      ],
      "additionalProperties": false
    },
    "lastEvent": {
      "type": "object"
    }
  },
  "required": [
    "record",
    "status"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.list · List price alerts**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "schedule.price_alert.list",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "status": {
      "type": "string",
      "enum": [
        "active",
        "paused",
        "error",
        "all"
      ]
    },
    "query": {
      "type": "string"
    }
  },
  "required": []
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "alerts": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "record": {
            "type": "object",
            "properties": {
              "alertId": {
                "type": "string"
              },
              "title": {
                "type": "string"
              },
              "rule": {
                "type": "object"
              },
              "agentSessionIds": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "enabled": {
                "type": "boolean"
              },
              "createdAt": {
                "type": "string"
              },
              "updatedAt": {
                "type": "string"
              }
            },
            "required": [
              "alertId",
              "rule",
              "enabled"
            ],
            "additionalProperties": false
          },
          "status": {
            "type": "object",
            "properties": {
              "alertId": {
                "type": "string"
              },
              "state": {
                "type": "string"
              },
              "attempts": {
                "type": "integer"
              },
              "transport": {
                "type": "string"
              },
              "lastBarAt": {
                "type": "string"
              },
              "lastClose": {
                "type": "number"
              },
              "lastError": {
                "type": "string"
              },
              "retryAt": {
                "type": "string"
              }
            },
            "required": [
              "alertId",
              "state",
              "attempts"
            ],
            "additionalProperties": false
          },
          "lastEvent": {
            "type": "object"
          }
        },
        "required": [
          "record",
          "status"
        ],
        "additionalProperties": false
      }
    }
  },
  "required": [
    "alerts"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.pause · Pause a price alert**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.price_alert.pause",
  "args": {
    "alertId": "alert_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "alertId": {
      "type": "string"
    },
    "expectedUpdatedAt": {
      "type": "string"
    }
  },
  "required": [
    "alertId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "rule": {
          "type": "object"
        },
        "agentSessionIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "enabled": {
          "type": "boolean"
        },
        "createdAt": {
          "type": "string"
        },
        "updatedAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "rule",
        "enabled"
      ],
      "additionalProperties": false
    },
    "status": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "attempts": {
          "type": "integer"
        },
        "transport": {
          "type": "string"
        },
        "lastBarAt": {
          "type": "string"
        },
        "lastClose": {
          "type": "number"
        },
        "lastError": {
          "type": "string"
        },
        "retryAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "state",
        "attempts"
      ],
      "additionalProperties": false
    },
    "lastEvent": {
      "type": "object"
    }
  },
  "required": [
    "record",
    "status"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.read_history · 读取价格预警及触发记录**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "schedule.price_alert.read_history",
  "args": {
    "alertId": "alert_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "alertId": {
      "type": "string"
    }
  },
  "required": [
    "alertId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "view": {
      "type": "object",
      "properties": {
        "record": {
          "type": "object",
          "properties": {
            "alertId": {
              "type": "string"
            },
            "title": {
              "type": "string"
            },
            "rule": {
              "type": "object"
            },
            "agentSessionIds": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "enabled": {
              "type": "boolean"
            },
            "createdAt": {
              "type": "string"
            },
            "updatedAt": {
              "type": "string"
            }
          },
          "required": [
            "alertId",
            "rule",
            "enabled"
          ],
          "additionalProperties": false
        },
        "status": {
          "type": "object",
          "properties": {
            "alertId": {
              "type": "string"
            },
            "state": {
              "type": "string"
            },
            "attempts": {
              "type": "integer"
            },
            "transport": {
              "type": "string"
            },
            "lastBarAt": {
              "type": "string"
            },
            "lastClose": {
              "type": "number"
            },
            "lastError": {
              "type": "string"
            },
            "retryAt": {
              "type": "string"
            }
          },
          "required": [
            "alertId",
            "state",
            "attempts"
          ],
          "additionalProperties": false
        },
        "lastEvent": {
          "type": "object"
        }
      },
      "required": [
        "record",
        "status"
      ],
      "additionalProperties": false
    },
    "hits": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "view",
    "hits"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.remove · Delete a price alert**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.price_alert.remove",
  "args": {
    "alertId": "alert_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "alertId": {
      "type": "string"
    }
  },
  "required": [
    "alertId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "deleted": {
      "type": "boolean"
    }
  },
  "required": [
    "deleted"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.resume · Resume a price alert**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.price_alert.resume",
  "args": {
    "alertId": "alert_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "alertId": {
      "type": "string"
    },
    "expectedUpdatedAt": {
      "type": "string"
    }
  },
  "required": [
    "alertId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "rule": {
          "type": "object"
        },
        "agentSessionIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "enabled": {
          "type": "boolean"
        },
        "createdAt": {
          "type": "string"
        },
        "updatedAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "rule",
        "enabled"
      ],
      "additionalProperties": false
    },
    "status": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "attempts": {
          "type": "integer"
        },
        "transport": {
          "type": "string"
        },
        "lastBarAt": {
          "type": "string"
        },
        "lastClose": {
          "type": "number"
        },
        "lastError": {
          "type": "string"
        },
        "retryAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "state",
        "attempts"
      ],
      "additionalProperties": false
    },
    "lastEvent": {
      "type": "object"
    }
  },
  "required": [
    "record",
    "status"
  ],
  "additionalProperties": false
}
```

**schedule.price_alert.update · Update a price alert**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "schedule.price_alert.update",
  "args": {
    "alertId": "alert_demo",
    "title": "价格观察"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "alertId": {
      "type": "string"
    },
    "expectedUpdatedAt": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "rule": {
      "type": "object",
      "required": [
        "instrument",
        "direction",
        "level"
      ],
      "properties": {
        "instrument": {
          "type": "object",
          "required": [
            "venue",
            "ticker"
          ],
          "properties": {
            "venue": {
              "type": "string"
            },
            "market": {
              "type": "string"
            },
            "ticker": {
              "type": "string"
            }
          }
        },
        "timeframe": {
          "type": "string",
          "enum": [
            "1m",
            "5m",
            "15m",
            "30m",
            "1h"
          ],
          "default": "1m"
        },
        "direction": {
          "type": "string",
          "enum": [
            "above",
            "below"
          ]
        },
        "level": {
          "type": "number"
        },
        "assetClass": {
          "type": "string"
        },
        "venueLabel": {
          "type": "object",
          "required": [
            "zh",
            "en"
          ],
          "properties": {
            "zh": {
              "type": "string"
            },
            "en": {
              "type": "string"
            }
          }
        }
      }
    },
    "agentSessionIds": {
      "type": [
        "array",
        "null"
      ],
      "items": {
        "type": "string"
      },
      "description": "Agent session ids; null or [] clears to record only"
    },
    "workspace": {
      "type": [
        "string",
        "null"
      ]
    },
    "locale": {
      "type": [
        "string",
        "null"
      ]
    }
  },
  "required": [
    "alertId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "record": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "title": {
          "type": "string"
        },
        "rule": {
          "type": "object"
        },
        "agentSessionIds": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "enabled": {
          "type": "boolean"
        },
        "createdAt": {
          "type": "string"
        },
        "updatedAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "rule",
        "enabled"
      ],
      "additionalProperties": false
    },
    "status": {
      "type": "object",
      "properties": {
        "alertId": {
          "type": "string"
        },
        "state": {
          "type": "string"
        },
        "attempts": {
          "type": "integer"
        },
        "transport": {
          "type": "string"
        },
        "lastBarAt": {
          "type": "string"
        },
        "lastClose": {
          "type": "number"
        },
        "lastError": {
          "type": "string"
        },
        "retryAt": {
          "type": "string"
        }
      },
      "required": [
        "alertId",
        "state",
        "attempts"
      ],
      "additionalProperties": false
    },
    "lastEvent": {
      "type": "object"
    }
  },
  "required": [
    "record",
    "status"
  ],
  "additionalProperties": false
}
```

## 策略（15）

**strategy.attach · 把策略挂到一个会话**

`host` · `display` · `mutable`

把策略挂到一个会话（默认调用方会话）

**调用示例**

```json
{
  "name": "strategy.attach",
  "args": {
    "strategyId": "strat_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "agentSessionId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "slug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "createdAt": {
      "type": "number"
    },
    "updatedAt": {
      "type": "number"
    },
    "agentSessionId": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "riskRuleConfig": {
      "type": "object"
    },
    "sourceIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceMarkets": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "market": {
            "type": "string"
          }
        },
        "required": [
          "sourceId",
          "market"
        ],
        "additionalProperties": false
      }
    },
    "reconcilePolicyId": {
      "type": "string"
    },
    "reconcilePolicyConfig": {
      "type": "object"
    },
    "instrumentLeverage": {
      "type": "object"
    },
    "executorSessionIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "riskRuleId": {
      "type": "string"
    }
  },
  "required": [
    "strategyId",
    "name",
    "slug",
    "revision"
  ],
  "additionalProperties": false,
  "description": "挂载结果；同策略二次挂载会被拒"
}
```

可能的错误码包括 `strategy-in-use`、`blocked-session`。

相关动作 [`executor.create`](#action-executor-create)、[`executor.read_snapshot`](#action-executor-read_snapshot)

**strategy.attach_indicator · 把指标库脚本写进策略模板，只影响之后新建的执行会话**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "strategy.attach_indicator",
  "args": {
    "strategyId": "strat_demo",
    "indicatorId": "library_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId",
    "indicatorId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "indicatorId": {
      "type": "string",
      "description": "指标库 UUID；原生 id 不支持"
    },
    "plotId": {
      "type": "string",
      "description": "输出 plot id；缺省取 plots[0]"
    },
    "timeframe": {
      "type": "string",
      "description": "策略信号周期"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "attached",
    "strategyId",
    "indicatorId",
    "sourceHash"
  ],
  "properties": {
    "attached": {
      "type": "boolean"
    },
    "strategyId": {
      "type": "string"
    },
    "indicatorId": {
      "type": "string"
    },
    "plotId": {
      "type": "string"
    },
    "timeframe": {
      "type": "string"
    },
    "sourceHash": {
      "type": "string"
    },
    "version": {
      "type": "string"
    },
    "result": {
      "type": "object"
    }
  }
}
```

可能的错误码包括 `bad-args`、`not-found`、`plot-not-found`、`untrusted-source`、`not-implemented`、`data-unavailable`。

**strategy.create · 创建策略**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "strategy.create",
  "args": {
    "name": "小时线突破",
    "tags": [
      "动量"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "additionalProperties": false,
  "required": [
    "name"
  ],
  "properties": {
    "name": {
      "type": "string"
    },
    "strategyId": {
      "type": "string"
    },
    "slug": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceMarkets": {
      "type": "array",
      "description": "逐项指定行情源与规范市场键，同一源可选多个市场。更新时整份替换。",
      "items": {
        "type": "object",
        "required": [
          "sourceId",
          "market"
        ],
        "additionalProperties": false,
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "market": {
            "type": "string"
          }
        }
      }
    },
    "riskRuleId": {
      "type": "string"
    },
    "riskRuleConfig": {
      "type": "object",
      "properties": {
        "limits": {
          "type": "object",
          "properties": {
            "maxOrderNotional": {
              "type": "number"
            },
            "maxDailyNotional": {
              "type": "number"
            },
            "maxDailyOrders": {
              "type": "number"
            },
            "maxPositionNotional": {
              "type": "number"
            },
            "maxLeverage": {
              "type": "number"
            },
            "reduceOnlyWhenStale": {
              "type": "boolean"
            },
            "maxDailyLoss": {
              "type": "number"
            },
            "maxDrawdownPct": {
              "type": "number"
            },
            "pauseAfterConsecutiveLosses": {
              "type": "number"
            },
            "maxSlippageBps": {
              "type": "number"
            },
            "instrumentAllowlist": {
              "type": "array",
              "description": "允许交易的标的；空表 = 不限制。每项用结构化字段，不要拼 venue:ticker。",
              "items": {
                "type": "object",
                "required": [
                  "venue",
                  "ticker"
                ],
                "properties": {
                  "venue": {
                    "type": "string",
                    "description": "交易场馆（数据源 / 交易所 id），如 binance"
                  },
                  "ticker": {
                    "type": "string",
                    "description": "源侧代码，不含场馆或市场前缀"
                  },
                  "market": {
                    "type": "string",
                    "description": "规范市场键（spot / linear-usdt / …）；单市场场馆可省略"
                  }
                }
              }
            }
          }
        }
      }
    },
    "reconcilePolicyId": {
      "type": "string"
    },
    "reconcilePolicyConfig": {
      "type": "object",
      "properties": {
        "target": {
          "type": "string",
          "enum": [
            "current",
            "new"
          ]
        },
        "timeoutMs": {
          "type": "integer"
        }
      }
    },
    "instrumentLeverage": {
      "type": "object",
      "description": "以 instrumentId 为键，每项指定 leverage 或 maxLeverage",
      "additionalProperties": {
        "type": "object",
        "properties": {
          "leverage": {
            "type": "number",
            "minimum": 1,
            "maximum": 125
          },
          "maxLeverage": {
            "type": "number",
            "minimum": 1,
            "maximum": 125
          }
        }
      }
    },
    "baseRevision": {
      "type": "number"
    },
    "markdown": {
      "type": "string"
    },
    "attach": {
      "type": "boolean"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "slug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "createdAt": {
      "type": "number"
    },
    "updatedAt": {
      "type": "number"
    },
    "agentSessionId": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "riskRuleConfig": {
      "type": "object"
    },
    "sourceIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceMarkets": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "market": {
            "type": "string"
          }
        },
        "required": [
          "sourceId",
          "market"
        ],
        "additionalProperties": false
      }
    },
    "reconcilePolicyId": {
      "type": "string"
    },
    "reconcilePolicyConfig": {
      "type": "object"
    },
    "instrumentLeverage": {
      "type": "object"
    },
    "executorSessionIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "riskRuleId": {
      "type": "string"
    }
  },
  "required": [
    "strategyId",
    "name",
    "slug",
    "revision"
  ],
  "additionalProperties": false,
  "description": "新策略；带 strategyId 与 revision"
}
```

可能的错误码包括 `bad-args`、`strategy-in-use`。

相关动作 [`strategy.update`](#action-strategy-update)、[`strategy.attach`](#action-strategy-attach)、[`executor.create`](#action-executor-create)

**strategy.detach · 把策略从会话上摘下来**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "strategy.detach",
  "args": {
    "strategyId": "strat_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "slug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "createdAt": {
      "type": "number"
    },
    "updatedAt": {
      "type": "number"
    },
    "agentSessionId": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "riskRuleConfig": {
      "type": "object"
    },
    "sourceIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceMarkets": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "market": {
            "type": "string"
          }
        },
        "required": [
          "sourceId",
          "market"
        ],
        "additionalProperties": false
      }
    },
    "reconcilePolicyId": {
      "type": "string"
    },
    "reconcilePolicyConfig": {
      "type": "object"
    },
    "instrumentLeverage": {
      "type": "object"
    },
    "executorSessionIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "riskRuleId": {
      "type": "string"
    }
  },
  "required": [
    "strategyId",
    "name",
    "slug",
    "revision"
  ],
  "additionalProperties": false
}
```

相关动作 [`strategy.attach`](#action-strategy-attach)

**strategy.document.get · 读策略依据 strategy.md 的正文、路径与大小**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "strategy.document.get",
  "args": {
    "strategyId": "strat_xxx"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "strategyId",
    "markdown",
    "path",
    "absolutePath",
    "bytes",
    "lines"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "markdown": {
      "type": "string",
      "description": "策略依据正文"
    },
    "path": {
      "type": "string",
      "description": "相对工作区"
    },
    "absolutePath": {
      "type": "string",
      "description": "直接交给文件工具读"
    },
    "bytes": {
      "type": "integer"
    },
    "lines": {
      "type": "integer"
    }
  }
}
```

相关动作 [`strategy.document.set`](#action-strategy-document-set)

**strategy.document.set · 写 strategy.md**

`host` · `display` · `mutable`

写 strategy.md（交易的决策依据）

**调用示例**

```json
{
  "name": "strategy.document.set",
  "args": {
    "strategyId": "strat_demo",
    "markdown": "# 研究计划"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId",
    "markdown"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "markdown": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "path": {
      "type": "string"
    },
    "absolutePath": {
      "type": "string"
    }
  },
  "required": [
    "strategyId",
    "path",
    "absolutePath"
  ],
  "additionalProperties": false,
  "description": "写入后的路径"
}
```

可能的错误码包括 `stale-revision`。

相关动作 [`strategy.document.get`](#action-strategy-document-get)

**strategy.files · 列策略目录里的文件**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "strategy.files",
  "args": {
    "strategyId": "strat_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "path": {
      "type": "string"
    },
    "absolutePath": {
      "type": "string"
    },
    "files": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "path",
    "absolutePath",
    "files"
  ],
  "additionalProperties": false,
  "description": "目录相对/绝对路径与文件清单(名称、大小、mtime)"
}
```

相关动作 [`strategy.document.get`](#action-strategy-document-get)

**strategy.list · 按名称、标识或目录名查找策略**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "strategy.list",
  "args": {
    "limit": 10
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "default": 50
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "revision",
    "total",
    "items"
  ],
  "properties": {
    "revision": {
      "type": "integer"
    },
    "total": {
      "type": "integer"
    },
    "nextCursor": {
      "type": "string"
    },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "strategyId": {
            "type": "string"
          },
          "slug": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "riskRuleId": {
            "type": "string"
          },
          "agentSessionId": {
            "type": "string"
          },
          "updatedAt": {
            "type": "integer"
          },
          "instrumentCount": {
            "type": "integer"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`strategy.status`](#action-strategy-status)、[`strategy.nav`](#action-strategy-nav)

**strategy.nav · 读取策略净值序列，默认降采样到 30 点，最多 1000 点**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "strategy.nav",
  "args": {
    "strategyId": "strat_xxx"
  }
}
```

```json
{
  "name": "strategy.nav",
  "args": {
    "strategyId": "strat_xxx",
    "detail": "full"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "from": {
      "type": "number",
      "description": "起点(epoch 毫秒)"
    },
    "to": {
      "type": "number",
      "description": "终点(epoch 毫秒)"
    },
    "maxPoints": {
      "type": "number",
      "description": "最多几个点(2–1000);缺省 30"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 最多 1000 点"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "strategyId",
    "maxPoints",
    "points"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "maxPoints": {
      "type": "integer"
    },
    "points": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "at": {
            "type": "integer"
          },
          "net": {
            "type": "number"
          },
          "gross": {
            "type": "number"
          },
          "realizedPnl": {
            "type": "number"
          },
          "unrealizedPnl": {
            "type": "number"
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`strategy.status`](#action-strategy-status)

**strategy.remove · 删一个还没有执行会话的策略**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "strategy.remove",
  "args": {
    "strategyId": "strat_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "baseRevision": {
      "type": "number"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `strategy-in-use`。

相关动作 [`strategy.list`](#action-strategy-list)

**strategy.signal.get · 读策略的 Pine 信号脚本**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "strategy.signal.get",
  "args": {
    "strategyId": "strat_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "path": {
      "type": "string"
    },
    "absolutePath": {
      "type": "string"
    },
    "configured": {
      "type": "boolean"
    },
    "config": {
      "type": "object"
    },
    "bytes": {
      "type": "integer"
    },
    "lines": {
      "type": "integer"
    }
  },
  "required": [
    "strategyId",
    "configured"
  ],
  "additionalProperties": false,
  "description": "signal.pine 的路径、配置与大小；未配置时 configured=false"
}
```

相关动作 [`strategy.signal.set`](#action-strategy-signal-set)

**strategy.signal.remove · 删策略的 Pine 信号脚本**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "strategy.signal.remove",
  "args": {
    "strategyId": "strat_demo"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "removed": {
      "type": "boolean"
    }
  },
  "required": [
    "removed"
  ],
  "additionalProperties": false
}
```

相关动作 [`strategy.signal.get`](#action-strategy-signal-get)

**strategy.signal.set · 写策略模板的 Pine 信号脚本**

`host` · `display` · `mutable`

写策略模板的 Pine 信号脚本（只影响新建执行会话）

**调用示例**

```json
{
  "name": "strategy.signal.set",
  "args": {
    "strategyId": "strat_demo",
    "script": "//@version=6\nindicator(\"Close\")\nplot(close)",
    "timeframe": "1d"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId",
    "script"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "script": {
      "type": "string"
    },
    "timeframe": {
      "type": "string"
    },
    "plotId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "path": {
      "type": "string"
    },
    "absolutePath": {
      "type": "string"
    },
    "config": {
      "type": "object"
    },
    "chars": {
      "type": "integer"
    }
  },
  "required": [
    "strategyId",
    "path",
    "absolutePath",
    "chars"
  ],
  "additionalProperties": false,
  "description": "写入路径、配置与字符数；只影响之后创建的执行会话"
}
```

可能的错误码包括 `script-error`。

相关动作 [`strategy.signal.get`](#action-strategy-signal-get)、[`executor.create`](#action-executor-create)

**strategy.status · 查看策略定义、归因持仓、敞口和盈亏**

`host` · `headless` · `pure`

**调用示例**

```json
{
  "name": "strategy.status",
  "args": {
    "strategyId": "strat_alpha",
    "sections": [
      "positions",
      "exposure",
      "performance"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string",
      "description": "取自 strategy.list 的 items[].strategyId"
    },
    "sections": {
      "type": "array",
      "minItems": 1,
      "maxItems": 4,
      "items": {
        "type": "string",
        "enum": [
          "definition",
          "positions",
          "exposure",
          "performance"
        ]
      },
      "description": "默认 definition。持仓与盈亏仅按该策略执行会话的自身成交和模拟期初仓归因，权重以总敞口为分母。"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "strategyId",
    "revision",
    "sections",
    "availableSections"
  ],
  "description": "标的在 positions[].instrument。estimated 为 true 表示存在缺少标记价、按成本估算的仓位。",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "slug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "asOf": {
      "type": "number"
    },
    "availableSections": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sections": {
      "type": "object"
    }
  }
}
```

可能的错误码包括 `bad-args`、`unknown-path`、`not-implemented`、`data-unavailable`。

相关动作 [`strategy.list`](#action-strategy-list)、[`strategy.nav`](#action-strategy-nav)、[`executor.list_accounts`](#action-executor-list_accounts)、[`data.read_quotes`](#action-data-read_quotes)

**strategy.update · 改一个策略的元数据**

`host` · `display` · `mutable`

**调用示例**

```json
{
  "name": "strategy.update",
  "args": {
    "strategyId": "strat_demo",
    "name": "日线观察"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "strategyId"
  ],
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "baseRevision": {
      "type": "number"
    },
    "name": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceMarkets": {
      "type": "array",
      "description": "逐项指定行情源与规范市场键，同一源可选多个市场。更新时整份替换。",
      "items": {
        "type": "object",
        "required": [
          "sourceId",
          "market"
        ],
        "additionalProperties": false,
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "market": {
            "type": "string"
          }
        }
      }
    },
    "riskRuleId": {
      "type": "string"
    },
    "riskRuleConfig": {
      "type": "object",
      "properties": {
        "limits": {
          "type": "object",
          "properties": {
            "maxOrderNotional": {
              "type": "number"
            },
            "maxDailyNotional": {
              "type": "number"
            },
            "maxDailyOrders": {
              "type": "number"
            },
            "maxPositionNotional": {
              "type": "number"
            },
            "maxLeverage": {
              "type": "number"
            },
            "reduceOnlyWhenStale": {
              "type": "boolean"
            },
            "maxDailyLoss": {
              "type": "number"
            },
            "maxDrawdownPct": {
              "type": "number"
            },
            "pauseAfterConsecutiveLosses": {
              "type": "number"
            },
            "maxSlippageBps": {
              "type": "number"
            },
            "instrumentAllowlist": {
              "type": "array",
              "description": "允许交易的标的；空表 = 不限制。每项用结构化字段，不要拼 venue:ticker。",
              "items": {
                "type": "object",
                "required": [
                  "venue",
                  "ticker"
                ],
                "properties": {
                  "venue": {
                    "type": "string",
                    "description": "交易场馆（数据源 / 交易所 id），如 binance"
                  },
                  "ticker": {
                    "type": "string",
                    "description": "源侧代码，不含场馆或市场前缀"
                  },
                  "market": {
                    "type": "string",
                    "description": "规范市场键（spot / linear-usdt / …）；单市场场馆可省略"
                  }
                }
              }
            }
          }
        }
      }
    },
    "reconcilePolicyId": {
      "type": "string"
    },
    "reconcilePolicyConfig": {
      "type": "object",
      "properties": {
        "target": {
          "type": "string",
          "enum": [
            "current",
            "new"
          ]
        },
        "timeoutMs": {
          "type": "integer"
        }
      }
    },
    "instrumentLeverage": {
      "type": "object",
      "description": "以 instrumentId 为键，每项指定 leverage 或 maxLeverage",
      "additionalProperties": {
        "type": "object",
        "properties": {
          "leverage": {
            "type": "number",
            "minimum": 1,
            "maximum": 125
          },
          "maxLeverage": {
            "type": "number",
            "minimum": 1,
            "maximum": 125
          }
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "strategyId": {
      "type": "string"
    },
    "name": {
      "type": "string"
    },
    "slug": {
      "type": "string"
    },
    "revision": {
      "type": "integer"
    },
    "tags": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "createdAt": {
      "type": "number"
    },
    "updatedAt": {
      "type": "number"
    },
    "agentSessionId": {
      "type": "string"
    },
    "description": {
      "type": "string"
    },
    "riskRuleConfig": {
      "type": "object"
    },
    "sourceIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "sourceMarkets": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sourceId": {
            "type": "string"
          },
          "market": {
            "type": "string"
          }
        },
        "required": [
          "sourceId",
          "market"
        ],
        "additionalProperties": false
      }
    },
    "reconcilePolicyId": {
      "type": "string"
    },
    "reconcilePolicyConfig": {
      "type": "object"
    },
    "instrumentLeverage": {
      "type": "object"
    },
    "executorSessionIds": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "riskRuleId": {
      "type": "string"
    }
  },
  "required": [
    "strategyId",
    "name",
    "slug",
    "revision"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `bad-args`、`stale-revision`、`strategy-in-use`。

相关动作 [`strategy.status`](#action-strategy-status)、[`strategy.attach`](#action-strategy-attach)

## Token Plan（9）

**token_plan.login · 登录 Token Plan**

`host` · `headless` · `mutable` · `30000 ms`

登录 Token Plan(用户名密码)

**调用示例**

```json
{
  "name": "token_plan.login",
  "args": {
    "username": "<用户名>",
    "password": "<密码>"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "username": {
      "type": "string",
      "description": "站点用户名"
    },
    "password": {
      "type": "string",
      "description": "站点密码;只用于这一次登录,不会保存"
    }
  },
  "required": [
    "username",
    "password"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "anyOf": [
    {
      "type": "object",
      "properties": {
        "loggedIn": {
          "type": "boolean"
        },
        "oauth": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "lastFailure": {
          "type": "object"
        },
        "turnstile": {
          "type": "boolean"
        },
        "error": {
          "type": "object"
        },
        "endpoints": {
          "type": "object"
        },
        "user": {
          "type": "object"
        },
        "credentials": {
          "type": "string"
        },
        "balance": {
          "type": "object"
        },
        "subscription": {
          "type": "object"
        },
        "models": {
          "type": "object"
        },
        "key": {
          "type": "object"
        }
      },
      "required": [
        "loggedIn"
      ],
      "additionalProperties": false
    },
    {
      "type": "object",
      "properties": {
        "twoFactor": {
          "type": "boolean"
        },
        "flowToken": {
          "type": "string"
        },
        "methods": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "note": {
          "type": "string"
        }
      },
      "required": [
        "twoFactor",
        "flowToken"
      ],
      "additionalProperties": false
    }
  ]
}
```

**token_plan.login_2fa · 完成 Token Plan 两步验证**

`host` · `headless` · `mutable` · `30000 ms`

**调用示例**

```json
{
  "name": "token_plan.login_2fa",
  "args": {
    "flowToken": "<验证流程标识>",
    "code": "<验证码>"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "flowToken": {
      "type": "string",
      "description": "token_plan.login 返回的 flowToken"
    },
    "code": {
      "type": "string",
      "description": "两步验证码"
    }
  },
  "required": [
    "flowToken",
    "code"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "anyOf": [
    {
      "type": "object",
      "properties": {
        "loggedIn": {
          "type": "boolean"
        },
        "oauth": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "lastFailure": {
          "type": "object"
        },
        "turnstile": {
          "type": "boolean"
        },
        "error": {
          "type": "object"
        },
        "endpoints": {
          "type": "object"
        },
        "user": {
          "type": "object"
        },
        "credentials": {
          "type": "string"
        },
        "balance": {
          "type": "object"
        },
        "subscription": {
          "type": "object"
        },
        "models": {
          "type": "object"
        },
        "key": {
          "type": "object"
        }
      },
      "required": [
        "loggedIn"
      ],
      "additionalProperties": false
    },
    {
      "type": "object",
      "properties": {
        "twoFactor": {
          "type": "boolean"
        },
        "flowToken": {
          "type": "string"
        },
        "methods": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "note": {
          "type": "string"
        }
      },
      "required": [
        "twoFactor",
        "flowToken"
      ],
      "additionalProperties": false
    }
  ]
}
```

**token_plan.logout · 退出 Token Plan**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "token_plan.logout",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "loggedIn": {
      "type": "boolean"
    },
    "oauth": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "lastFailure": {
      "type": "object"
    },
    "turnstile": {
      "type": "boolean"
    },
    "error": {
      "type": "object"
    },
    "endpoints": {
      "type": "object"
    },
    "user": {
      "type": "object"
    },
    "credentials": {
      "type": "string"
    },
    "balance": {
      "type": "object"
    },
    "subscription": {
      "type": "object"
    },
    "models": {
      "type": "object"
    },
    "key": {
      "type": "object"
    }
  },
  "required": [
    "loggedIn"
  ],
  "additionalProperties": false
}
```

**token_plan.models · 列出 Token Plan 可用模型**

`host` · `headless` · `pure` · `30000 ms`

**调用示例**

```json
{
  "name": "token_plan.models",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "models": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "count": {
      "type": "integer"
    }
  },
  "required": [
    "models",
    "count"
  ],
  "additionalProperties": false
}
```

**token_plan.open_recharge · 打开 Token Plan 充值网页**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "token_plan.open_recharge",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "url": {
      "type": "string"
    },
    "opened": {
      "type": "boolean"
    }
  },
  "required": [
    "url",
    "opened"
  ],
  "additionalProperties": false
}
```

**token_plan.open_registration · 打开 Token Plan 网页注册**

`host` · `headless` · `mutable`

**调用示例**

```json
{
  "name": "token_plan.open_registration",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "url": {
      "type": "string"
    },
    "opened": {
      "type": "boolean"
    }
  },
  "required": [
    "url",
    "opened"
  ],
  "additionalProperties": false
}
```

**token_plan.plans · 列出 Token Plan 可购买套餐**

`host` · `headless` · `pure` · `30000 ms`

**调用示例**

```json
{
  "name": "token_plan.plans",
  "args": {}
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {}
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "plans": {
      "type": "array",
      "items": {
        "type": "object"
      }
    }
  },
  "required": [
    "plans"
  ],
  "additionalProperties": false
}
```

**token_plan.purchase_with_balance · 用余额购买 Token Plan 套餐**

`host` · `headless` · `mutable` · `60000 ms`

**调用示例**

```json
{
  "name": "token_plan.purchase_with_balance",
  "args": {
    "planId": 1
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "planId": {
      "type": "number",
      "description": "token_plan.plans 返回的套餐 id"
    }
  },
  "required": [
    "planId"
  ]
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "planId": {
      "type": "integer"
    },
    "status": {
      "type": "object",
      "properties": {
        "loggedIn": {
          "type": "boolean"
        },
        "oauth": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "lastFailure": {
          "type": "object"
        },
        "turnstile": {
          "type": "boolean"
        },
        "error": {
          "type": "object"
        },
        "endpoints": {
          "type": "object"
        },
        "user": {
          "type": "object"
        },
        "credentials": {
          "type": "string"
        },
        "balance": {
          "type": "object"
        },
        "subscription": {
          "type": "object"
        },
        "models": {
          "type": "object"
        },
        "key": {
          "type": "object"
        }
      },
      "required": [
        "loggedIn"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "planId",
    "status"
  ],
  "additionalProperties": false
}
```

**token_plan.status · 读取 Token Plan 状态、余额与本期用量，refresh 为 true 时强制刷新**

`host` · `headless` · `pure` · `30000 ms`

**调用示例**

```json
{
  "name": "token_plan.status",
  "args": {}
}
```

```json
{
  "name": "token_plan.status",
  "args": {
    "refresh": true
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "refresh": {
      "type": "boolean"
    }
  },
  "additionalProperties": false
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "loggedIn": {
      "type": "boolean"
    },
    "oauth": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "lastFailure": {
      "type": "object"
    },
    "turnstile": {
      "type": "boolean"
    },
    "error": {
      "type": "object"
    },
    "endpoints": {
      "type": "object"
    },
    "user": {
      "type": "object"
    },
    "credentials": {
      "type": "string"
    },
    "balance": {
      "type": "object"
    },
    "subscription": {
      "type": "object"
    },
    "models": {
      "type": "object"
    },
    "key": {
      "type": "object"
    }
  },
  "required": [
    "loggedIn"
  ],
  "additionalProperties": false
}
```

## 自选与选股（16）

**watchlist.add · 加自选 membership**

`host` · `headless` · `mutable` · `15000 ms`

加自选 membership(baseRevision 必填;同组重复被拒)

**调用示例**

```json
{
  "name": "watchlist.add",
  "args": {
    "baseRevision": 0,
    "items": [
      {
        "instrument": {
          "venue": "binance",
          "ticker": "NVDAUSDT",
          "market": "linear-usdt"
        },
        "family": "perp",
        "groupId": "default"
      }
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "items",
    "baseRevision"
  ],
  "properties": {
    "baseRevision": {
      "type": "integer",
      "minimum": 0,
      "description": "读到的文档 revision"
    },
    "items": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "required": [
          "instrument",
          "groupId"
        ],
        "properties": {
          "instrument": {
            "type": "object",
            "required": [
              "venue",
              "ticker"
            ],
            "properties": {
              "venue": {
                "type": "string",
                "description": "行情来源 id,例如 binance / tencent"
              },
              "ticker": {
                "type": "string",
                "description": "源侧 ticker,例如 BTC/USDT / 600519"
              },
              "market": {
                "type": "string",
                "description": "规范市场键,例如 spot / linear-usdt;单市场 venue 可省"
              }
            }
          },
          "family": {
            "type": "string",
            "description": "市场家族,例如 spot / perp / stock;缺省按 market 投影"
          },
          "name": {
            "type": "string",
            "description": "显示名,例如 比特币 / 贵州茅台"
          },
          "groupId": {
            "type": "string",
            "description": "目标分组 id(从 watchlist.list 的分组里选)"
          },
          "note": {
            "type": "string"
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string"
            }
          }
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

可能的错误码包括 `bad-args`。

相关动作 [`watchlist.list`](#action-watchlist-list)、[`chart.read_bars`](#action-chart-read_bars)

**watchlist.ai_columns.list · 列出分组里的 AI 列定义与最近一次刷新摘要**

`host` · `headless` · `pure` · `10000 ms`

**调用示例**

```json
{
  "name": "watchlist.ai_columns.list",
  "args": {
    "groupId": "g-default"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "groupId": {
      "type": "string",
      "description": "只看这个分组;省略则返回所有带 AI 列的分组"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "revision",
    "groups"
  ],
  "properties": {
    "revision": {
      "type": "integer",
      "description": "当前文档 revision;写操作带上它"
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "required": [
          "groupId",
          "name",
          "columns"
        ],
        "properties": {
          "groupId": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "columns": {
            "type": "array",
            "items": {
              "type": "object",
              "required": [
                "columnId",
                "name",
                "metrics"
              ],
              "properties": {
                "columnId": {
                  "type": "string"
                },
                "name": {
                  "type": "string"
                },
                "metrics": {
                  "type": "array",
                  "items": {
                    "type": "object",
                    "description": "指标定义(metricId/prompt/mode/kind/modelProvider/modelName/label)"
                  }
                },
                "lastRun": {
                  "type": "object",
                  "properties": {
                    "finishedAt": {
                      "type": "integer"
                    },
                    "calls": {
                      "type": "integer"
                    },
                    "usage": {
                      "type": "object",
                      "properties": {
                        "inputTokens": {
                          "type": "integer"
                        },
                        "outputTokens": {
                          "type": "integer"
                        }
                      }
                    },
                    "status": {
                      "type": "string",
                      "enum": [
                        "ok",
                        "partial",
                        "error"
                      ]
                    },
                    "failed": {
                      "type": "integer"
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`。

相关动作 [`watchlist.ai_columns.values`](#action-watchlist-ai_columns-values)、[`watchlist.ai_columns.refresh`](#action-watchlist-ai_columns-refresh)

**watchlist.ai_columns.refresh · 刷新一列 AI**

`host` · `headless` · `mutable` · `240000 ms`

刷新一列 AI(同步等待结果;超过限流会返回 ai-busy)

**调用示例**

```json
{
  "name": "watchlist.ai_columns.refresh",
  "args": {
    "groupId": "g-default",
    "columnId": "col-abc123"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "columnId"
  ],
  "properties": {
    "groupId": {
      "type": "string"
    },
    "columnId": {
      "type": "string"
    },
    "itemId": {
      "type": "string",
      "description": "只刷新这一行;省略则刷新整列"
    },
    "locale": {
      "type": "string",
      "enum": [
        "zh",
        "en"
      ],
      "description": "文本指标的输出语言;缺省 zh"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "columnId",
    "finishedAt",
    "calls",
    "failed"
  ],
  "properties": {
    "columnId": {
      "type": "string"
    },
    "finishedAt": {
      "type": "integer"
    },
    "calls": {
      "type": "integer"
    },
    "usage": {
      "type": "object",
      "properties": {
        "inputTokens": {
          "type": "integer"
        },
        "outputTokens": {
          "type": "integer"
        }
      }
    },
    "failed": {
      "type": "integer"
    },
    "truncated": {
      "type": "boolean",
      "description": "分组超过 60 个标的,只算了前 60 行"
    },
    "runs": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "每个指标的运行状态"
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`script-error`、`timeout`。

相关动作 [`watchlist.ai_columns.values`](#action-watchlist-ai_columns-values)

**watchlist.ai_columns.remove · 删除一个 AI 列**

`host` · `headless` · `mutable` · `15000 ms`

删除一个 AI 列(定义与表格列一起删;值在下次读取时清理)

**调用示例**

```json
{
  "name": "watchlist.ai_columns.remove",
  "args": {
    "groupId": "g-default",
    "columnId": "col-abc123",
    "baseRevision": 12
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "columnId",
    "baseRevision"
  ],
  "properties": {
    "groupId": {
      "type": "string"
    },
    "columnId": {
      "type": "string"
    },
    "baseRevision": {
      "type": "integer",
      "minimum": 0
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "revision"
  ],
  "properties": {
    "revision": {
      "type": "integer"
    }
  }
}
```

可能的错误码包括 `bad-args`、`stale-revision`。

相关动作 [`watchlist.ai_columns.list`](#action-watchlist-ai_columns-list)

**watchlist.ai_columns.runs · 读一列最近的运行记录**

`host` · `headless` · `pure` · `10000 ms`

读一列最近的运行记录(整列或单行,新的在前)

**调用示例**

```json
{
  "name": "watchlist.ai_columns.runs",
  "args": {
    "groupId": "g-default",
    "columnId": "col-abc123",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "columnId"
  ],
  "properties": {
    "groupId": {
      "type": "string"
    },
    "columnId": {
      "type": "string"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 50,
      "description": "最多几条,默认 20,上限 50"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "runs"
  ],
  "properties": {
    "runs": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "一次运行:范围(整列/单行)、时间、调用数、Token、行数、失败数与错误"
      }
    }
  }
}
```

可能的错误码包括 `bad-args`。

相关动作 [`watchlist.ai_columns.values`](#action-watchlist-ai_columns-values)

**watchlist.ai_columns.set · 新建或更新一个 AI 列**

`host` · `headless` · `mutable` · `240000 ms`

新建或更新一个 AI 列(1–2 个指标;可顺手刷新)

**调用示例**

```json
{
  "name": "watchlist.ai_columns.set",
  "args": {
    "groupId": "g-default",
    "name": "多空判断",
    "baseRevision": 12,
    "refresh": true,
    "metrics": [
      {
        "label": "评分",
        "prompt": "按当日涨跌幅、成交额与量比给一个 0–100 的多空分,越大越偏多。",
        "mode": "each",
        "kind": "number",
        "decimals": 0,
        "suffix": "分",
        "direction": "higher-is-up"
      }
    ]
  }
}
```

```json
{
  "name": "watchlist.ai_columns.set",
  "args": {
    "groupId": "g-default",
    "name": "风险",
    "baseRevision": 12,
    "metrics": [
      {
        "label": "等级",
        "prompt": "给低/中/高风险。",
        "mode": "group",
        "kind": "text"
      },
      {
        "label": "理由",
        "prompt": "用不超过 12 字说明理由。",
        "mode": "group",
        "kind": "text"
      }
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "name",
    "metrics",
    "baseRevision"
  ],
  "properties": {
    "baseRevision": {
      "type": "integer",
      "minimum": 0,
      "description": "从 watchlist.ai_columns.list 读到的 revision"
    },
    "groupId": {
      "type": "string"
    },
    "columnId": {
      "type": "string",
      "description": "更新已有列时带上;省略则新建"
    },
    "name": {
      "type": "string",
      "description": "列名,1–12 字符"
    },
    "width": {
      "type": "integer",
      "minimum": 40,
      "maximum": 600,
      "description": "表格里的列宽(px);新建缺省 120,更新时省略保持原宽"
    },
    "refresh": {
      "type": "boolean",
      "description": "写入后立即刷新一次(默认 false)"
    },
    "metrics": {
      "type": "array",
      "minItems": 1,
      "maxItems": 2,
      "items": {
        "type": "object",
        "required": [
          "prompt",
          "mode",
          "kind"
        ],
        "properties": {
          "metricId": {
            "type": "string",
            "description": "更新时带原 id;新建省略"
          },
          "label": {
            "type": "string",
            "description": "指标短名;两个指标时必填,1–6 字符"
          },
          "prompt": {
            "type": "string",
            "description": "给模型的指令"
          },
          "mode": {
            "type": "string",
            "enum": [
              "each",
              "group"
            ],
            "description": "each 每个标的一次调用;group 整组一次调用"
          },
          "kind": {
            "type": "string",
            "enum": [
              "number",
              "text"
            ]
          },
          "decimals": {
            "type": "integer",
            "minimum": 0,
            "maximum": 3
          },
          "suffix": {
            "type": "string",
            "description": "数值后缀,如 % / 分 / x"
          },
          "direction": {
            "type": "string",
            "enum": [
              "higher-is-up",
              "lower-is-up",
              "none"
            ],
            "description": "数值的正负怎么映射涨跌色"
          },
          "modelProvider": {
            "type": "string",
            "description": "模型 provider;省略用宿主默认"
          },
          "modelName": {
            "type": "string",
            "description": "模型 id;省略用宿主默认"
          },
          "web": {
            "type": "boolean",
            "description": "允许联网检索"
          }
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "revision",
    "column"
  ],
  "properties": {
    "revision": {
      "type": "integer"
    },
    "column": {
      "type": "object",
      "description": "写入后的列定义"
    },
    "refresh": {
      "type": "object",
      "description": "refresh:true 时的刷新摘要",
      "properties": {
        "calls": {
          "type": "integer"
        },
        "usage": {
          "type": "object",
          "properties": {
            "inputTokens": {
              "type": "integer"
            },
            "outputTokens": {
              "type": "integer"
            }
          }
        },
        "failed": {
          "type": "integer"
        },
        "error": {
          "type": "string"
        }
      }
    }
  }
}
```

可能的错误码包括 `bad-args`、`stale-revision`、`script-error`、`timeout`。

相关动作 [`watchlist.ai_columns.refresh`](#action-watchlist-ai_columns-refresh)、[`watchlist.ai_columns.values`](#action-watchlist-ai_columns-values)

**watchlist.ai_columns.values · 读一列 AI 的当前值**

`host` · `headless` · `pure` · `10000 ms`

读一列 AI 的当前值(按 membership,可分页)

**调用示例**

```json
{
  "name": "watchlist.ai_columns.values",
  "args": {
    "groupId": "g-default",
    "columnId": "col-abc123",
    "limit": 20
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "columnId"
  ],
  "properties": {
    "groupId": {
      "type": "string"
    },
    "columnId": {
      "type": "string",
      "description": "AI 列 id(从 watchlist.ai_columns.list 拿)"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "maximum": 500,
      "description": "每页行数,默认 20"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "columnId",
    "stale",
    "rows",
    "failed"
  ],
  "properties": {
    "columnId": {
      "type": "string"
    },
    "stale": {
      "type": "boolean",
      "description": "值来自旧定义,需要刷新"
    },
    "total": {
      "type": "integer",
      "description": "这一列覆盖的 membership 总数"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "limit": {
      "type": "integer"
    },
    "hasMore": {
      "type": "boolean"
    },
    "nextCursor": {
      "type": "string"
    },
    "rows": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string"
          },
          "instrument": {
            "type": "object",
            "properties": {
              "venue": {
                "type": "string"
              },
              "market": {
                "type": "string"
              },
              "ticker": {
                "type": "string"
              }
            }
          },
          "values": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "metricIndex": {
                  "type": "integer"
                },
                "num": {
                  "type": "number"
                },
                "text": {
                  "type": "string"
                },
                "status": {
                  "type": "string",
                  "enum": [
                    "ok",
                    "error"
                  ]
                },
                "error": {
                  "type": "string"
                },
                "computedAt": {
                  "type": "integer"
                }
              }
            }
          }
        }
      }
    },
    "failed": {
      "type": "integer"
    },
    "runs": {
      "type": "array",
      "items": {
        "type": "object",
        "description": "每个指标最近一次刷新"
      }
    }
  }
}
```

可能的错误码包括 `bad-args`。

相关动作 [`watchlist.ai_columns.refresh`](#action-watchlist-ai_columns-refresh)、[`watchlist.ai_columns.set`](#action-watchlist-ai_columns-set)

**watchlist.dynamic.create · 新建动态分组**

`host` · `headless` · `mutable` · `180000 ms`

新建动态分组（问句 → 只读 SQL → 自选；返回 group id 与行数）

**调用示例**

```json
{
  "name": "watchlist.dynamic.create",
  "args": {
    "prompt": "成交额前 20 的 A 股"
  }
}
```

```json
{
  "name": "watchlist.dynamic.create",
  "args": {
    "prompt": "币安现货里代号含 BTC/ETH 的标的"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "prompt"
  ],
  "properties": {
    "prompt": {
      "type": "string",
      "description": "自然语言筛选问句，例如「成交额前 20 的 A 股」"
    },
    "name": {
      "type": "string",
      "description": "分组名；省略时用模型生成的名字"
    },
    "modelProvider": {
      "type": "string",
      "description": "模型 provider；省略时用当前会话模型"
    },
    "modelName": {
      "type": "string",
      "description": "模型 id；省略时用当前会话模型"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "ok",
    "groupId",
    "name",
    "sql",
    "refreshMode",
    "rowCount",
    "truncated",
    "itemCount"
  ],
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "groupId": {
      "type": "string",
      "description": "新分组 id"
    },
    "name": {
      "type": "string",
      "description": "分组名"
    },
    "sql": {
      "type": "string",
      "description": "保存下来供刷新复用的 SQL"
    },
    "refreshMode": {
      "type": "string",
      "enum": [
        "sql",
        "prompt"
      ],
      "description": "生成 SQL 时模型一并决定的刷新路径：sql 只重跑它，prompt 每次按问句重写"
    },
    "rowCount": {
      "type": "integer",
      "description": "SQL 执行返回的行数（最多 2000）"
    },
    "truncated": {
      "type": "boolean",
      "description": "是否触到 2000 行上限"
    },
    "itemCount": {
      "type": "integer",
      "description": "实际写入分组的自选条数（最多 60）"
    },
    "csvPath": {
      "type": "string",
      "description": "结果超过 50 行时的完整 CSV 路径"
    }
  }
}
```

可能的错误码包括 `bad-args`、`timeout`、`script-error`。

相关动作 [`watchlist.list`](#action-watchlist-list)、[`watchlist.dynamic.run`](#action-watchlist-dynamic-run)

**watchlist.dynamic.run · 刷新动态分组**

`host` · `headless` · `mutable` · `120000 ms`

刷新动态分组（按分组保存的 refreshMode 重跑 SQL 或按问句重写）

**调用示例**

```json
{
  "name": "watchlist.dynamic.run",
  "args": {
    "groupId": "g-dyn-..."
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId"
  ],
  "properties": {
    "groupId": {
      "type": "string",
      "description": "动态分组 id（watchlist.list 可见）"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "ok",
    "groupId",
    "name",
    "sql",
    "refreshMode",
    "rowCount",
    "truncated",
    "itemCount"
  ],
  "properties": {
    "ok": {
      "type": "boolean"
    },
    "groupId": {
      "type": "string",
      "description": "新分组 id"
    },
    "name": {
      "type": "string",
      "description": "分组名"
    },
    "sql": {
      "type": "string",
      "description": "保存下来供刷新复用的 SQL"
    },
    "refreshMode": {
      "type": "string",
      "enum": [
        "sql",
        "prompt"
      ],
      "description": "生成 SQL 时模型一并决定的刷新路径：sql 只重跑它，prompt 每次按问句重写"
    },
    "rowCount": {
      "type": "integer",
      "description": "SQL 执行返回的行数（最多 2000）"
    },
    "truncated": {
      "type": "boolean",
      "description": "是否触到 2000 行上限"
    },
    "itemCount": {
      "type": "integer",
      "description": "实际写入分组的自选条数（最多 60）"
    },
    "csvPath": {
      "type": "string",
      "description": "结果超过 50 行时的完整 CSV 路径"
    }
  }
}
```

可能的错误码包括 `bad-args`、`timeout`、`script-error`。

相关动作 [`watchlist.list`](#action-watchlist-list)、[`watchlist.dynamic.create`](#action-watchlist-dynamic-create)

**watchlist.group.add · 新建自选分组**

`host` · `headless` · `mutable` · `15000 ms`

新建自选分组(同名被拒;返回 group id)

**调用示例**

```json
{
  "name": "watchlist.group.add",
  "args": {
    "name": "观察组",
    "baseRevision": 1
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "name",
    "baseRevision"
  ],
  "properties": {
    "name": {
      "type": "string",
      "description": "分组名(去首尾空白后非空)"
    },
    "baseRevision": {
      "type": "integer",
      "minimum": 0,
      "description": "watchlist.list 读到的 revision"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    },
    "group": {
      "type": "object",
      "properties": {
        "groupId": {
          "type": "string"
        },
        "name": {
          "type": "string"
        },
        "order": {
          "type": "integer"
        }
      },
      "required": [
        "groupId",
        "name"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "revision",
    "group"
  ],
  "additionalProperties": false
}
```

相关动作 [`watchlist.group.rename`](#action-watchlist-group-rename)、[`watchlist.list`](#action-watchlist-list)

**watchlist.group.remove · 删自选分组**

`host` · `headless` · `mutable` · `15000 ms`

删自选分组(有成员时必须先移走或显式删成员;默认分组不能删)

**调用示例**

```json
{
  "name": "watchlist.group.remove",
  "args": {
    "baseRevision": 1,
    "groupId": "group_demo",
    "targetGroupId": "default"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "baseRevision"
  ],
  "properties": {
    "baseRevision": {
      "type": "integer",
      "minimum": 0
    },
    "groupId": {
      "type": "string"
    },
    "targetGroupId": {
      "type": "string",
      "description": "把组内成员移到这个分组(与 deleteItems 二选一)"
    },
    "deleteItems": {
      "type": "boolean",
      "description": "连组内成员一起删(与 targetGroupId 二选一)"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

相关动作 [`watchlist.list`](#action-watchlist-list)

**watchlist.group.rename · 给自选分组改名**

`host` · `headless` · `mutable` · `15000 ms`

给自选分组改名(同名被拒)

**调用示例**

```json
{
  "name": "watchlist.group.rename",
  "args": {
    "baseRevision": 1,
    "groupId": "group_demo",
    "name": "重点观察"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "groupId",
    "name",
    "baseRevision"
  ],
  "properties": {
    "groupId": {
      "type": "string",
      "description": "分组 id(从 watchlist.list 的分组里选)"
    },
    "name": {
      "type": "string",
      "description": "新分组名(去首尾空白后非空)"
    },
    "baseRevision": {
      "type": "integer",
      "minimum": 0
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    },
    "group": {
      "type": "object",
      "properties": {
        "groupId": {
          "type": "string"
        },
        "name": {
          "type": "string"
        },
        "order": {
          "type": "integer"
        }
      },
      "required": [
        "groupId",
        "name"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "revision",
    "group"
  ],
  "additionalProperties": false
}
```

相关动作 [`watchlist.group.add`](#action-watchlist-group-add)

**watchlist.list · 列自选:默认只给分组摘要与计数**

`host` · `headless` · `pure` · `10000 ms`

列自选:默认只给分组摘要与计数;条目用 include:["items"] 放大

**调用示例**

```json
{
  "name": "watchlist.list",
  "args": {}
}
```

```json
{
  "name": "watchlist.list",
  "args": {
    "include": [
      "items"
    ]
  }
}
```

```json
{
  "name": "watchlist.list",
  "args": {
    "groupId": "g-…",
    "include": [
      "items",
      "tags"
    ],
    "limit": 50
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "properties": {
    "groupId": {
      "type": "string",
      "description": "只看这个分组的条目;不给就是全部"
    },
    "limit": {
      "type": "integer",
      "minimum": 1,
      "description": "条目每页条数,默认 100,最大 500"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "include": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "items",
          "notes",
          "tags",
          "groupConfig",
          "groupView"
        ]
      },
      "description": "逐层放大:items(条目)/notes/tags(自动带 items)/groupConfig(动态定义、描述与 AI 列)/groupView(浏览计数)"
    },
    "detail": {
      "type": "string",
      "enum": [
        "compact",
        "full"
      ],
      "description": "full = 上面全部;默认 compact"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "required": [
    "revision",
    "updatedAt",
    "counts",
    "groups"
  ],
  "properties": {
    "revision": {
      "type": "integer",
      "description": "写操作要的 baseRevision"
    },
    "updatedAt": {
      "type": "integer",
      "description": "最后一次写入的 epoch 毫秒"
    },
    "counts": {
      "type": "object",
      "properties": {
        "groups": {
          "type": "integer",
          "description": "分组数"
        },
        "items": {
          "type": "integer",
          "description": "条目总数(所有分组,不是当前页)"
        },
        "pinned": {
          "type": "integer",
          "description": "置顶条目数"
        },
        "dynamic": {
          "type": "integer",
          "description": "动态分组数"
        }
      }
    },
    "groups": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "groupId": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "parentId": {
            "type": [
              "string",
              "null"
            ],
            "description": "顶层分组为 null"
          },
          "description": {
            "type": "string"
          },
          "aiColumns": {
            "type": "array",
            "items": {
              "type": "object"
            }
          },
          "views": {
            "type": "object"
          },
          "order": {
            "type": "integer"
          },
          "color": {
            "type": "string"
          },
          "itemCount": {
            "type": "integer"
          },
          "dynamic": {
            "description": "动态分组;默认 true 标记,include:[\"groupConfig\"] 时换成完整定义"
          }
        }
      }
    },
    "items": {
      "type": "array",
      "description": "只在 include 带 items(或 detail:\"full\")时出现",
      "items": {
        "type": "object",
        "properties": {
          "itemId": {
            "type": "string",
            "description": "membership id,remove/move/pin 用它"
          },
          "instrument": {
            "type": "object",
            "required": [
              "venue",
              "ticker"
            ],
            "properties": {
              "venue": {
                "type": "string"
              },
              "ticker": {
                "type": "string"
              },
              "market": {
                "type": "string"
              }
            }
          },
          "note": {
            "type": "string"
          },
          "tags": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "order": {
            "type": "integer"
          },
          "addedAt": {
            "type": "number"
          },
          "origin": {
            "type": "string"
          },
          "family": {
            "type": "string"
          },
          "name": {
            "type": "string"
          },
          "groupId": {
            "type": "string"
          },
          "pinned": {
            "type": "boolean"
          }
        }
      }
    },
    "total": {
      "type": "integer",
      "description": "按 groupId 过滤后的条目总数;带 items 时才有"
    },
    "cursor": {
      "type": "string",
      "description": "上次返回的 nextCursor"
    },
    "limit": {
      "type": "integer"
    },
    "hasMore": {
      "type": "boolean"
    },
    "nextCursor": {
      "type": "string"
    }
  }
}
```

相关动作 [`watchlist.add`](#action-watchlist-add)、[`data.view_instrument`](#action-data-view_instrument)

**watchlist.move · 改 membership 的 groupId**

`host` · `headless` · `mutable` · `15000 ms`

改 membership 的 groupId(不复制)

**调用示例**

```json
{
  "name": "watchlist.move",
  "args": {
    "baseRevision": 1,
    "itemIds": [
      "item_demo"
    ],
    "groupId": "default"
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "itemIds",
    "groupId",
    "baseRevision"
  ],
  "properties": {
    "baseRevision": {
      "type": "integer",
      "minimum": 0
    },
    "itemIds": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "groupId": {
      "type": "string"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

相关动作 [`watchlist.list`](#action-watchlist-list)

**watchlist.pin · 置顶/取消置顶 membership**

`host` · `headless` · `mutable` · `15000 ms`

**调用示例**

```json
{
  "name": "watchlist.pin",
  "args": {
    "baseRevision": 1,
    "itemIds": [
      "item_demo"
    ],
    "pinned": true
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "itemIds",
    "pinned",
    "baseRevision"
  ],
  "properties": {
    "baseRevision": {
      "type": "integer",
      "minimum": 0
    },
    "itemIds": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "string"
      }
    },
    "pinned": {
      "type": "boolean",
      "description": "true 置顶 / false 取消"
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

相关动作 [`watchlist.list`](#action-watchlist-list)

**watchlist.remove · 按 membership id 删**

`host` · `headless` · `mutable` · `15000 ms`

按 membership id 删;给 instrument 时删它所有 membership

**调用示例**

```json
{
  "name": "watchlist.remove",
  "args": {
    "baseRevision": 1,
    "itemIds": [
      "item_demo"
    ]
  }
}
```

**参数 schema（`args`）**

```text
{
  "type": "object",
  "required": [
    "baseRevision"
  ],
  "properties": {
    "baseRevision": {
      "type": "integer",
      "minimum": 0
    },
    "itemIds": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "membership id 列表"
    },
    "instrument": {
      "type": "object",
      "description": "要删掉全部分组记录的标的",
      "required": [
        "venue",
        "ticker"
      ],
      "properties": {
        "venue": {
          "type": "string"
        },
        "ticker": {
          "type": "string"
        },
        "market": {
          "type": "string"
        }
      }
    }
  }
}
```

**成功返回 schema（`returns`）**

```text
{
  "type": "object",
  "properties": {
    "revision": {
      "type": "integer"
    }
  },
  "required": [
    "revision"
  ],
  "additionalProperties": false
}
```

相关动作 [`watchlist.list`](#action-watchlist-list)

## 核对执行结果

**在策略页找到对应的执行会话，再核对委托和成交。**

![在策略页找到对应的执行会话，再核对委托和成交。](/blume-assets/content/content/_screenshots/20-actions.png)
