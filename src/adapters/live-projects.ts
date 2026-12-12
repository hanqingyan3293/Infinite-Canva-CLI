import {setTimeout as delay} from 'node:timers/promises';
import type {CommandRequest,JsonObject,Target} from '../contracts.js';
import {LiveConnection} from './live.js';
import {CanvasError,invariant} from '../core/errors.js';
export async function liveProjectCommand(request:CommandRequest){
  const target=request.target,connection=new LiveConnection(target);
  invariant(target.clientId,'TARGET_REQUIRED','项目生命周期操作需要明确网页 clientId');
  const snapshot=await connection.request('/ic-canvas/v1/clients',undefined,request.options?.signal) as {clients:Array<{clientId:string;projectId:string|null}>};
  const client=snapshot.clients.find(c=>c.clientId===target.clientId);invariant(client,'CANVAS_DISCONNECTED','指定网页客户端已断开');
  invariant(!target.projectId||target.projectId===client.projectId,'CANVAS_CHANGED','指定网页已切换项目');
  const input=request.input??{},action=request.command.split('.')[1]==='select'?'open':request.command.split('.')[1];
  invariant(!request.options?.expectedRevision,'REVISION_UNSUPPORTED','项目生命周期使用明确项目归属；图形修改请使用 expected revision');
  invariant(!request.options?.dryRun,'DRY_RUN_UNSUPPORTED','项目生命周期不支持 dry-run');
  invariant(!(action==='create'&&input.id),'HOST_INPUT_UNSUPPORTED','原生工作台自动分配项目 ID；自定义 ID 使用 workspace 模式');
  const tools=await connection.request('/api/tools/list',{clientId:target.clientId,...(client.projectId?{projectId:client.projectId}:{})},request.options?.signal) as {result:Array<{name:string;binding:string}>};
  const tool=tools.result.find(t=>t.name==='plugin_call_ic-cli-bridge_projects');invariant(tool,'LIVE_BRIDGE_REQUIRED','需要更新原生桥接插件和项目生命周期注册');
  const response=await connection.request('/api/tools',{name:tool.name,clientId:target.clientId,...(client.projectId?{projectId:client.projectId}:{}),input:{binding:tool.binding,input:{action,requestId:request.options?.requestId,id:input.id??(action==='close'?client.projectId:undefined),title:input.title,expectedProjectId:client.projectId}}},request.options?.signal) as {result:{ok:boolean;data:JsonObject;error?:{code:string;message:string}}};
  const value=response.result;if(!value.ok)throw new CanvasError(value.error?.code??'OPERATION_FAILED',value.error?.message??'原生项目操作失败');
  if(action!=='open'&&action!=='close')return {data:value.data,target};
  const projectId=action==='open'?String(input.id):undefined;
  const deadline=Date.now()+10000;
  for(;;){
    const state=await connection.request('/ic-canvas/v1/clients',undefined,request.options?.signal) as typeof snapshot;const current=state.clients.find(c=>c.clientId===target.clientId);
    invariant(current,'CANVAS_DISCONNECTED','项目切换期间网页断开；请重新查询 client list');
    if((current.projectId??undefined)===projectId)return {data:{...value.data,opened:action==='open',closed:action==='close'},target:{...target,projectId} satisfies Target};
    invariant(Date.now()<deadline,'PROJECT_NAVIGATION_TIMEOUT','原生导航已请求，尚未确认；请查询 client list');
    await delay(100,undefined,{signal:request.options?.signal});
  }
}
