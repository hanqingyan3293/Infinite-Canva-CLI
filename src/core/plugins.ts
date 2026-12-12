import { createHash, randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type {FsStorage} from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import {PluginManager} from '../../vendor/infinite-canvas/packages/server/src/plugins/manager.js';
import {pluginIdFromName} from '../../vendor/infinite-canvas/packages/shared/src/plugins.js';
import type {JsonObject} from '../contracts.js';
import {boundedBytes} from './resources.js';
import {CanvasError,invariant} from './errors.js';
import {digest} from './files.js';

async function installWithRollback(storage:FsStorage,id:string,install:()=>Promise<unknown>){
  const target=path.join(storage.directory,'plugins',id);const snapshot=path.join(storage.directory,'private/ic-canvas/plugin-rollback',randomUUID());
  const current=await lstat(target).catch(error=>{if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;});
  invariant(!current||(current.isDirectory()&&!current.isSymbolicLink()),'PLUGIN_INVALID','插件目标不是普通目录');
  const before=await storage.read('privateConfig','plugin-manager');let installStarted=false;
  try{
    if(current){await mkdir(path.dirname(snapshot),{recursive:true,mode:0o700});await cp(target,snapshot,{recursive:true,dereference:false});}
    installStarted=true;return await install();
  }catch(error){
    if(!installStarted)throw error;
    try{
      await rm(target,{recursive:true,force:true});
      if(current){await mkdir(path.dirname(target),{recursive:true,mode:0o700});await rename(snapshot,target);}
      const latest=await storage.read('privateConfig','plugin-manager');
      if(digest(latest?.value??null)!==digest(before?.value??null))await storage.save('privateConfig','plugin-manager',before?.value??null,'ic-canvas');
    }catch(rollbackError){throw new CanvasError('PLUGIN_ROLLBACK_INCOMPLETE','插件操作失败且旧插件恢复不完整；请运行 plugin list 并保留工作区',{pluginId:id,cause:String(error),rollback:String(rollbackError)});}
    throw error;
  }finally{await rm(snapshot,{recursive:true,force:true}).catch(()=>{});}
}
export async function pluginCommand(storage:FsStorage,command:string,input:JsonObject,signal?:AbortSignal){
  const manager=new PluginManager(storage);try{
    if(command==='plugin.list')return manager.list();
    if(command==='plugin.info'){const installed=(await manager.list()).find(p=>p.package.infiniteCanvas.id===input.id);invariant(installed,'PLUGIN_NOT_FOUND','插件未安装');return installed;}
    if(command==='plugin.inspect'){
      invariant(input.file,'INPUT_INVALID','需要本地插件包 --file');const bytes=await boundedBytes(String(input.file),100*1024*1024);const info=await manager.inspectPackage(bytes);return {...info,sha256:createHash('sha256').update(bytes).digest('hex'),installed:false};
    }
    if(command==='plugin.install'||command==='plugin.update'){
      if(input.file){const bytes=await boundedBytes(String(input.file),100*1024*1024);const sha256=createHash('sha256').update(bytes).digest('hex');invariant(!input.sha256||String(input.sha256).toLowerCase()===sha256,'PLUGIN_CHECKSUM_MISMATCH','插件包 SHA256 与预期值不一致');const info=await manager.inspectPackage(bytes);const installed=await installWithRollback(storage,info.id,()=>manager.installPackage(bytes,signal));return {plugin:installed,package:info,sha256};}
      invariant(input.name,'INPUT_INVALID','需要插件包名或 --file');const name=String(input.name);const id=pluginIdFromName(name);const installed=await installWithRollback(storage,id,()=>manager.install({name,version:String(input.packageVersion??input.version??'latest'),host:'1.0.0'},signal));return {plugin:installed};
    }
    if(command==='plugin.enable'||command==='plugin.disable'){await manager.enable(String(input.id),command==='plugin.enable');return {id:input.id,enabled:command==='plugin.enable'};}
    if(command==='plugin.remove'){await manager.remove(String(input.id));return {id:input.id,removed:true,projectDataPreserved:true};}
    if(command==='plugin.registry'){if(input.registry??input.url)await manager.configure({registry:String(input.registry??input.url)});return manager.config();}
    invariant(false,'UNKNOWN_COMMAND','未知插件命令');
  }finally{await manager.close();}
}
