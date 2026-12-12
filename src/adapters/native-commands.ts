import {randomUUID} from 'node:crypto';
import type {CanvasHost,CommandRequest,CommandResult,Target} from '../contracts.js';
import type {FsStorage} from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import {TaskService,type NativeTaskEngine} from '../core/tasks.js';
import {parseCommandInput} from '../core/command-input.js';
import {modelCommand} from '../core/models.js';
import {errorInfo,invariant} from '../core/errors.js';

export type NativeCommandServices={storage:Pick<FsStorage,keyof FsStorage>;engine:NativeTaskEngine;hostFor:(target:Target)=>CanvasHost};
export const nativeServiceCommands=['generate.run','task.list','task.get','task.results','task.wait','task.cancel','task.resume','task.apply','model.list','model.protocols'] as const;
export class NativeCommandService{
  private tasks:TaskService;private ready:Promise<void>|undefined;private closing=false;private inFlight=new Set<{controller:AbortController;done:Promise<unknown>}>();
  constructor(private services:NativeCommandServices){this.tasks=new TaskService(services.storage as FsStorage,{engine:services.engine,hostFor:services.hostFor});}
  async execute(request:CommandRequest):Promise<CommandResult>{
    const requestId=request.options?.requestId??randomUUID(),target=request.target;
    const result:CommandResult={schemaVersion:'ic-canvas/1',ok:true,command:request.command,mode:'live',target,requestId,warnings:[]};
    const controller=new AbortController();const signal=AbortSignal.any([controller.signal,...(request.options?.signal?[request.options.signal]:[])]);
    const action=async()=>{try{
      invariant(!this.closing,'WORKER_CLOSING','原生任务桥接正在关闭');
      invariant(target?.mode==='live'&&target.projectId&&target.clientId,'TARGET_REQUIRED','在线任务需明确 clientId 与 projectId');
      invariant((nativeServiceCommands as readonly string[]).includes(request.command),'MODE_UNSUPPORTED','此原生服务命令尚未开放');
      const input=parseCommandInput(request.command,request.input??{}),options={...request.options,requestId,signal};
      invariant(!options.dryRun||request.command==='generate.run','DRY_RUN_UNSUPPORTED','此命令不支持 dry-run');
      await (this.ready??=this.tasks.restore());signal.throwIfAborted();
      if(request.command==='generate.run')result.data=await this.tasks.submit(target.projectId,String(input.id),input,options,target);
      else if(request.command.startsWith('task.'))result.data=await this.tasks.command(request.command,input,signal,target);
      else result.data=await modelCommand(this.services.storage as FsStorage,request.command,input,options);
    }catch(error){result.ok=false;result.error=errorInfo(error);}return result;};
    const work={controller,done:action()};this.inFlight.add(work);try{return await work.done;}finally{this.inFlight.delete(work);}
  }
  async close(){this.closing=true;for(const work of this.inFlight)work.controller.abort();await Promise.allSettled([...this.inFlight].map(work=>work.done));await this.ready?.catch(()=>{});await this.tasks.close();}
}
