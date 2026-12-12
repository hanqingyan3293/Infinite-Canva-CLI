import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { rm } from 'node:fs/promises';
import { openWorkspace } from './adapters/workspace.js';
import { TaskService } from './core/tasks.js';
import { executeCommand } from './core/commands.js';
import { atomicJson,optionalJson } from './core/files.js';
import { workerInfoFile } from './core/worker-client.js';
import { errorInfo, invariant } from './core/errors.js';
import {parseCommandInput} from './core/command-input.js';
import type { CommandRequest } from './contracts.js';
const args=process.argv.slice(2);const directory=path.resolve(args[args.indexOf('--workspace')+1]);
const storage=await openWorkspace(directory);const tasks=new TaskService(storage);await tasks.restore();
const token=randomUUID()+randomUUID();const nonce=randomUUID();
let accepting=true;
const inFlight=new Set<{controller:AbortController;done:Promise<void>}>();
const server=createServer(async(req,res)=>{
  const send=(body:unknown,status=200)=>{if(res.destroyed)return;res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(body));};
  if(req.headers.authorization!=='Bearer '+token)return send({error:{code:'UNAUTHORIZED'}},403);
  if(req.url==='/health')return send({nonce,pid:process.pid});
  if(req.url!=='/command'||req.method!=='POST')return send({error:{code:'INPUT_INVALID'}},404);
  let request:CommandRequest|undefined;let release!:()=>void;
  const controller=new AbortController();const work={controller,done:new Promise<void>(resolve=>{release=resolve;})};
  inFlight.add(work);res.once('close',()=>{if(!res.writableEnded)controller.abort();});
  try{
    invariant(accepting,'WORKER_CLOSING','工作进程正在退出，未接受新操作');
    let count=0;const chunks:Buffer[]=[];for await(const chunk of req){count+=chunk.length;if(count>30*1024*1024)throw Error('INPUT_TOO_LARGE');chunks.push(chunk);}
    request=JSON.parse(Buffer.concat(chunks).toString('utf8')) as CommandRequest;
    request.input=parseCommandInput(request.command,request.input??{});
    invariant(request?.target?.mode==='workspace'&&path.resolve(request.target.workspace!)===directory,'TARGET_MISMATCH','目标工作区不匹配');
    invariant(accepting,'WORKER_CLOSING','工作进程正在退出');
    request.options={...request.options,requestId:request.options?.requestId??randomUUID(),signal:controller.signal};
    if(request.command==='worker.stop'){send({schemaVersion:'ic-canvas/1',ok:true,command:request.command,target:request.target,mode:'workspace',requestId:request.options.requestId,data:{stopping:true,pid:process.pid},warnings:[]});accepting=false;queueMicrotask(()=>void close());return;}
    let data:unknown;
    if(request.command==='generate.run'){const input=request.input??{};data=await tasks.submit(String(request.target.projectId??''),String(input.id??''),input,request.options);}
    else if(request.command.startsWith('task.')){invariant(!request.options.dryRun,'DRY_RUN_UNSUPPORTED','任务生命周期命令不支持 dry-run；未执行');data=await tasks.command(request.command,request.input??{},controller.signal);}
    else return send(await executeCommand(request,undefined,storage));
    send({schemaVersion:'ic-canvas/1',ok:true,command:request.command,target:request.target,mode:'workspace',requestId:request.options.requestId??randomUUID(),data,warnings:[]});
  }catch(error){send({schemaVersion:'ic-canvas/1',ok:false,command:request?.command??'worker.request',target:request?.target??{mode:'workspace',workspace:directory},requestId:request?.options?.requestId??randomUUID(),error:errorInfo(error),mode:'workspace',warnings:[]});}
  finally{release();inFlight.delete(work);}
});
await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const address=server.address() as {port:number};
await atomicJson(workerInfoFile(directory),{version:1,pid:process.pid,url:'http://127.0.0.1:'+address.port,token,workspace:directory,nonce});
let closing:Promise<void>|undefined;function close(){return closing??=(async()=>{accepting=false;server.close();for(const request of inFlight)request.controller.abort();await Promise.allSettled([...inFlight].map(request=>request.done));await tasks.close();await storage.close();const current=await optionalJson<{nonce:string}>(workerInfoFile(directory));if(current?.nonce===nonce)await rm(workerInfoFile(directory),{force:true});server.closeAllConnections();})();}
process.once('SIGINT',()=>void close());process.once('SIGTERM',()=>void close());
