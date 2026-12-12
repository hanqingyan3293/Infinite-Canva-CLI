# 命令与输出

普通命令输出一份 JSON 信封；--jsonl 使用紧凑 JSON 行，task watch 则输出有序状态事件。全局目标与控制参数放在子命令前。实际输入以 schema COMMAND 为准，完整机器目录随包提供 artifacts/command-catalog.json。RC1 总体边界见 artifacts/validation.json。

## 三种目标

    ic-canvas --document ./scene.json node list
    ic-canvas --workspace ./canvas --project scene node list
    ic-canvas --url http://127.0.0.1:PORT --client CLIENT --project PROJECT node list

--config 指定 CLI 连接和上下文文件；project open/select 保存上下文，project close 先确认保存。连接地址、网页客户端、画布项目是三个不同身份；失效后重新发现，不自动切换到其他活跃页。

## 命令表

| 命令组 | 子命令 | 模式与条件 |
|---|---|---|
| project | list/create/get/open/select/close/rename/save/flush/validate/diff/export/import/duplicate/delete | 编辑/保存/打开关闭支持三模式；live 列表创建通过原生项目库；ZIP、导入、复制和删除使用 workspace。live 创建由原生分配 ID。 |
| inspect/apply | inspect；apply --input FILE 或 - | 三模式；最多 200 操作，预检后原子应用，支持 dry-run、revision 和 requestId。 |
| node | list/get/add/update/move/resize/delete/duplicate/export | 编辑支持三模式；原件 ZIP export 使用 workspace；长文本使用 UTF-8 text-file。 |
| edge/group/layout | list/add/delete；create/ungroup/members；align/distribute/grid | 三模式；不嵌套组，移动组带成员；无效端点整批拒绝。 |
| selection/viewport/history | get/set/clear；get/set；list/undo/redo | 三模式；live 使用原生会话历史及浏览器偏好。 |
| template/flow | capture/apply；create | 三模式；模板结构 JSON 不携带原件，跨工作区资源使用项目 ZIP。flow create 不提交模型。 |
| asset | list/get/import/insert/update/delete/references/export/preview | workspace；四类素材和明确 URL；图片支持缩略图；删除库身份保留原件。 |
| prompt | search/get/add/update/import/export | workspace；保留提示词原文。 |
| channel/model | list/add/update/import/export/delete/key；list/protocols/fetch | 配置修改使用 workspace；live 可查询 model list/protocols；输出密钥脱敏。 |
| generate/task | run；list/get/results/wait/watch/cancel/resume/apply/export | workspace/live；workspace 使用专属 worker；live 复用宿主 ModelTasks。 |
| plugin | list/info/inspect/install/update/enable/disable/remove/registry | workspace；本地 tarball 可核对 SHA256，失败安装恢复旧版。 |
| plugin/tool/client/bridge | tools/call；list/call；list；install | 工具调用需明确 live 目标和最新 binding；bridge install 可走在线安装器或未占用工作区。 |
| workspace/trash/worker | stats/check/backup/restore；list/restore/purge；start/stop | workspace；restore 写新目录；purge 需要 --yes。 |
| render | --output PNG/SVG/MD | 三模式；实际图片素材可嵌入；音视频为结构占位；非原生截图。 |
| repl/completion/mcp | REPL；powershell/bash/zsh；stdio | REPL/MCP 固定目标；REPL 输入 command.name 加 JSON；MCP 支持目录、Schema、共享命令。 |
| doctor/discover/schema/connect/context | 诊断/目录/类型；连接管理；上下文 | 控制命令使用 mode=control、target=null；connect check 返回实际 live 目标。 |

## 输入与事务

    ic-canvas --workspace ./canvas --project scene --expected-revision REV --request-id edit-001 --dry-run apply --input changes.json
    ic-canvas --workspace ./canvas --project scene --expected-revision REV --request-id edit-001 apply --input changes.json
    ic-canvas --workspace ./canvas --project scene node add --text-file ./多行提示词.txt

JSON 操作文件可为数组或 {"ops": [...]}。支持同批新节点引用、操作别名、保留未知扩展字段。生成使用独立任务身份，撤销图形不会撤销外部调用或退款。

## 任务结果

任务 status=completed 表示已完成可取得的结果；批量媒体同时检查 partial 和 outcomes。每项含 index、status、result 或 code。task export 只写实际成功原件，返回 partial 与文件列表；不会自动重新生成失败项。原生 metadata.images 保留成功/错误槽位和原索引。

停止 wait/watch 不取消生成；task cancel 返回 remoteCancelConfirmed=false。只有保留可信远端身份的 paused 视频任务可 resume。失败、丢回执、目标变化与页面关闭的处理见 RECOVERY.md。

## 信封与退出码

信封字段为 schemaVersion、ok、command、mode、target、requestId、data、warnings、error。列表默认返回摘要和资源引用；导出写明确路径。ok 表示命令执行成功，task get/wait 的任务是否成功还需看 data.task.status/partial。

| 退出码 | 含义 |
|---:|---|
| 0 | 命令成功，仍需读取业务状态 |
| 2 | 输入/参数无效 |
| 3 | 连接、配置、目标不可用 |
| 4 | 版本/身份冲突或工作区占用 |
| 5 | 操作失败 |
| 6 | 命令以 PARTIAL 错误结束；任务部分产物另外由 partial 标志报告 |
| 7 | 等待超时，任务仍可查询 |
| 130 | 本地中断 |

常见修复：INPUT_INVALID → schema；REVISION_CONFLICT → 重新读取 revision；CANVAS_DISCONNECTED/CHANGED → client list 并明确选择；SAVE_FAILED → 同 requestId 重试确认保存；WORKSPACE_LOCKED → 使用 live 或正常关闭目录所有者；SUBMIT_UNCERTAIN → 查询原记录及供应商，禁止盲重发。
