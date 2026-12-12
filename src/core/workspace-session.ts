import { randomUUID } from 'node:crypto';
import { openWorkspace } from '../adapters/workspace.js';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import type { CommandRequest,CommandResult } from '../contracts.js';
import { executeCommand } from './commands.js';
import { TaskService } from './tasks.js';
import { errorInfo,invariant } from './errors.js';
import {parseCommandInput} from './command-input.js';

export class WorkspaceSession{
  private tasks:TaskService;
  private closed=false;
  constructor(private storage:FsStorage){this.tasks=new TaskService(storage);}
  async ready(){await this.tasks.restore();return this;}
  async execute(request:Omit<CommandRequest,'target'>&{projectId?:string}):Promise<CommandResult>{
    const options={...request.options,requestId:request.options?.requestId??randomUUID()};const target={mode:'workspace' as const,workspace:this.storage.directory,projectId:request.projectId};
    const result:CommandResult={schemaVersion:'ic-canvas/1',ok:true,command:request.command,mode:'workspace',target,requestId:options.requestId,warnings:[]};
    try{
      invariant(!this.closed,'WORKSPACE_CLOSED','工作区会话已关闭');
      request={...request,input:parseCommandInput(request.command,request.input??{})};
      if(request.command==='generate.run'){invariant(request.projectId,'TARGET_REQUIRED','生成需要 projectId');result.data=await this.tasks.submit(request.projectId,String(request.input?.id??''),request.input??{},options);}
      else if(request.command.startsWith('task.')){invariant(!options.dryRun,'DRY_RUN_UNSUPPORTED','任务生命周期命令不支持 dry-run');result.data=await this.tasks.command(request.command,request.input??{},options.signal);}
      else return await executeCommand({...request,target,options},undefined,this.storage);
    }catch(error){result.ok=false;result.error=errorInfo(error);}
    return result;
  }
  async close(){if(this.closed)return;this.closed=true;await this.tasks.close();await this.storage.close();}
}
export async function openWorkspaceSession(directory:string,create=false){const storage=await openWorkspace(directory,create);try{return await new WorkspaceSession(storage).ready();}catch(error){await storage.close();throw error;}}
