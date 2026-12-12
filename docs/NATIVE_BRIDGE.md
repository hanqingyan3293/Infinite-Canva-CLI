# 原生工作台接入

在线编辑通过原生 CanvasSession 事务、历史和保存队列；生成复用既有 ModelTasks；项目管理使用原生 store 和路由。接入补丁针对来源清单中的 1.0.0 备份，其他版本先核对接口。

## 安装依赖与补丁

在宿主 server/workbench 可解析的依赖范围安装交付 npm 包，在原生源码根审核和应用 examples/native-host.patch。工作区仓库需在实际使用包的 package 中声明依赖。

    git apply --check PATH_TO_CLI/examples/native-host.patch
    git apply PATH_TO_CLI/examples/native-host.patch

补丁涉及 8 个文件：服务客户端枚举；HTTP 共享任务服务及关闭排空；原子 JSON 记录适配；模型逐结果收据；浏览器项目读取/改名/管理；插件运行时注册；CanvasMcpBridge 注册原生路由。原文件列表以补丁为准。

导入边界：

- @local/infinite-canvas-cli：服务适配与通用 SDK。
- @local/infinite-canvas-cli/browser：浏览器 store/路由注册，不加载 Node 模块。
- @local/infinite-canvas-cli/storage-records：兼容原记录读写 API；Windows 原子替换短暂冲突有界重试。
- @local/infinite-canvas-cli/model-results：逐结果保留成功原件、失败索引和收据。

服务调用 nativeBridgeRoutes(listTargets, {storage, engine, hostFor})，engine 是宿主已有 ModelTasks，hostFor 返回 NativeRouterHost。关闭先 await bridge.close()，再关闭共享引擎与存储，避免第二个目录所有者或任务引擎。

scripts/native-integration.mjs 从不可变快照生成补丁。应用前先核对宿主版本，并使用 git apply --check 检查；脚本只生成可评审文件，不改写宿主源码。

## 插件与目标

宿主运行后用原插件上传接口安装：

    ic-canvas --url http://127.0.0.1:PORT bridge install
    ic-canvas --url http://127.0.0.1:PORT client list

未启动服务时可使用 --workspace DIRECTORY bridge install。安装回执含原生插件身份和 SHA256。更新后刷新页面并重新查询 client/binding；插件安装器接受新版不等于旧网页已加载新版。

项目库页面也可以管理项目，只需明确 clientId：

    ic-canvas --config ./cli.json --url http://127.0.0.1:PORT --client CLIENT project list
    ic-canvas --config ./cli.json --url http://127.0.0.1:PORT --client CLIENT --request-id create-001 project create --title '新画布'
    ic-canvas --config ./cli.json --url http://127.0.0.1:PORT --client CLIENT project open PROJECT
    ic-canvas --config ./cli.json node add --id intro --text '来自 CLI'
    ic-canvas --config ./cli.json project save
    ic-canvas --config ./cli.json project close

原生创建自动分配 ID；相同页面会话内可按同 requestId 重试保存，避免创建重复项目。打开/关闭先 flush 原项目，原生导航后确认同客户端项目状态，再更新 CLI 上下文；关闭不关闭浏览器或后台模型引擎。

## 在线生成

渠道通过原生设置或未占用工作区配置；CLI 不读取其他项目的密钥。model list/protocols、generate run 和 task 全流程支持 live：

    ic-canvas --config ./cli.json model list --capability image
    ic-canvas --config ./cli.json --request-id image-001 generate run image-node
    ic-canvas --config ./cli.json --jsonl task watch image-001 --timeout 900
    ic-canvas --config ./cli.json task export image-001 --output ./result.png

提交读取当前网页中尚未保存的图；结果通过原生事务保存。自动应用只发往原 client/project 且节点摘要未变；页面关闭仍可 task get/results/export。新页面打开同项目并明确选择后，task apply 可接收未应用结果；已修改节点不覆盖。批量结果检查 partial 和 outcomes。

## 保存、历史与证据

saved=true 确认原生 flush；SAVE_FAILED 用相同参数和 requestId 重试，历史操作不会多撤一次。纯标题/视口变化不制造图形历史。在线重放与历史限当前原生会话；刷新重新发现 clientId，视口沿用原浏览器偏好。

独立开发期间的原生网页定向验收覆盖编辑、项目生命周期、保存、历史及生成结果应用；公开验证边界见 CAPABILITIES.md 和 artifacts/validation.json。本仓库不包含原始本机浏览器会话记录。协议供应商使用本机服务，真实外部供应商尚待授权验证。
