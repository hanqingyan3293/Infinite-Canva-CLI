import {definePlugin,defineCommand,contribute} from '../../vendor/infinite-canvas/packages/plugin-sdk/src/index.js';
import {agentTools,commands} from '../../vendor/infinite-canvas/packages/plugin-sdk/src/builtin.js';
import type {PluginCanvas,PluginCommand} from '../../vendor/infinite-canvas/packages/plugin-sdk/src/index.js';
import {z} from 'zod';
import {NativeSessionHost,type NativeSession} from '../adapters/native-session.js';
import {errorInfo,invariant} from '../core/errors.js';
import type {CanvasDocument,Operation,MutationOptions} from '../contracts.js';
import {nativeProjectAccess} from './host-access.js';

const cache=new Map<string,{host:NativeSessionHost;document:CanvasDocument;canvas:PluginCanvas}>();
async function hostFor(canvas:PluginCanvas){
  for(const [id,entry]of cache)if(entry.canvas.signal.aborted)cache.delete(id);
  const access=nativeProjectAccess();let document=access?.read(canvas.projectId);
  if(!access){const response=await fetch('/api/storage/projects/'+encodeURIComponent(canvas.projectId),{signal:canvas.signal});invariant(response.ok,'CONNECTION_FAILED','读取原生项目失败');const row=await response.json();document=row?.value;}
  invariant(document?.id===canvas.projectId,'TARGET_MISMATCH','原生项目已关闭');const row={value:document};
  let current=cache.get(canvas.projectId);if(current&&!current.canvas.signal.aborted){current.document=row.value;current.canvas=canvas;return current.host;}
  const holder={document:row.value as CanvasDocument,canvas,host:undefined as unknown as NativeSessionHost};
  const session={projectId:canvas.projectId,getSnapshot:()=>structuredClone(holder.canvas.getSnapshot()) as unknown as ReturnType<NativeSession['getSnapshot']>,transact:(ops:any,options:any)=>holder.canvas.transact(ops,{selection:options.selection,viewport:options.viewport}),undo:()=>holder.canvas.undo(),redo:()=>holder.canvas.redo(),flush:()=>holder.canvas.flush()};
  holder.host=new NativeSessionHost({mode:'live',url:location.origin,projectId:canvas.projectId},session,()=>{const current=nativeProjectAccess();if(!current)return holder.document;const value=current.read(canvas.projectId);invariant(value,'TARGET_MISMATCH','原生项目已关闭');return value;},access?async title=>{canvas.signal.throwIfAborted();await access.rename(canvas.projectId,title);canvas.signal.throwIfAborted();}:undefined);cache.set(canvas.projectId,holder);return holder.host;
}
const output=z.object({ok:z.boolean(),data:z.unknown().optional(),error:z.object({code:z.string(),message:z.string(),details:z.unknown().optional()}).optional()});
const definitions=[
  defineCommand({id:'ic-cli-bridge:read',scope:'project',input:z.object({}),output}),
  defineCommand({id:'ic-cli-bridge:apply',scope:'project',input:z.object({operations:z.array(z.object({type:z.string()}).passthrough()).max(200),options:z.record(z.unknown()).optional()}),output}),
  defineCommand({id:'ic-cli-bridge:history',scope:'project',input:z.object({action:z.enum(['list','undo','redo']),options:z.record(z.unknown()).optional()}),output}),
  defineCommand({id:'ic-cli-bridge:flush',scope:'project',input:z.object({options:z.record(z.unknown()).optional()}),output}),
];
const contributions=definitions.flatMap((command,index)=>{
  const implementation:PluginCommand<any,any>={command,title:'Infinite Canvas CLI '+command.id,run:async(input,context)=>{
    try{invariant(context.canvas,'TARGET_REQUIRED','需要打开明确的画布项目');const host=await hostFor(context.canvas);const options={...input.options,signal:context.signal} as MutationOptions;
      const data=index===0?await host.read(context.signal):index===1?await host.apply(input.operations as Operation[],options):index===2?await host.history(input.action,options):await host.flush(options);return {ok:true,data};
    }catch(error){return {ok:false,error:errorInfo(error)};}
  }};
  return [contribute(commands,{id:command.id,value:implementation}),contribute(agentTools,{id:command.id,value:{description:'CLI native-session bridge '+command.id,command,readOnly:index===0}})];
});
const projects=defineCommand({id:'ic-cli-bridge:projects',scope:'workspace',input:z.object({action:z.enum(['list','create','open','close']),id:z.string().optional(),title:z.string().optional(),requestId:z.string(),expectedProjectId:z.string().nullable().optional()}).strict(),output});
const projectImplementation:PluginCommand<any,any>={command:projects,title:'CLI 项目管理',run:async(input,context)=>{
  try{const access=nativeProjectAccess();invariant(access?.projects,'HOST_CAPABILITY_UNAVAILABLE','需要注册宿主项目生命周期接口');return {ok:true,data:await access.projects(input,context.signal)};}
  catch(error){return {ok:false,error:errorInfo(error)};}
}};
contributions.push(contribute(commands,{id:projects.id,value:projectImplementation}),contribute(agentTools,{id:projects.id,value:{description:'CLI 原生项目列表、创建、打开与关闭',command:projects,readOnly:false}}));
export default definePlugin({contributions,setup:()=>()=>cache.clear()});
