import path from 'node:path';
import type {ModelTask,ModelAsset} from '../../vendor/infinite-canvas/packages/shared/src/model-http.js';
import type {CommandRequest,CommandResult} from '../contracts.js';
import {LiveConnection,fetchJson} from './live.js';
import {invariant} from '../core/errors.js';
import {writeOutputs} from '../core/files.js';

export async function executeLiveService(request:CommandRequest):Promise<CommandResult>{
  const connection=new LiveConnection(request.target);const capabilities=await connection.capabilities() as {commands?:string[]};
  const command=request.command==='task.export'?'task.results':request.command;
  invariant(capabilities.commands?.includes(command),'LIVE_SERVICE_REQUIRED','需要升级原生服务的任务桥接接入',{command});
  const seconds=Number(request.input?.timeout??300),timeout=request.command==='task.wait'?Math.max(35000,seconds*1000+15000):35000;
  const input=request.command==='task.export'?{id:request.input?.id}:request.input;
  const result=await fetchJson(connection.url+'/ic-canvas/v1/command',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...request,command,input,options:{expectedRevision:request.options?.expectedRevision,requestId:request.options?.requestId,dryRun:request.options?.dryRun}}),signal:request.options?.signal},30*1024*1024,timeout) as CommandResult;
  if(request.command!=='task.export'||!result.ok)return {...result,command:request.command};
  invariant(request.input?.output,'INPUT_INVALID','需要 --output');const task=(result.data as {task:ModelTask&{partial?:boolean;retainedResults?:ModelAsset[]}}).task,results=task.result??task.retainedResults;
  invariant(task.status!=='running'&&results!==undefined,'TASK_RESULT_MISSING','任务没有可导出的成功结果');
  const output=path.resolve(String(request.input.output)),values=Array.isArray(results)?results:[results];
  const files:Array<{path:string;bytes:Buffer;mimeType:string}>=[];
  for(const [index,value]of values.entries()){
    if(typeof value==='string'){files.push({path:output,bytes:Buffer.from(value,'utf8'),mimeType:'text/plain; charset=utf-8'});continue;}
    invariant(value&&typeof value==='object'&&'collection'in value&&'key'in value,'TASK_RESULT_INVALID','任务结果不是原生媒体引用');
    const media=await connection.asset(value.collection,value.key,request.options?.signal);invariant(media,'RESOURCE_NOT_FOUND','任务产物原件缺失');
    const ext=path.extname(output),stem=ext?output.slice(0,-ext.length):output;
    files.push({path:values.length===1?output:stem+'-'+(index+1)+(ext||'.'+(media.mimeType.split('/')[1]??'bin')),bytes:Buffer.from(media.bytes),mimeType:media.mimeType});
  }
  invariant(files.length>0,'TASK_RESULT_MISSING','任务没有产物');await writeOutputs(files,Boolean(request.input.overwrite));
  return {...result,command:'task.export',data:{taskId:task.taskId,partial:Boolean(task.partial),files:files.map(({path,mimeType,bytes})=>({path,mimeType,bytes:bytes.length})),overwritten:Boolean(request.input.overwrite)}};
}
