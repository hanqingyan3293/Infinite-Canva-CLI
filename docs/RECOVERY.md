# 任务与数据恢复

## 等待、取消与丢回执

WAIT_TIMEOUT 和 Ctrl+C 只停止当前 CLI 等待。用 task get/results 再查；task cancel 停止本地执行与轮询，但 remoteCancelConfirmed=false，不代表供应商撤销任务或费用。

相同 requestId 只能对应原目标和原输入。已开始提交但任务记录缺失时返回 SUBMIT_UNCERTAIN，不能自动换 ID 再发。供应商收到请求却丢失响应时，原任务会保留失败/中断状态；重复相同请求读取该任务，不再次提交。

可信远端视频身份含远端任务 ID、固定调用方式和连接指纹。重启续查不重新生成；渠道改变则暂停，恢复原配置后再 resume。没有可信远端身份的任务不自动重发。实际 worker 强制终止后重开续查的定向证据在 tests/worker-crash.test.mjs，提交次数为 1。

## 部分成功与目标变化

批量媒体逐项保存 outcomes；下载失败不丢弃其他已成功原件。partial=true 时检查原索引与错误码，task export 只导出成功文件。没有成功项仍为 failed；不要把命令 ok=true 解释为任务全部成功。

任务归属绑定原项目、节点及节点摘要。人工编辑、节点删除或页面关闭后不自动覆盖；task results/export 可读取原件。重新打开同一个项目并明确绑定新 clientId 后，用 task apply 接收未应用结果；节点内容必须仍匹配提交时摘要。已应用任务不可借此迁移到另一节点。

live 生成复用原服务引擎；查询和原件导出不依赖页面保持打开。自动结果应用只发往提交时的客户端与项目。workspace 结果走持久事务日志；live 结果走原生 CanvasSession。

## 原生保存未确认

SAVE_FAILED 的 details.committed 表示已进入原生会话但保存未确认。使用相同参数和 requestId 重试，不换 ID 再执行一次撤销。project save/flush 可显式确认；revision 过期先重新读取。

live 图形历史、编辑重放及原生创建缓存属于当前页面会话；关闭或刷新后不能冒充持久历史。刷新重新查询 client list，旧 clientId 返回 CANVAS_DISCONNECTED。同浏览器与新浏览器的视口偏好不同。

## 工作区锁与正常退出

目录由原生服务或独立 worker 单独持有；运行中服务请使用 live。worker stop 核对工作区、PID、命令行和健康身份后停止所属进程。不要删除仍被占用的锁文件。project close 只解除项目选择并确认保存，长任务由引擎继续；停止后台进程使用 worker stop。

Windows 同时读取任务记录可短暂阻止原子 rename；适配层只重试文件替换，有上限且不预删旧记录。永久失败会报告错误，不重复供应商请求。

## 归档、插件与备份

归档先检查资源碰撞，失败清理新记录和原件；ARCHIVE_ROLLBACK_INCOMPLETE 时保留工作区并运行 workspace check。插件更新先保存旧包与管理状态；PLUGIN_ROLLBACK_INCOMPLETE 表示恢复未确认，保留现场。

workspace backup 是私有完整备份，包含渠道密钥；最多 300MiB 内容，备份期间数据变化会拒绝。restore 校验文件摘要并写入新目录，不覆盖现有目录。项目和素材 delete 保留回收记录，trash restore 恢复；purge --yes 只永久移除回收记录，原件仍由引用机制保护。

workspace check 检查项目结构与媒体引用。损坏或缺少原件会指出集合及记录 ID；先从原 ZIP、备份或原件修复，不能以空白媒体冒充恢复成功。
