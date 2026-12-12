---
name: ic-canvas-cli
description: 使用 ic-canvas CLI 或 MCP 操作 Infinite Canvas 的明确项目，编辑画布、复用素材模板、跟踪生成任务及导出归档；适用于已配置本工具的 document、workspace 或原生 live 目标。
---

先运行 ic-canvas discover 查询当前安装版本的模式与限制，再用 schema COMMAND 查询所需参数。不要从同名白板软件推断兼容性。

选择目标：document 指定一个原生 JSON；workspace 指定独立原生工作区目录，并在画布操作中明确 projectId；live 先 client list，再固定本机服务、clientId、projectId。未知连接、页面关闭或项目切换后，重新发现目标，不自动选另一个活跃页。运行中的原生服务拥有目录锁，应走 live 接口。

编辑旅程：inspect 取概览，node get 按 ID 取正文；复杂文本用 UTF-8 文件。多步纯编辑用 apply 操作文件，必要时 dry-run；使用读取结果的 revision 和稳定 requestId 提交。写回执包含实际变化和保存状态，无须每次重新取全图。需要真实组就用 group create，不用标题文本模拟；组不能嵌套，移动组会带动成员。

CLI 的全局目标参数放在命令前。命令输入采用 schema 返回的字段名；MCP/SDK 使用 textFile、promptFile、expectedRevision 等字段，CLI 对应 --text-file、--prompt-file、--expected-revision。顶层未知字段拒绝。复杂元数据可用 JSON；PowerShell 中复杂输入优先文件，避免拼接字符串转义。

MCP 依次使用 canvas_discover、canvas_schema、canvas_command；服务启动时已固定目标，调用中不能切换其他画布。REPL 同样固定启动目标，输入 command.name 加 JSON 对象，或完整请求 JSON 行。

生成前用 model list 取得真实模型 ID，flow create 建图，generate run 提交。workspace 自动启动明确归属的工作进程；task get/watch/wait 查询，task export 取原件。等待超时只停止等待，取消和远端确认取消是不同状态；不要将已提交说成完成。

同一 requestId 只能对应同一目标和参数。生成丢回执后先查原任务；SUBMIT_UNCERTAIN 时不要自动换 ID 再次提交。可信远端任务可续查；目标节点已变化时保留结果，用 task results/export 取回，不覆盖人工修改。

在线编辑需要原生桥接插件及服务接入。project open/select/close 连接原生 store 和导航，CLI 保存上下文；MCP/REPL 仍固定启动目标。project save/flush 确认原生保存；SAVE_FAILED 按原 requestId 重试。live 生成复用宿主 ModelTasks；页面关闭仍可查询/导出，同项目重新打开后可明确 task apply；节点变化不覆盖。在线历史和重放只属于当前页面会话。

批量媒体检查 task.partial 和 outcomes，每项保留原索引及成功引用或错误码；task export 只写成功原件，不自动重试失败项。workspace cleanup 默认预览，确认后仅删除未引用原件，历史/回收站/任务收据也保护媒体。

项目 ZIP 含资源时用 workspace 导出/导入；document JSON 是结构文件。render 结果声明实际嵌入图片、遗漏媒体及是否原生截图，按返回字段描述结果。媒体默认传文件引用，不把大段 base64 塞进概览。

删除后可用 trash 恢复；purge 永久移除回收记录。备份包含私有配置和凭据，恢复到新目录。输出和普通渠道导出应脱敏。使用用户为任务明确提供的模型配置，不从别的项目寻找凭据。
