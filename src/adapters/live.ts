import { randomUUID } from 'node:crypto';
import { CanvasError, invariant } from '../core/errors.js';
import type { CanvasHost, CanvasState, ChangeReceipt, MutationOptions, Operation, Target, JsonObject } from '../contracts.js';
import {agentToolDescriptorSchema} from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/plugin-tools.js';
export async function fetchJson(url:string,init:RequestInit={},limit=30*1024*1024,timeoutMs=35000):Promise<unknown>{
  const response=await fetch(url,{...init,redirect:'error',signal:AbortSignal.any([...(init.signal?[init.signal]:[]),AbortSignal.timeout(timeoutMs)])});
  const reader=response.body?.getReader();invariant(reader,'CONNECTION_FAILED','服务没有响应体');const chunks:Uint8Array[]=[];let count=0;
  for(;;){const {done,value}=await reader.read();if(done)break;count+=value.length;if(count>limit){await reader.cancel();throw new CanvasError('RESPONSE_TOO_LARGE','服务响应过大');}chunks.push(value);}
  let body:unknown;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new CanvasError('RESPONSE_INVALID','服务没有返回有效 JSON',{status:response.status});}
  const error=(body as {error?:{code?:string;message?:string}})?.error;invariant(response.ok,error?.code??'CONNECTION_FAILED',error?.message??'服务请求失败',{status:response.status});return body;
}
export class LiveConnection{
  readonly url:string;
  constructor(readonly target:Target){
    invariant(target.url,'TARGET_REQUIRED','需要服务地址');const u=new URL(target.url);
    invariant(['127.0.0.1','localhost','[::1]'].includes(u.hostname)&&['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash,'CONNECTION_INVALID','只连接明确的本机服务');this.url=u.origin;
  }
  async request(route:string,body?:unknown,signal?:AbortSignal){return fetchJson(this.url+route,{...(body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),signal});}
  async tool(name:string,input:unknown,signal?:AbortSignal){
    invariant(this.target.clientId&&this.target.projectId,'TARGET_REQUIRED','在线操作需要 --client 和 --project，避免选错网页');
    const response=await this.request('/api/tools',{name,input,clientId:this.target.clientId,projectId:this.target.projectId},signal) as {result:unknown;ok:boolean};return response.result;
  }
  async capabilities(){
    try{return await this.request('/ic-canvas/v1/capabilities');}catch(error){const details=(error as CanvasError).details as {status?:number}|undefined;if(details?.status===404)return {bridge:false,stockTools:true};throw error;}
  }
  async assertTarget(signal?:AbortSignal){
    invariant(this.target.clientId&&this.target.projectId,'TARGET_REQUIRED','在线操作需要明确 clientId 和 projectId');signal?.throwIfAborted();
    const capabilities=await this.capabilities() as {bridge?:boolean;transport?:string;clients?:Array<{clientId:string;projectId:string|null}>};
    if(capabilities.clients){const client=capabilities.clients.find(c=>c.clientId===this.target.clientId);invariant(client,'CANVAS_DISCONNECTED','指定网页客户端已断开；请重新运行 client list');invariant(client.projectId===this.target.projectId,'CANVAS_CHANGED','指定网页已切换项目；请重新选择目标');}
    return capabilities;
  }
  async pluginTools(signal?:AbortSignal){invariant(this.target.clientId&&this.target.projectId,'TARGET_REQUIRED','插件工具目录需要明确 --client 和 --project');const response=await this.request('/api/tools/list',{clientId:this.target.clientId,projectId:this.target.projectId},signal) as {result?:unknown};return agentToolDescriptorSchema.array().parse(response.result);}
  async asset(collection:'images'|'media',key:string,signal?:AbortSignal){
    invariant(['images','media'].includes(collection)&&typeof key==='string'&&key.length>0,'RESOURCE_INVALID','媒体引用无效');
    const response=await fetch(this.url+'/api/assets/'+collection+'/'+encodeURIComponent(key),{redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(35000),...(signal?[signal]:[])])});
    if(response.status===404)return null;invariant(response.ok&&response.body,'RESOURCE_UNAVAILABLE','读取原生媒体失败',{status:response.status});
    const chunks:Uint8Array[]=[];let size=0;const limit=200*1024*1024,reader=response.body.getReader();
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;invariant(size<=limit,'RESOURCE_TOO_LARGE','媒体超过 200MiB 读取限制');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
    return {bytes:Buffer.concat(chunks),mimeType:response.headers.get('content-type')?.split(';')[0]??'application/octet-stream'};
  }
}
/** Full host protocol. Stock tools remain accessible separately, without inventing CAS/save guarantees. */
export class LiveHost implements CanvasHost{
  readonly target:Target;readonly connection:LiveConnection;
  constructor(target:Target){this.target=target;this.connection=new LiveConnection(target);}
  private async call(action:string,payload:unknown,signal?:AbortSignal){
    invariant(this.target.clientId&&this.target.projectId,'TARGET_REQUIRED','需要 clientId 和 projectId');let value:{data?:unknown;error?:{code:string;message:string;details?:unknown};ok?:boolean};
    const capabilities=await this.connection.assertTarget(signal);
    const tools=await this.connection.pluginTools(signal);const name=action==='read'?'plugin_read_ic-cli-bridge_read':'plugin_call_ic-cli-bridge_'+action;const bridge=tools.find(tool=>tool.name===name);
    if(bridge)value=await this.connection.tool(name,{binding:bridge.binding,input:payload},signal) as typeof value;
    else{invariant(capabilities.bridge&&capabilities.transport!=='native-plugin-tools','LIVE_BRIDGE_REQUIRED','此画布需要安装或更新 ic-cli-bridge 原生会话插件；可使用 tool call 访问原有工具');value=await this.connection.request('/ic-canvas/v1/'+action,{clientId:this.target.clientId,projectId:this.target.projectId,...payload as object},signal) as typeof value;}
    if(value.ok===false)throw new CanvasError(value.error?.code??'OPERATION_FAILED',value.error?.message??'宿主操作失败',value.error?.details);return value.data??value;
  }
  async read(signal?:AbortSignal){return await this.call('read',{},signal) as CanvasState;}
  async apply(operations:Operation[],options:MutationOptions={}){return await this.call('apply',{operations,options:{expectedRevision:options.expectedRevision,requestId:options.requestId??randomUUID(),requestFingerprint:options.requestFingerprint,dryRun:options.dryRun}},options.signal) as ChangeReceipt;}
  async history(action:'list'|'undo'|'redo',options:MutationOptions={}){return this.call('history',{action,options:{expectedRevision:options.expectedRevision,requestId:options.requestId,dryRun:options.dryRun}},options.signal);}
  async flush(options:MutationOptions={}){return await this.call('flush',{options:{expectedRevision:options.expectedRevision}},options.signal) as {revision:string;saved:boolean};}
  async readResource(collection:'images'|'media',key:string){
    await this.connection.assertTarget();
    return this.connection.asset(collection,key);
  }
  async close(){}
}
