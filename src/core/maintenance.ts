import {readdir,lstat,readFile,writeFile,mkdir,rename,rm,open} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate';
import type {FsStorage} from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import type {JsonObject} from '../contracts.js';
import {boundedBytes} from './resources.js';
import {invariant,CanvasError} from './errors.js';
import {atomicJson,optionalJson} from './files.js';
import {writeOutputs} from './files.js';
import {validateDocument} from './document.js';
import {archiveResources} from '../../vendor/infinite-canvas/packages/shared/src/work-archive.js';
import {collectStringValues} from '../../vendor/infinite-canvas/packages/shared/src/resource-references.js';
const skipped=(rel:string)=>rel==='.canvas.lock'||rel.startsWith('private/ic-canvas/worker.')||rel.startsWith('private/ic-canvas/logs/')||rel.includes('.tmp')||rel.endsWith('.lock');
async function files(root:string,rel=''):Promise<string[]>{const result:string[]=[];for(const entry of await readdir(path.join(root,rel),{withFileTypes:true})){const next=path.posix.join(rel,entry.name);if(skipped(next))continue;invariant(!entry.isSymbolicLink(),'WORKSPACE_LINK_UNSUPPORTED','备份不跟随符号链接');if(entry.isDirectory())result.push(...await files(root,next));else if(entry.isFile())result.push(next);}return result.sort();}
export async function backupWorkspace(storage:FsStorage,input:JsonObject){
  invariant(input.output,'INPUT_INVALID','需要 --output');const output=path.resolve(String(input.output));const root=path.resolve(storage.directory);const relative=path.relative(root,output);const inside=relative===''||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));invariant(!inside,'INPUT_INVALID','备份输出须位于工作区之外');
  const names=await files(storage.directory);const content:Record<string,Uint8Array>={};const manifest=[];let total=0;
  for(const rel of names){const bytes=await boundedBytes(path.join(storage.directory,rel));total+=bytes.length;invariant(total<=300*1024*1024,'BACKUP_TOO_LARGE','此备份超过 300MiB，请先导出项目包');content[rel]=bytes;manifest.push({path:rel,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
  for(const entry of manifest){const current=await boundedBytes(path.join(storage.directory,entry.path));invariant(createHash('sha256').update(current).digest('hex')===entry.sha256,'BACKUP_CHANGED','工作区在备份期间改变，请停止生成后重试');}
  content['ic-backup.json']=strToU8(JSON.stringify({format:'ic-canvas-workspace/1',createdAt:new Date().toISOString(),files:manifest,secretsIncluded:true}));await writeOutputs([{path:output,bytes:Buffer.from(zipSync(content,{level:1}))}],Boolean(input.overwrite));return {output,files:names.length,bytes:total,secretsIncluded:true,excludes:['runtime locks','worker identity','diagnostic logs']};
}
export async function restoreWorkspace(input:JsonObject){
  invariant(input.input&&input.output,'INPUT_INVALID','需要 --input 备份和 --output 新工作区目录');const output=path.resolve(String(input.output));
  try{await lstat(output);invariant(false,'OUTPUT_EXISTS','恢复仅写入新目录，未覆盖已有工作区');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  const compressed=await boundedBytes(String(input.input),300*1024*1024);let total=0;const names=new Set<string>();const zip=unzipSync(compressed,{filter:entry=>{invariant(entry.originalSize<=300*1024*1024&&!names.has(entry.name),'ARCHIVE_INVALID','备份重复文件或文件过大');names.add(entry.name);total+=entry.originalSize;invariant(total<=350*1024*1024,'ARCHIVE_TOO_LARGE','备份解压超过限制');return true;}});
  invariant(zip['ic-backup.json'],'ARCHIVE_INVALID','不是工作区备份');const manifest=JSON.parse(strFromU8(zip['ic-backup.json'])) as {format:string;files:Array<{path:string;bytes:number;sha256:string}>};invariant(manifest.format==='ic-canvas-workspace/1'&&Array.isArray(manifest.files)&&names.size===manifest.files.length+1,'ARCHIVE_INVALID','备份清单无效');
  const paths=new Set<string>();for(const file of manifest.files){invariant(file&&typeof file.path==='string'&&file.path.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!/[\\:]/.test(part)),'ARCHIVE_INVALID','备份路径无效');const key=process.platform==='win32'?file.path.toLowerCase():file.path;invariant(!paths.has(key),'ARCHIVE_INVALID','备份清单重复路径');paths.add(key);}
  invariant(zip['workspace.json']&&JSON.parse(strFromU8(zip['workspace.json'])).schemaVersion===1,'ARCHIVE_INVALID','缺少有效 workspace.json');
  for(const f of manifest.files){invariant(f.path&&!f.path.includes('\\')&&!f.path.split('/').includes('..')&&!path.isAbsolute(f.path)&&!skipped(f.path),'ARCHIVE_INVALID','备份路径无效');const bytes=zip[f.path];invariant(bytes?.length===f.bytes&&createHash('sha256').update(bytes).digest('hex')===f.sha256,'ARCHIVE_INVALID','备份文件校验失败');}
  const staged=output+'.restore-'+randomUUID();await mkdir(staged,{recursive:true,mode:0o700});try{for(const f of manifest.files){const file=path.resolve(staged,f.path);invariant(file.startsWith(staged+path.sep),'ARCHIVE_INVALID','备份路径越界');await mkdir(path.dirname(file),{recursive:true});await writeFile(file,zip[f.path],{flag:'wx',mode:0o600});}await rename(staged,output);}catch(error){await rm(staged,{recursive:true,force:true});throw error;}return {output,files:manifest.files.length,restored:true};
}
export async function inspectWorkspace(storage:FsStorage){
  const errors:Array<{collection:string;key?:string;error:string}>=[];
  let records=0;
  for(const collection of ['projects','works','library','images','media','chats','task']){
    let rows;
    try{rows=await storage.list(collection);}catch(error){errors.push({collection,error:String(error)});continue;}
    for(const row of rows){
      records++;
      if(collection==='projects'&&row.value){try{const document=validateDocument(row.value);for(const resource of archiveResources({kind:'canvas',document,threads:[]}).values()){const owner=resource.collection==='plugin-files'?'plugin-files:'+resource.owner:resource.collection;const file=await storage.openAsset(owner,resource.key);invariant(file,'RESOURCE_NOT_FOUND','项目引用的媒体原件缺失');await file.handle.close();}}catch(error){errors.push({collection,key:row.key,error:String(error)});}continue;}
      if(!['images','media'].includes(collection)||!row.value)continue;
      try{const asset=await storage.openAsset(collection,row.key);invariant(asset,'RESOURCE_NOT_FOUND','媒体原件缺失');await asset.handle.close();}
      catch(error){errors.push({collection,key:row.key,error:String(error)});}
    }
  }
  return {ok:errors.length===0,records,errors};
}

export async function cleanupWorkspace(storage:FsStorage,input:JsonObject){
  const used=new Set<string>();let running=false;
  for(const collection of ['projects','works','library','scripts','state','preferences','imageRecords','videoRecords','audioRecords','agentRecords','chats','task']){
    for(const row of await storage.list(collection)){collectStringValues(row.value,used);if(collection==='task'&&(row.value as {snapshot?:{status:string}})?.snapshot?.status==='running')running=true;}
  }
  invariant(!input.yes||!running,'TASKS_RUNNING','生成仍在运行；停止或完成后再清理原件');
  // Durable history, trash and partial/cancelled task receipts keep recovery media alive.
  const privateRoot=path.join(storage.directory,'private/ic-canvas');
  const privateFiles=await files(privateRoot).catch(error=>{if((error as NodeJS.ErrnoException).code==='ENOENT')return [];throw error;});
  for(const file of privateFiles)if(file.endsWith('.json'))collectStringValues(await optionalJson(path.join(privateRoot,file)),used);
  const candidates:Array<{collection:string;key:string;bytes:number}>=[];
  for(const collection of ['images','media','previews'])for(const row of await storage.list(collection)){
    if(!row.value||used.has(row.key))continue;
    // Native plugin-domain references remain authoritative too.
    if((await storage.inspectReferences({collection:collection==='previews'?'images':collection as 'images'|'media',key:row.key})).length)continue;
    const asset=await storage.openAsset(collection,row.key);invariant(asset,'RESOURCE_NOT_FOUND','清理候选原件缺失；先运行 workspace check');
    try{candidates.push({collection,key:row.key,bytes:(await asset.handle.stat()).size});}finally{await asset.handle.close();}
  }
  const removed=[];if(input.yes)for(const item of candidates){try{await storage.removeAsset(item.collection,item.key,'ic-canvas-cleanup');removed.push(item);}catch(error){throw new CanvasError('CLEANUP_PARTIAL','部分候选未能清理；检查回执后重新预览',{removed,failed:item,cause:String(error)});}}
  const limit=Number(input.limit??50);return {preview:!input.yes,candidates:candidates.length,bytes:candidates.reduce((sum,item)=>sum+item.bytes,0),items:candidates.slice(0,limit),truncated:candidates.length>limit,removed:removed.length,recoveryReferencesProtected:true};
}
