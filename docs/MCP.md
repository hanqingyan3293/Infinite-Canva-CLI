# MCP 接入

先完成源码构建，或在独立目录安装本地 tarball。MCP 使用 stdio，目标在启动时固定。以下是通用客户端配置，按客户端实际的配置入口填写，并把路径改为本机绝对路径：

```json
{
  "mcpServers": {
    "infinite-canvas": {
      "command": "node",
      "args": [
        "/absolute/path/to/Infinite-Canva-CLI/bin/ic-canvas.mjs",
        "--document", "/absolute/path/to/scene.json",
        "mcp"
      ]
    }
  }
}
```

Windows 路径可使用正斜杠，或按 JSON 规则转义反斜杠。workspace 模式把目标参数换成 `--workspace DIRECTORY --project ID`；live 模式使用 `--url URL --client CLIENT --project PROJECT`。不要在 MCP 参数中填写供应商密钥。

建议调用顺序：

1. `canvas_discover` 了解实际命令和限制。
2. `canvas_schema`，传入 `{"name":"node.add"}`，查询参数。
3. `canvas_command`，传入 `{"command":"node.add","input":{"id":"intro","text":"Hello"},"requestId":"intro-001"}`。

新建的 document 目标先调用 `project.create`。编辑读取 revision 后可用 expectedRevision 防止覆盖并发变化。MCP 使用 `task.get/wait/results` 查询任务，连续事件监控使用终端的 `task watch`。

工具结果包含 JSON 信封；同时检查 `ok` 和任务业务状态。固定会话不能偷偷切换到其他目标，需要切换时重新启动 MCP 服务。自然语言 Agent 指南见 [Skill](../skills/ic-canvas-cli/SKILL.md)。
