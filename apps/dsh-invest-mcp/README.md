# dsh-invest-mcp

让 Claude Code、Codex 等 MCP 客户端调用本机 DSH 投资工作台。每个客户端通过 stdio 启动一个独立进程，共用正在运行的工作台、已配置的数据源和指定工作区。MCP 进程不监听网络端口，也不会自行启动或关闭 DSH。

## 从源码接入

1. 启动已启用 `dsh-invest-workbench` 的 DSH 桌面版或 Web 版。
2. 在仓库根目录安装依赖并构建。Node 版本要求为 `^22.19.0 || >=24.0.0`。

```sh
pnpm install --frozen-lockfile
pnpm --filter dsh-invest-mcp build
node apps/dsh-invest-mcp/bin/dsh-invest-mcp.js --version
```

3. 按客户端选择一条命令。把脚本路径换成上一步产物的绝对路径，把 `/path/to/workspace` 换成你在 DSH 使用的投资工作区。Windows 可以用 `D:/projects/...` 形式的路径。

```sh
claude mcp add --transport stdio dsh-invest -- node "/path/to/dsh-invest/apps/dsh-invest-mcp/bin/dsh-invest-mcp.js" --workspace "/path/to/workspace"
```

```sh
codex mcp add dsh-invest -- node "/path/to/dsh-invest/apps/dsh-invest-mcp/bin/dsh-invest-mcp.js" --workspace "/path/to/workspace"
```

4. 新开一个客户端会话，试试下面的请求。

> 用 dsh-invest 的 invest_action 查看有哪些行情动作。搜索茅台，列出匹配的市场和数据源，再用返回的完整标的身份查最新报价。说明数据时间和是否为旧快照。

## 如何调用

MCP 的 `tools/list` 返回一个工具 `invest_action`。这样客户端只需要加载一次工具定义，工作台插件增删动作后也能重新发现。按顺序把以下 JSON 作为工具参数传入，每行一次。

```jsonl
{"name":"list_actions","args":{"query":"data."}}
{"name":"view_action","args":{"actionName":"data.search_instrument"}}
{"name":"data.search_instrument","args":{"query":"茅台","limit":5}}
{"name":"view_action","args":{"actionName":"data.read_quotes"}}
```

取搜索结果的 `rows[].instrument` 原样放入 `instruments`。例如搜索结果包含以下标的时，可以调用

```json
{"name":"data.read_quotes","args":{"instruments":[{"venue":"tencent","market":"stock","ticker":"600519"}]}}
```

- `list_actions` 省略 `query` 时列出本连接获准的宿主动作。搜索按名称和标题做不区分大小写的子串匹配。
- `view_action` 返回参数定义及可用的示例、返回结构和关联动作。截图等依赖前台页面的动作不可用。
- 文本与 `structuredContent` 携带同一份 JSON。检查 `isError`、`ok` 和业务结果中的 `ok`。写入调用断开或超时后先检查实际状态，避免重复提交。
- 大结果如带有 `format: "json-parts"`，把 `result.next` 整体作为下一次工具参数，直到 `next` 为 `null`。按 `parts[].path` 和 `offset` 还原内容。快照仅当前 MCP 连接可读，最多保留 10 分钟。业务分页的 `nextCursor` 仍传给原动作。

## 权限

默认只开放宿主标为 `pure` 的 `data.*` 和 `settings.list_sources`。查询可能使用工作台配置的付费数据源和配额。要读取图表或策略，在启动命令末尾按完整动作名追加授权，例如 `--allow chart.list --allow strategy.list`。更新配置后重启 MCP 连接。可用的宿主动作可用 `dsh-invest list --no-spawn` 查看。

**只给可信的客户端授权。** `--allow` 对整条连接生效，按动作名放行，无法限制动作的参数。授权账户查询可能让模型看到私有数据，授权写入或交易动作可能改变工作区或产生真实委托。MCP 不额外提供逐次审批，工作台自身的校验仍生效。签发密钥的 `executor.api_key.create` 不通过 MCP 开放。工作台内要求真实 DSH 会话或页面的功能可能拒绝外部调用。

## 连接与排查

- 工作区依次取 `--workspace`、`DSH_INVEST_WORKSPACE`、MCP 进程当前目录。建议显式指定，确保工作台与客户端读取同一份配置。
- 宿主依次取 `--endpoint <记录文件>`、成对的 `DSH_INVEST_URL` 和 `DSH_INVEST_TOKEN`、`$DSH_HOME/invest/hosts/<pid>.json`。默认 `DSH_HOME` 为 `~/.dsh`。自动发现优先匹配工作区，有多个候选时请显式指定记录。只接受本机回环地址。令牌由工作台生成，不要粘贴到对话或提交到项目配置。
- 客户端能看到工具但调用提示未连接时，确认工作台和 MCP 进程使用同一用户及 `DSH_HOME`。使用自动发现时，启动或重启 DSH 后重新调用 `list_actions` 即可。指定记录时，重启后 PID 可能变化。
- 协议方向沿用 DeepSeek Harness `@deepseek-ai/dsh-cua-mcp@0.4.1-alpha.1` 的 stdio 服务方式。本包与 CLI 共用宿主客户端，读取 `GET /dsh-invest/actions` 并将已授权的动作交给 `POST /dsh-invest/actions/<name>`。不需要在 DSH 的 MCP 客户端面板中添加本服务。
