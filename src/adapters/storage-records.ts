import {randomUUID} from 'node:crypto';
import {mkdir,open,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {atomicReplace} from '../core/atomic.js';
const records=new Map<string,Promise<void>>();
function serialized<T>(file:string,action:()=>Promise<T>):Promise<T>{
  const absolute=path.resolve(file),key=process.platform==='win32'?absolute.toLowerCase():absolute;
  const pending=(records.get(key)??Promise.resolve()).then(action);
  const settled=pending.then(()=>undefined,()=>undefined);records.set(key,settled);
  void settled.then(()=>{if(records.get(key)===settled)records.delete(key);});return pending;
}

export async function readDiskJson<T>(file:string):Promise<T|null>{
  return serialized(file,async()=>{try{return JSON.parse(await readFile(file,'utf8'));}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}});
}

// Compatible with the frozen upstream record API. The old record remains intact
// if writing, syncing or replacing its temporary file fails.
export async function writeDiskJson(file:string,value:unknown){
  return serialized(file,async()=>{
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});
  const temporary=file+'.'+randomUUID()+'.tmp';
  try{
    const handle=await open(temporary,'wx',0o600);
    try{await handle.writeFile(JSON.stringify(value,null,2)+'\n');await handle.sync();}finally{await handle.close();}
    await atomicReplace(temporary,file);
  }finally{await rm(temporary,{force:true,maxRetries:3,retryDelay:25});}
  });
}
