# Infinite Canvas CLI

**用命令行、SDK 和 AI Agent 操作 Infinite Canvas。**

[English](README.en.md) · [命令参考](docs/COMMANDS.md) · [宿主接入](docs/NATIVE_BRIDGE.md) · [验证范围](docs/CAPABILITIES.md)

Infinite Canvas CLI 提供离线画布编辑、工作区管理、在线画布桥接和生成任务控制。CLI、REPL、MCP 与 TypeScript SDK 使用同一组命令和 Schema，适合脚本批处理、Agent 工具调用，以及接入已有应用。

仓库名为 **Infinite-Canva-CLI**，产品名为 **Infinite Canvas CLI**，命令为 `ic-canvas`。它针对 basketikun 的 [Infinite Canvas](https://github.com/basketikun/infinite-canvas)，是独立的 CLI 与适配层；与 Canva 设计平台无关。

## 能做什么

- 编辑文本、图片、音频、视频和配置节点，管理连线、分组、布局、选区和视口。
- 批量预检与原子写入，使用 revision 检查并发修改，使用 requestId 避免重复执行。
- 管理项目、素材、提示词、渠道与模型，导入导出原生 ZIP，备份和恢复工作区。
- 提交文本、图片、音频、视频生成任务，查询进度、取回原件、处理部分成功及中断恢复。
- 通过原生桥接操作明确的网页画布，共用宿主的保存、历史和模型任务引擎。
- 提供 JSON/JSONL 输出、交互 REPL、MCP stdio 服务、SDK 和 shell 补全。

## 安装

当前版本：`0.1.0-rc.1`，候选版。需要 **Node.js 22+** 与 **pnpm 11.25.0**。Windows / Node.js 24 已在本地通过；GitHub Actions 的 Windows Node.js 24、Ubuntu Node.js 22 和 24 均通过（CI run 48922315696）；macOS 暂未验证。

克隆本仓库并进入目录后运行：

```sh
pnpm install --frozen-lockfile
pnpm build
node bin/ic-canvas.mjs --help
```

依赖和锁文件固定版本，原生构建许可仅作用于本仓库。构建会生成 SDK 类型、桥接插件包和命令目录。运行时使用 `bin/` 与 `dist/`；直接执行 TypeScript 源码会绕过构建适配。

本包尚未发布到 npm。需要可分发安装包时运行 `pnpm release:prepare`，见[发布说明](docs/PUBLISHING.md)。本地 tarball 的包名为 `@local/infinite-canvas-cli`。

## 五分钟上手

下面的命令在一个新建工作区中创建画布、写入文本并导出 ZIP，不需要供应商账号或网页服务。目标参数放在子命令前：

```sh
node bin/ic-canvas.mjs --config ./cli.json --workspace ./canvas-demo project create --id demo --title "示例画布"
node bin/ic-canvas.mjs --config ./cli.json --workspace ./canvas-demo project open demo
node bin/ic-canvas.mjs --config ./cli.json node add --id intro --text "你好，无限画布"
node bin/ic-canvas.mjs --config ./cli.json inspect
node bin/ic-canvas.mjs --config ./cli.json render --output ./overview.svg
node bin/ic-canvas.mjs --config ./cli.json project export --output ./demo.zip
node bin/ic-canvas.mjs --config ./cli.json project close
```

`project open` 保存 CLI 上下文；`project close` 确认保存后解除选择。SDK 不写 CLI 的全局上下文。更多可执行用法见 [examples/README.md](examples/README.md)。

### 三种工作模式

| 模式 | 目标 | 适用场景 |
|---|---|---|
| `document` | `--document ./scene.json` | 离线编辑指定 JSON，不提交生成任务 |
| `workspace` | `--workspace ./canvas-demo --project demo` | 无网页使用项目、素材、归档及任务；长任务使用独立 worker |
| `live` | `--url http://127.0.0.1:PORT --client CLIENT --project PROJECT` | 通过宿主桥接操作明确的网页客户端和项目 |

运行中的原生服务会持有工作区锁，此时使用 `live`。在线接入需要宿主安装适配包、应用补丁并启用桥接插件，详见 [NATIVE_BRIDGE.md](docs/NATIVE_BRIDGE.md)。

### 批量编辑与生成

```sh
node bin/ic-canvas.mjs --document ./scene.json project create --id scene
node bin/ic-canvas.mjs --document ./scene.json --dry-run apply --input examples/operations.json
node bin/ic-canvas.mjs --document ./scene.json --request-id edit-001 apply --input examples/operations.json
node bin/ic-canvas.mjs schema generate.run
```

生成需要自己的渠道与模型配置，见[配置与任务示例](examples/README.md)。`flow create` 只建图，`generate run` 才提交请求。等待超时或 Ctrl+C 只停止等待；`task cancel` 不表示供应商已确认取消。任务部分成功时检查 `partial` 与 `outcomes`，用 `task export` 获取已成功的原件。

### SDK 与 MCP

```js
import { openWorkspaceSession } from '@local/infinite-canvas-cli';

const session = await openWorkspaceSession('./my-workspace', true);
try {
  const result = await session.execute({
    command: 'project.create',
    input: { id: 'demo', title: 'Created by SDK' },
    projectId: 'demo',
  });
  console.log(result);
} finally {
  await session.close();
}
```

在源码仓库中运行 `node examples/sdk-workspace.mjs ./my-workspace`。外部应用通过 tarball 安装包；`@local` 是当前包名的一部分。

```sh
node bin/ic-canvas.mjs --document ./scene.json mcp
node bin/ic-canvas.mjs --document ./scene.json repl
node bin/ic-canvas.mjs completion powershell
```

MCP 提供 `canvas_discover`、`canvas_schema` 和 `canvas_command`，固定启动时的目标。配置范例见 [MCP.md](docs/MCP.md)，Agent 指南见 [SKILL.md](skills/ic-canvas-cli/SKILL.md)。

## 状态与限制

独立开发环境曾完成 30 项自动测试、安装包冒烟测试与原生网页定向验收。此发布副本的重新验证记录由 `pnpm verify` 和 `pnpm smoke:package` 写入 `output/`（本地生成，不进入 Git）；公开边界见 [CAPABILITIES.md](docs/CAPABILITIES.md) 和 [validation.json](artifacts/validation.json)。GitHub CI 结果以仓库实际运行记录为准。

- 固定来源中的 24 个模型协议有本机 HTTP/SSE 回环覆盖；真实外部供应商尚待授权验证。
- 原生桥接补丁针对 Infinite Canvas 1.0.0 快照；其他版本需要核对接口。
- 渲染来自画布数据与真实图片素材，音视频显示结构占位；它不是原生网页截图。
- 在线历史与编辑重放限当前页面会话；生成任务保留独立的持久状态。

## 开发与来源

```sh
pnpm verify
pnpm audit:publication
pnpm release:prepare
```

[CONTRIBUTING.md](CONTRIBUTING.md) 说明开发与测试；[ARCHITECTURE.md](docs/ARCHITECTURE.md) 解释实现；[SECURITY.md](SECURITY.md) 说明漏洞报告和私有数据边界。

本项目复用 basketikun 的 Infinite Canvas MIT 源码。`vendor/infinite-canvas` 保留 1.0.0 来源快照的 911 个文件，通过 [source-manifest.json](artifacts/source-manifest.json) 校验字节。独立实现与适配位于 `src/` 和 `scripts/`。

采用 [MIT License](LICENSE)。上游版权保留，依赖许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
