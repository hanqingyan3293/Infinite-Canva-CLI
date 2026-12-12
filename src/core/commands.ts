import path from 'node:path';
import {fileURLToPath} from 'node:url';
import { readFile } from 'node:fs/promises';
import { randomUUID,createHash } from 'node:crypto';
import type { CanvasHost, CanvasState, CommandRequest, CommandResult, JsonObject, Operation } from '../contracts.js';
import { errorInfo, invariant } from './errors.js';
import { readJson, atomicJson, digest, writeOutputs } from './files.js';
import { inspectState, nodeDetails, flowOperations, validateDocument, selectDocument, changes } from './document.js';
import { documentHost, createDocumentFile } from '../adapters/document.js';
import { openWorkspace, listProjects, createProject, workspaceHost } from '../adapters/workspace.js';
import { LiveHost, LiveConnection,fetchJson } from '../adapters/live.js';
import { assetCommand, library } from './resources.js';
import { exportProject, importProject, exportNodeResources } from './archive.js';
import { projectLifecycle, trashCommand } from './project-commands.js';
import { modelCommand } from './models.js';
import { findWorker,startWorker,sendToWorker } from './worker-client.js';
import { render } from './render.js';
import { captureTemplate,instantiateTemplate } from './templates.js';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import {pluginCommand} from './plugins.js';
import {promptCommand} from './prompts.js';
import {backupWorkspace,restoreWorkspace,inspectWorkspace,cleanupWorkspace} from './maintenance.js';
import {withWorkspaceMutation} from './storage-lock.js';
import {copyNode} from './node-copy.js';
import { agentToolCallSchema,agentToolNameSchema } from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/plugin-tools.js';
import { toolNames,toolDescriptions } from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/schemas.js';
import {parseCommandInput,commandModes} from './command-input.js';
import {executeLiveService} from '../adapters/live-tasks.js';
import {liveProjectCommand} from '../adapters/live-projects.js';
function ids(value: unknown): string[] { return Array.isArray(value) ? value.map(String) : typeof value === 'string' ? value.split(',').filter(Boolean) : []; }
function text(value: unknown, fallback = ''): string { return value === undefined ? fallback : String(value); }
function number(value: unknown, fallback: number) { const n = value === undefined ? fallback : Number(value); invariant(Number.isFinite(n), 'INPUT_INVALID', '参数必须是有限数字'); return n; }
function object(value: unknown): JsonObject { invariant(value && typeof value === 'object' && !Array.isArray(value), 'INPUT_INVALID', '需要 JSON 对象'); return value as JsonObject; }
export async function operationInput(input: JsonObject): Promise<Operation[]> {
  const raw = input.operations ?? (input.input ? await readJson(String(input.input)) : []);
  const ops = Array.isArray(raw) ? raw : object(raw).ops;
  invariant(Array.isArray(ops), 'INPUT_INVALID', '操作文件必须包含数组或 {ops:[]}'); return ops as Operation[];
}
export function layoutOperations(state: CanvasState, input: JsonObject): Operation[] {
  const requested = ids(input.ids); const nodes = state.document.nodes.filter(n => requested.includes(n.id));
  invariant(nodes.length === requested.length && nodes.length > 0, 'NODE_NOT_FOUND', '需要存在的节点 ID');
  const operation = text(input.operation); const axis = text(input.axis, 'horizontal');
  const minX = Math.min(...nodes.map(n => n.position.x)); const minY = Math.min(...nodes.map(n => n.position.y));
  const maxX = Math.max(...nodes.map(n => n.position.x + n.width)); const maxY = Math.max(...nodes.map(n => n.position.y + n.height));
  if (operation === 'align') {
    const mode = text(input.align, 'left'); invariant(['left','center','right','top','middle','bottom'].includes(mode), 'INPUT_INVALID', '未知对齐方式');
    return [{ type: 'move_nodes', items: nodes.map(n => ({ id: n.id, x: mode === 'left' ? minX : mode === 'center' ? (minX + maxX - n.width) / 2 : mode === 'right' ? maxX - n.width : n.position.x, y: mode === 'top' ? minY : mode === 'middle' ? (minY + maxY - n.height) / 2 : mode === 'bottom' ? maxY - n.height : n.position.y })) }];
  }
  if (operation === 'distribute') {
    invariant(nodes.length >= 3 && ['horizontal','vertical'].includes(axis), 'INPUT_INVALID', '分布需要至少三个节点和有效轴');
    const ordered = [...nodes].sort((a,b) => axis === 'horizontal' ? a.position.x-b.position.x : a.position.y-b.position.y);
    const coordinate = (n: typeof nodes[number]) => axis === 'horizontal' ? n.position.x : n.position.y;
    const start = coordinate(ordered[0]); const step = (coordinate(ordered.at(-1)!) - start) / (ordered.length - 1);
    return [{ type: 'move_nodes', items: ordered.map((n,i) => ({ id:n.id, ...(axis === 'horizontal' ? {x:start+i*step} : {y:start+i*step}) })) }];
  }
  invariant(operation === 'grid', 'INPUT_INVALID', '未知布局操作');
  const columns = number(input.columns, 3); invariant(Number.isInteger(columns) && columns > 0, 'INPUT_INVALID', '列数必须为正整数');
  const gap = number(input.gap, 40); const width = Math.max(...nodes.map(n=>n.width)); const height = Math.max(...nodes.map(n=>n.height));
  return [{ type:'move_nodes', items:nodes.map((n,i)=>({id:n.id,x:minX+(i%columns)*(width+gap),y:minY+Math.floor(i/columns)*(height+gap)})) }];
}
export async function commandOperations(command: string, input: JsonObject, state: CanvasState,requestId?:string): Promise<Operation[]> {
  switch (command) {
    case 'apply': return operationInput(input);
    case 'project.rename': return [{ type:'rename_project', title: input.title }];
    case 'node.add': {
      const metadata = { ...(input.metadata ? object(input.metadata) : {}), ...(input.text === undefined ? {} : { content: input.text }), ...(input.textFile ? {content:await readFile(text(input.textFile),'utf8')} : {}) };
      const xy = text(input.position, '0,0').split(',').map(Number); invariant(xy.length === 2 && xy.every(Number.isFinite), 'INPUT_INVALID', '位置格式为 x,y');
      return [{ type:'add_node', ...(input.id ? {id:input.id}:{}), nodeType:input.type??'text', title:input.title??'', position:{x:xy[0],y:xy[1]}, width:number(input.width,340), height:number(input.height,240), metadata }];
    }
    case 'node.update': {
      const patch = input.patch ? object(input.patch) : {};
      if (input.title !== undefined) patch.title = input.title;
      const metadata = { ...(input.metadata ? object(input.metadata) : {}), ...(input.text === undefined ? {} : {content:input.text}), ...(input.textFile ? {content:await readFile(text(input.textFile),'utf8')}:{}) };
      return [{type:'update_node',id:input.id,patch,...(Object.keys(metadata).length?{metadata}:{})}];
    }
    case 'node.move': return [{type:'move_nodes',items:ids(input.ids??input.id).map(id=>({id,...Object.fromEntries(['x','y','dx','dy'].filter(k=>input[k]!==undefined).map(k=>[k,number(input[k],0)]))}))}];
    case 'node.resize': {
      const n=state.document.nodes.find(n=>n.id===input.id); invariant(n,'NODE_NOT_FOUND','节点不存在');
      const ratio=Number(n.metadata?.naturalWidth)>0&&Number(n.metadata?.naturalHeight)>0?Number(n.metadata!.naturalWidth)/Number(n.metadata!.naturalHeight):n.width/n.height;
      const width=number(input.width,input.height!==undefined&&!input.free?number(input.height,n.height)*ratio:n.width); const height=number(input.height,input.width!==undefined&&!input.free?width/ratio:n.height);
      invariant(input.free||Math.abs(width/height-ratio)<0.0001,'INPUT_INVALID','尺寸不符合原始比例；自由缩放使用 --free');
      return [{type:'update_node',id:n.id,patch:{width,height},metadata:{freeResize:Boolean(input.free)}}];
    }
    case 'node.delete': return [{type:'delete_node',ids:ids(input.ids??input.id)}];
    case 'node.duplicate': {
      const selected=new Set(ids(input.ids??input.id));invariant(selected.size>0&&[...selected].every(id=>state.document.nodes.some(n=>n.id===id)),'NODE_NOT_FOUND','节点不存在');
      for(const n of state.document.nodes)if(n.metadata?.groupId&&selected.has(n.metadata.groupId))selected.add(n.id);
      const generated=(kind:string,id:string)=>kind+'_'+(requestId?digest([requestId,id]).slice(0,32):randomUUID().replaceAll('-',''));
      const originals=state.document.nodes.filter(n=>selected.has(n.id)).sort((a,b)=>Number(b.type==='group')-Number(a.type==='group'));const mapping=new Map(originals.map(n=>[n.id,generated('node',n.id)]));
      const result:Operation[]=originals.map(source=>{const n=copyNode(source);return {type:'add_node',node:{...n,id:mapping.get(n.id),position:{x:n.position.x+number(input.dx,80),y:n.position.y+number(input.dy,80)},metadata:{...n.metadata,groupId:n.metadata?.groupId?mapping.get(n.metadata.groupId):undefined}}};});
      for(const e of state.document.connections)if(mapping.has(e.fromNodeId)&&mapping.has(e.toNodeId))result.push({type:'connect_nodes',connection:{...e,id:generated('edge',e.id),fromNodeId:mapping.get(e.fromNodeId),toNodeId:mapping.get(e.toNodeId)}}); return result;
    }
    case 'edge.add': return [{type:'connect_nodes',fromNodeId:input.from,toNodeId:input.to,...(input.id?{id:input.id}:{})}];
    case 'edge.delete': return [{type:'delete_connections',ids:ids(input.ids??input.id),...(input.all?{all:true}:{})}];
    case 'group.create': return [{type:'group_nodes',ids:ids(input.ids),title:input.title??'分组',...(input.id?{id:input.id}:{})}];
    case 'group.ungroup': return [{type:'ungroup_nodes',ids:ids(input.ids??input.id)}];
    case 'group.members': return [{type:'set_group_members',groupId:input.id,nodeIds:ids(input.ids)}];
    case 'selection.set': return [{type:'select_nodes',ids:ids(input.ids)}];
    case 'selection.clear': return [{type:'select_nodes',ids:[]}];
    case 'viewport.set': return [{type:'set_viewport',viewport:{x:number(input.x,0),y:number(input.y,0),k:number(input.zoom,1)}}];
    case 'layout.align': return layoutOperations(state,{...input,operation:'align'});
    case 'layout.distribute': return layoutOperations(state,{...input,operation:'distribute'});
    case 'layout.grid': return layoutOperations(state,{...input,operation:'grid'});
    case 'flow.create': return flowOperations(state,{...input,prompt:input.promptFile?await readFile(text(input.promptFile),'utf8'):input.prompt??'',referenceNodeIds:ids(input.reference)},requestId);
    default: invariant(false,'UNKNOWN_COMMAND','未知命令：'+command);
  }
}
export async function executeOnHost(host: CanvasHost, request: CommandRequest): Promise<unknown> {
  const input=parseCommandInput(request.command,request.input??{});
  const files:Record<string,string>={};for(const field of ['textFile','promptFile',...(['apply','template.apply'].includes(request.command)?['input']:[])])if(input[field])files[field]=digest(await readFile(text(input[field])));
  request={...request,options:{...request.options,requestFingerprint:digest([request.command,input,files])}};
  const state=await host.read(request.options?.signal);
  switch(request.command){
    case 'inspect': return inspectState(state,{...input,...(input.offset===undefined?{}:{offset:Number(input.offset)})});
    case 'project.get': return {document:state.document,revision:state.revision};
    case 'project.open':case 'project.select':case 'project.close': {
      invariant(!request.options?.dryRun,'DRY_RUN_UNSUPPORTED','项目生命周期不支持 dry-run');
      invariant(request.command==='project.close'||state.document.id===input.id,'TARGET_MISMATCH','项目 ID 与选定文档不符');
      invariant(host.flush,'HOST_CAPABILITY_UNAVAILABLE','宿主未提供保存接口');const saved=await host.flush(request.options);
      return {...saved,projectId:state.document.id,opened:request.command!=='project.close',closed:request.command==='project.close'};
    }
    case 'project.save':case 'project.flush': invariant(host.flush,'HOST_CAPABILITY_UNAVAILABLE','此宿主没有显式保存接口');return host.flush(request.options);
    case 'node.list': return inspectState(state,{...input,...(input.offset===undefined?{}:{offset:Number(input.offset)})});
    case 'node.get': return nodeDetails(state,ids(input.ids??input.id));
    case 'edge.list': {const offset=number(input.offset,0),limit=number(input.limit,200);invariant(Number.isInteger(offset)&&offset>=0&&Number.isInteger(limit)&&limit>=1&&limit<=500,'INPUT_INVALID','offset 为非负整数，limit 为 1 到 500');return {revision:state.revision,total:state.document.connections.length,connections:state.document.connections.slice(offset,offset+limit),nextOffset:offset+limit<state.document.connections.length?offset+limit:null};}
    case 'selection.get': return {ids:state.selectedNodeIds,revision:state.revision};
    case 'viewport.get': return {viewport:state.viewport,revision:state.revision};
    case 'history.list': return host.history('list');
    case 'history.undo': return host.history('undo',request.options);
    case 'history.redo': return host.history('redo',request.options);
    case 'project.validate': return {valid:!!validateDocument(state.document),revision:state.revision};
    case 'project.diff': {invariant(input.input,'INPUT_INVALID','需要 --input 待比较 JSON 文档');const raw=await readJson<JsonObject>(text(input.input));const other=validateDocument(raw.schemaVersion===1?raw:raw.value);return {previousRevision:state.revision,revision:digest(other),changes:changes(state.document,other)};}
    case 'render': return render(state,input,host.readResource?.bind(host));
    case 'template.capture': return captureTemplate(state,input);
    case 'template.apply': return host.apply(await instantiateTemplate(input,request.options?.requestId),{...request.options,expectedRevision:request.options?.expectedRevision??state.revision});
case 'project.export': { invariant(input.output,'INPUT_INVALID','需要 --output');const output=path.resolve(text(input.output));invariant(path.extname(output).toLowerCase()==='.json',"FORMAT_UNSUPPORTED","当前模式导出结构 JSON，请使用 .json；包含资源的 ZIP 使用 workspace 模式");invariant(!host.target.file||path.resolve(host.target.file)!==output,'OUTPUT_CONFLICT','导出不能覆盖当前编辑的输入文件');const document=input.ids?selectDocument(state.document,ids(input.ids)):state.document;await writeOutputs([{path:output,bytes:Buffer.from(JSON.stringify(document,null,2)+'\n')}],Boolean(input.overwrite));return {output,format:'infinite-canvas-document/1',mediaIncluded:false,revision:state.revision}; }
  }
  return host.apply(await commandOperations(request.command,input,state,request.options?.requestId),{...request.options,expectedRevision:request.options?.expectedRevision??state.revision});
}
export async function executeCommand(request: CommandRequest, injectedHost?: CanvasHost, injectedStorage?:FsStorage): Promise<CommandResult> {
  const requestId=request.options?.requestId??randomUUID(); const result:CommandResult={schemaVersion:'ic-canvas/1',ok:true,command:request.command,mode:request.target.mode,target:request.target,requestId,warnings:[]};
  let host=injectedHost; let cleanup:(()=>Promise<void>)|undefined;
  try{
    const input=parseCommandInput(request.command,request.input??{}); request={...request,input,options:{...request.options,requestId}};
    if(['project.open','project.select'].includes(request.command)&&request.target.mode!=='live'){request.target={...request.target,projectId:String(input.id)};result.target=request.target;}
    invariant(typeof request.command==='string'&&request.target&&['document','workspace','live'].includes(request.target.mode)&&input&&typeof input==='object'&&!Array.isArray(input),'INPUT_INVALID','请求必须指定有效的 command、target 和对象 input');
    invariant(commandModes(request.command).includes(request.target.mode),'MODE_UNSUPPORTED','此命令不支持当前模式',{command:request.command,mode:request.target.mode,supportedModes:commandModes(request.command)});
    if(injectedHost){invariant(request.target.mode===injectedHost.target.mode,'TARGET_MISMATCH','宿主模式与请求不匹配');for(const key of ['projectId','clientId','file','workspace','url'] as const)if(request.target[key]!==undefined)invariant(request.target[key]===injectedHost.target[key],'TARGET_MISMATCH','宿主目标与请求不匹配：'+key);}
    if(request.options?.dryRun){const allowed=/^(node\.(add|update|move|resize|delete|duplicate)|edge\.(add|delete)|group\.|layout\.|selection\.(set|clear)|viewport\.set|project\.(rename|duplicate|delete)|history\.(undo|redo)|apply$|template\.apply|flow\.create|asset\.insert|generate\.run)/.test(request.command);invariant(allowed,'DRY_RUN_UNSUPPORTED','此命令尚不支持 dry-run；未执行任何写入');}
    if(request.command==='workspace.restore'){result.data=await restoreWorkspace(input);return result;}
    if(injectedHost)result.data=await executeOnHost(injectedHost,request);
    else if(request.target.mode==='document'){
      invariant(request.target.file,'TARGET_REQUIRED','需要 --document');
      if(request.command==='project.create')result.data=await createDocumentFile(request.target.file,text(input.title,'未命名画布'),input.id?text(input.id):undefined);
      else {host=documentHost(request.target.file);cleanup=()=>host!.close();result.data=await executeOnHost(host,request);}
    }else if(request.target.mode==='workspace'){
      invariant(request.target.workspace,'TARGET_REQUIRED','需要 --workspace');
      if(!injectedStorage){
        const worker=await findWorker(request.target.workspace);
        if(request.command==='worker.start'){const info=await startWorker(request.target.workspace);result.data={pid:info.pid,workspace:info.workspace,running:true};return result;}
        if(worker)return await sendToWorker(worker,request);
        if(request.command==='generate.run'||request.command.startsWith('task.'))return await sendToWorker(await startWorker(request.target.workspace),request);
        if(request.command==='worker.stop'){result.data={running:false};return result;}
      }
      const storage=injectedStorage??await openWorkspace(request.target.workspace,request.command==='project.create');if(!injectedStorage)cleanup=()=>storage.close();
      if(request.command==='bridge.install'){const file=fileURLToPath(import.meta.resolve('@local/infinite-canvas-cli/bridge-package'));result.data=await withWorkspaceMutation(storage,()=>pluginCommand(storage,'plugin.install',{file},request.options?.signal));return result;}
      invariant(!['plugin.tools','plugin.call'].includes(request.command),'PLUGIN_UI_REQUIRED','原生插件工具由网页会话注册；使用 live 模式并指定 client/project');
      if(request.command==='project.list')result.data=await listProjects(storage);
      else if(request.command==='project.create')result.data=await createProject(storage,text(input.title,'未命名画布'),input.id?text(input.id):undefined);
      else if(request.command==='project.import'){invariant(input.input,'INPUT_INVALID','需要 --input');result.data=await importProject(storage,text(input.input),input.id?text(input.id):undefined);}
      else if(request.command==='project.export'&&text(input.output).toLowerCase().endsWith('.zip')){invariant(request.target.projectId,'TARGET_REQUIRED','需要 --project');result.data=await withWorkspaceMutation(storage,()=>exportProject(storage,request.target.projectId!,text(input.output),Boolean(input.overwrite),input.ids?ids(input.ids):undefined));}
      else if(request.command==='node.export'){invariant(request.target.projectId&&input.output,'TARGET_REQUIRED','需要 --project 和 --output');result.data=await withWorkspaceMutation(storage,()=>exportNodeResources(storage,request.target.projectId!,ids(input.ids),text(input.output),Boolean(input.overwrite)));}
      else if(['project.duplicate','project.delete'].includes(request.command)){invariant(request.target.projectId,'TARGET_REQUIRED','需要 --project');result.data=await projectLifecycle(storage,request.command,input,request.target.projectId,request.options);}
      else if(request.command.startsWith('trash.'))result.data=await trashCommand(storage,request.command,input);
      else if(request.command.startsWith('asset.')&&request.command!=='asset.insert')result.data=await withWorkspaceMutation(storage,()=>assetCommand(storage,request.command,input,request.options?.signal));
      else if(request.command.startsWith('model.')||request.command.startsWith('channel.'))result.data=['channel.add','channel.update','channel.import','channel.delete','channel.key'].includes(request.command)?await withWorkspaceMutation(storage,()=>modelCommand(storage,request.command,input,request.options)):await modelCommand(storage,request.command,input,request.options);
      else if(request.command.startsWith('plugin.'))result.data=await withWorkspaceMutation(storage,()=>pluginCommand(storage,request.command,input,request.options?.signal));
      else if(request.command.startsWith('prompt.'))result.data=['prompt.add','prompt.update','prompt.import'].includes(request.command)?await withWorkspaceMutation(storage,()=>promptCommand(storage,request.command,input)):await promptCommand(storage,request.command,input);
      else if(request.command==='workspace.stats')result.data=await storage.inspectUsage();
      else if(request.command==='workspace.check')result.data=await inspectWorkspace(storage);
      else if(request.command==='workspace.cleanup')result.data=await withWorkspaceMutation(storage,()=>cleanupWorkspace(storage,input));
      else if(request.command==='workspace.backup')result.data=await withWorkspaceMutation(storage,()=>backupWorkspace(storage,input));
      else if(request.command==='asset.insert'){
        invariant(request.target.projectId,'TARGET_REQUIRED','需要 --project');const asset=(await library(storage)).find(a=>a.id===input.id);invariant(asset,'ASSET_NOT_FOUND','素材不存在');const metadata=asset.kind==='text'?{content:asset.data.content}:{storageKey:asset.data.storageKey,mimeType:asset.data.mimeType,naturalWidth:asset.data.width,naturalHeight:asset.data.height,status:'success'};
        host=workspaceHost(storage,request.target.projectId);const state=await host.read();result.data=await host.apply([{type:'add_node',nodeType:asset.kind,title:asset.title,metadata,position:{x:number(input.x,0),y:number(input.y,0)},width:340,height:asset.kind==='text'?240:asset.data.width>0?340*asset.data.height/asset.data.width:240}],{...request.options,expectedRevision:request.options?.expectedRevision??state.revision});
      }
      else {invariant(request.target.projectId,'TARGET_REQUIRED','需要 --project');host=workspaceHost(storage,request.target.projectId);result.data=await executeOnHost(host,request);}
    }else {
      const connection=new LiveConnection(request.target);
      if(['project.list','project.create','project.open','project.select','project.close'].includes(request.command)){const managed=await liveProjectCommand(request);result.data=managed.data;result.target=managed.target;return result;}
      if(request.command==='generate.run'||request.command.startsWith('task.')||['model.list','model.protocols'].includes(request.command))return await executeLiveService(request);
      if(request.command==='bridge.install'){
        const bytes=await readFile(fileURLToPath(import.meta.resolve('@local/infinite-canvas-cli/bridge-package')));
        const plugin=await fetchJson(connection.url+'/api/plugins/package',{method:'POST',headers:{'content-type':'application/gzip'},body:bytes,signal:request.options?.signal});
        result.data={plugin,sha256:createHash('sha256').update(bytes).digest('hex'),transport:'native-plugin-installer'};
      }
      else if(request.command==='connection.check')result.data={health:await connection.request('/health'),capabilities:await connection.capabilities()};
      else if(request.command==='client.list')result.data=await connection.request('/ic-canvas/v1/clients');
      else if(request.command==='tool.list')result.data={builtin:toolNames.map(name=>({name,description:toolDescriptions[name]})),plugins:await connection.pluginTools(request.options?.signal)};
      else if(request.command==='plugin.tools'){const tools=await connection.pluginTools(request.options?.signal);result.data=tools.filter(tool=>!input.id||tool.name.startsWith('plugin_read_'+input.id+'_')||tool.name.startsWith('plugin_call_'+input.id+'_'));}
      else if(request.command==='plugin.call'){const name=agentToolNameSchema.parse(input.name);const args=agentToolCallSchema.parse({binding:input.binding,input:input.args??{}});result.data=await connection.tool(name,args,request.options?.signal);}
      else if(request.command==='tool.call'){invariant(input.name,'INPUT_INVALID','需要工具名称');result.data=await connection.tool(text(input.name),input.args??{},request.options?.signal);}
      else {host=new LiveHost(request.target);result.data=await executeOnHost(host,request);}
    }
  }catch(error){result.ok=false;result.error=errorInfo(error);}
  finally{try{await cleanup?.();}catch(error){result.ok=false;result.error=errorInfo(error);}}
  if(result.ok&&request.command==='project.close')result.target={...result.target,projectId:undefined};
  return result;
}
