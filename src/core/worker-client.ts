import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { optionalJson } from './files.js';
import { fetchJson } from '../adapters/live.js';
import { invariant } from './errors.js';
import type { CommandRequest, CommandResult } from '../contracts.js';
export type WorkerInfo={version:1;pid:number;url:string;token:string;workspace:string;nonce:string};
export const workerInfoFile=(workspace:string)=>path.join(path.resolve(workspace),'private/ic-canvas/worker.json');
function ownedProcess(info:WorkerInfo):boolean{
  try{
    const expectedWorkspace=path.resolve(info.workspace);
    if(process.platform==='win32'){
      const query='$p=Get-CimInstance Win32_Process -Filter "ProcessId='+info.pid+'"; if($p){$json=$p | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress; [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))}';
      const encoded=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],{encoding:'utf8',windowsHide:true,timeout:2500}).trim();
      const json=Buffer.from(encoded,'base64').toString('utf8');
      const processInfo=JSON.parse(json) as {ProcessId:number;ExecutablePath:string;CommandLine:string};
      const workerEntry=processInfo.CommandLine.includes('worker.js')||processInfo.CommandLine.includes('worker.ts');
      return processInfo.ProcessId===info.pid&&path.resolve(processInfo.ExecutablePath).toLowerCase()===path.resolve(process.execPath).toLowerCase()&&processInfo.CommandLine.includes(expectedWorkspace)&&workerEntry;
    }
    process.kill(info.pid,0);
    const command=readFileSync(`/proc/${info.pid}/cmdline`,'utf8').replaceAll('\0',' ');
    return command.includes(expectedWorkspace)&&(command.includes('worker.js')||command.includes('worker.ts'));
  }catch{return false;}
}
export async function findWorker(workspace:string):Promise<WorkerInfo|null>{
  const info=await optionalJson<WorkerInfo>(workerInfoFile(workspace));if(!info)return null;
  invariant(info.workspace===path.resolve(workspace)&&new URL(info.url).hostname==='127.0.0.1','WORKER_CONFIG_INVALID','工作进程身份无效');
  if(!ownedProcess(info))return null;
  try{const response=await fetch(info.url+'/health',{headers:{authorization:'Bearer '+info.token},signal:AbortSignal.timeout(1500)});const body=await response.json() as {nonce:string;pid:number};return response.ok&&body.nonce===info.nonce&&body.pid===info.pid?info:null;}catch{return null;}
}
export async function startWorker(workspace:string):Promise<WorkerInfo>{
  const existing=await findWorker(workspace);if(existing)return existing;
  workspace=path.resolve(workspace);const folder=path.dirname(workerInfoFile(workspace));await mkdir(folder,{recursive:true,mode:0o700});
  const log=await open(path.join(folder,'worker.log'),'a',0o600);
  // Build location is stable after packaging; never resolve against process cwd.
  const entry=fileURLToPath(import.meta.resolve('@local/infinite-canvas-cli/worker-entry'));
  const args=[entry,'--workspace',workspace];
  const child=spawn(process.execPath,args,{windowsHide:true,detached:true,stdio:['ignore',log.fd,log.fd]});
  let spawnError:Error|undefined;child.on('error',e=>{spawnError=e;});child.unref();await log.close();
  const deadline=Date.now()+20000;while(Date.now()<deadline){if(spawnError)throw spawnError;const ready=await findWorker(workspace);if(ready)return ready;await delay(100);}
  invariant(false,'WORKER_TIMEOUT','工作进程启动超时；请检查独立工作区 private/ic-canvas/worker.log');
}
export async function sendToWorker(info:WorkerInfo,request:CommandRequest):Promise<CommandResult>{
  const seconds=Number(request.input?.timeout??300);const timeout=request.command==='task.wait'&&Number.isFinite(seconds)&&seconds>=0&&seconds<=86400?Math.max(35000,seconds*1000+15000):35000;
  return await fetchJson(info.url+'/command',{method:'POST',headers:{authorization:'Bearer '+info.token,'content-type':'application/json'},body:JSON.stringify(request),signal:request.options?.signal},30*1024*1024,timeout) as CommandResult;
}
