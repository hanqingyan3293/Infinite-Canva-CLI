import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
function safe(value:unknown,key='',seen=new WeakSet<object>()):unknown{
  if(/token|authorization|api.?key|dataurl|secret/i.test(key))return '[REDACTED]';
  if(typeof value==='string'&&value.startsWith('data:'))return `[DATA URL ${value.length} chars]`;
  if(value instanceof Error)return {name:value.name,message:value.message};
  if(!value||typeof value!=='object')return value;if(seen.has(value))return '[CIRCULAR]';seen.add(value);
  if(Array.isArray(value))return value.map(v=>safe(v,key,seen));return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,safe(v,k,seen)]));
}
function log(level:string,message:string,details?:unknown){if(level==='debug')return;const workspace=process.argv.find((v,i)=>process.argv[i-1]==='--workspace');const root=workspace?path.join(path.resolve(workspace),'private','ic-canvas','logs'):path.join(os.tmpdir(),'ic-canvas-logs');try{fs.mkdirSync(root,{recursive:true,mode:0o700});fs.appendFileSync(path.join(root,'upstream.log'),JSON.stringify({at:new Date().toISOString(),level,message:String(message).slice(0,1000),...(details===undefined?{}:{details:safe(details)})})+'\n',{mode:0o600});}catch{process.stderr.write(`Infinite Canvas ${level}: ${String(message).slice(0,500)}\n`);}}
export const logger={debug:(m:string,d?:unknown)=>log('debug',m,d),info:(m:string,d?:unknown)=>log('info',m,d),warn:(m:string,d?:unknown)=>log('warn',m,d),error:(m:string,d?:unknown)=>log('error',m,d)};
