# 宿主 SDK 接口

主入口公开 CanvasHost、Target、CommandRequest、CommandResult、Operation、CanvasState、MutationOptions、ChangeReceipt，以及 executeCommand/executeOnHost。宿主负责授权、原子事务、保存回执和任务归属。

## 画布接口

| 方法 | 要求 |
|---|---|
| read(signal) | 当前完整状态及 revision，包含人工尚未保存编辑。 |
| apply(operations, options) | 整批预检，核对 expectedRevision，requestId 重放，真实保存后返回回执。 |
| history(action, options) | 宿主实际 list/undo/redo；保存失败重试不能重复撤销。 |
| flush(options) | 可选显式保存确认；project save/flush 需要此能力。 |
| readResource(collection,key) | 可选 images/media 原件，用于真实素材渲染。 |
| close() | 排空已接受操作并释放所属会话。 |

examples/sdk-host.ts 提供严格类型示例，examples/sdk-workspace.mjs 可在独立工作区运行。宿主不可把业务数据库悄悄替换为文件工作区，也不能在保存未确认时返回 saved=true。

NativeSessionHost(target,session,readDocument,rename?) 适配真实 CanvasSession；readDocument 读取同一 store，rename 只更新同一 store，flush 复用原生保存队列。viewport/selection/title 不凭空创建图形历史。

openWorkspaceSession(directory,create?) 持有原生目录锁、任务与存储。execute 接受 command/input/projectId/options；最后 await close()。executeCommand 的 workspace 模式适合逐次 CLI 调用，可启动专属 worker；长会话 SDK 可直接使用 openWorkspaceSession。

## 原生服务与浏览器

nativeBridgeRoutes(listTargets,{storage,engine,hostFor}) 挂载自有 /ic-canvas/v1；engine 使用宿主已有 ModelTasks，hostFor 可返回 NativeRouterHost。桥接关闭不关闭注入的共享引擎；宿主按 bridge → engine → storage 顺序关闭。

浏览器入口提供 registerNativeProjectAccess、createNativeProjectManager、registerNativeNavigation。项目读取/改名/创建走同一原生 store，打开/关闭走原生路由；完整补丁见 NATIVE_BRIDGE.md。其他宿主可实现自己的 CanvasHost，无需采用原生文件存储。

## 合同与检验

describeCommand/discoverCommands/commandInputs/parseCommandInput/jsonSchema 可共享输入合同。顶层未知字段拒绝，元数据保留扩展 JSON。CLI/REPL/MCP/worker/SDK 用同一校验；REPL/MCP 固定启动目标。

接入时验证目标匹配、revision 冲突、无效批次零写入、重复 requestId、保存失败、取消、历史重试、退出排空和结果归属。供应商提交不可当作图形事务回滚；wait 超时不声称远端取消。批量媒体结果使用 partial/outcomes，不丢弃成功原件。
