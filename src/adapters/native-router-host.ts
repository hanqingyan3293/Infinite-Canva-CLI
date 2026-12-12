import type {CanvasHost,CanvasState,ChangeReceipt,MutationOptions,Operation,Target} from '../contracts.js';
import {CanvasError,invariant} from '../core/errors.js';
import type {NativeClient} from './native-server.js';
export interface NativeToolRouter{
  listTargets():NativeClient[];
  listPluginTools(clientId:string,projectId:string,signal?:AbortSignal):Promise<unknown>;
  callTool(name:string,input:unknown,clientId:string,projectId:string,signal?:AbortSignal):Promise<unknown>;
}
/** Use the existing native tool router without another HTTP hop or model worker. */
export class NativeRouterHost implements CanvasHost{
  constructor(readonly target:Target,private router:NativeToolRouter){}
  private async call(action:string,input:unknown,signal?:AbortSignal){
    const {clientId,projectId}=this.target;invariant(clientId&&projectId,'TARGET_REQUIRED','需要明确的原生项目与客户端');
    const client=this.router.listTargets().find(client=>client.clientId===clientId);invariant(client,'CANVAS_DISCONNECTED','原目标页面已关闭；结果保留，可明确选择同项目客户端后 task apply');invariant(client.projectId===projectId,'CANVAS_CHANGED','原目标页面已切换项目，未写入其他画布');
    const name='plugin_'+(action==='read'?'read':'call')+'_ic-cli-bridge_'+action;
    const tools=await this.router.listPluginTools(clientId,projectId,signal) as Array<{name:string;binding:string}>;const tool=tools.find(tool=>tool.name===name);invariant(tool,'LIVE_BRIDGE_REQUIRED','原生目标需要启用桥接插件');
    const result=await this.router.callTool(name,{binding:tool.binding,input},clientId,projectId,signal) as {ok:boolean;data?:unknown;error?:{code:string;message:string;details?:unknown}};
    if(!result.ok)throw new CanvasError(result.error?.code??'OPERATION_FAILED',result.error?.message??'原生会话操作失败',result.error?.details);return result.data;
  }
  async read(signal?:AbortSignal){return await this.call('read',{},signal) as CanvasState;}
  async apply(operations:Operation[],options:MutationOptions={}){const {signal,...plain}=options;return await this.call('apply',{operations,options:plain},signal) as ChangeReceipt;}
  async history(action:'list'|'undo'|'redo',options:MutationOptions={}){const {signal,...plain}=options;return this.call('history',{action,options:plain},signal);}
  async flush(options:MutationOptions={}){const {signal,...plain}=options;return await this.call('flush',{options:plain},signal) as {revision:string;saved:boolean};}
  async close(){}
}
