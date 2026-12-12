import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { unzipSync,zipSync,strToU8 } from 'fflate';
import { rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import { archiveResources, encodeWorkArchive, decodeWorkArchive, type ArchiveResource, type ArchiveEntry, type ArchiveThread } from '../../vendor/infinite-canvas/packages/shared/src/work-archive.js';
import { canvasNodeMedia } from '../../vendor/infinite-canvas/packages/shared/src/canvas/ops/archive-resources.js';
import { validateDocument,selectDocument } from './document.js';
import { CanvasError, invariant } from './errors.js';
import { boundedBytes } from './resources.js';
import { digest, safeId, writeOutputs } from './files.js';
import { withWorkspaceMutation } from './storage-lock.js';
import type { CanvasDocument } from '../contracts.js';
import {copyNode} from './node-copy.js';
export async function exportProject(storage:FsStorage,projectId:string,output:string,overwrite=false,ids?:string[]){
  const row=await storage.read<CanvasDocument>('projects',projectId);invariant(row?.value,'PROJECT_NOT_FOUND','项目不存在');const document=ids?selectDocument(validateDocument(row.value),ids):validateDocument(row.value);
  const threads=ids?[]:(await storage.list('chats')).flatMap(row=>row.value&&(row.value as ArchiveThread).projectId===projectId?[row.value as ArchiveThread]:[]);
  const files=[];for(const resource of archiveResources({kind:'canvas',document,threads}).values()){const collection=resource.collection==='plugin-files'?'plugin-files:'+resource.owner:resource.collection;const file=await storage.openAsset(collection,resource.key);invariant(file,'RESOURCE_NOT_FOUND','归档缺少原件',{resource});try{files.push({resource,blob:new Blob([await file.handle.readFile()],{type:file.mime})});}finally{await file.handle.close();}}
  const prefs=(await storage.read('preferences',projectId))?.value as Record<string,unknown>|undefined;
  const entry:ArchiveEntry={kind:'canvas',document,threads,activeThreadId:null,preferences:{viewport:(document.viewport??prefs?.viewport??{x:0,y:0,k:1}) as {x:number;y:number;k:number},backgroundMode:(prefs?.backgroundMode??'dots') as 'dots'|'lines'|'blank',showImageInfo:Boolean(prefs?.showImageInfo??true)}};
  const blob=await encodeWorkArchive({entries:[entry],files});output=path.resolve(output);await writeOutputs([{path:output,bytes:Buffer.from(await blob.arrayBuffer())}],overwrite);return {output,format:'infinite-canvas/zip/4',mediaIncluded:true,resources:files.length,chats:threads.length,revision:digest(document)};
}
export async function exportNodeResources(storage:FsStorage,projectId:string,ids:string[],output:string,overwrite=false){
  const row=await storage.read<CanvasDocument>('projects',projectId);invariant(row?.value,'PROJECT_NOT_FOUND','项目不存在');const doc=selectDocument(validateDocument(row.value),ids);
  const content:Record<string,Uint8Array>={'nodes.json':strToU8(JSON.stringify(doc,null,2))};const manifest:Array<{path:string;nodeId?:string;collection?:string;key?:string;sha256?:string}>=[];let bytes=0;
  for(const [index,node]of doc.nodes.entries())if(node.type==='text'){const file='text/'+index+'.txt';content[file]=strToU8(String(node.metadata?.content??''));manifest.push({path:file,nodeId:node.id});}
  const resources=new Map(canvasNodeMedia(doc.nodes).map(r=>[JSON.stringify([r.collection,r.key]),r]));
  for(const [index,resource]of [...resources.values()].entries()){
    const asset=await storage.openAsset(resource.collection,resource.key);invariant(asset,'RESOURCE_NOT_FOUND','节点媒体原件缺失',{resource});let data:Buffer;try{data=await asset.handle.readFile();}finally{await asset.handle.close();}bytes+=data.length;invariant(bytes<=300*1024*1024,'ARCHIVE_TOO_LARGE','节点原件导出超过 300MiB');
    const ext=({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','audio/mpeg':'mp3','audio/wav':'wav'} as Record<string,string>)[asset.mime]??'bin';const file='media/'+index+'.'+ext;content[file]=data;manifest.push({path:file,...resource,sha256:createHash('sha256').update(data).digest('hex')});
  }
  content['manifest.json']=strToU8(JSON.stringify({format:'ic-canvas-node-resources/1',projectId,nodeIds:doc.nodes.map(n=>n.id),files:manifest},null,2));
  output=path.resolve(output);await writeOutputs([{path:output,bytes:Buffer.from(zipSync(content,{level:0}))}],overwrite);return {output,nodeIds:doc.nodes.map(n=>n.id),resources:resources.size,format:'ic-canvas-node-resources/1'};
}
function storageName(key:string){return /^[a-z0-9_-]{1,100}$/.test(key)?key:createHash('sha256').update(key).digest('hex');}
function archiveResourcePaths(storage:FsStorage,resource:ArchiveResource,mime:string){
  const directory=resource.collection==='plugin-files'?path.join('plugins','files',storageName(resource.owner)):path.join('assets',resource.collection);
  const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/svg+xml':'svg','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/webm':'weba'};
  const base=path.join(storage.directory,directory,storageName(resource.key));
  return {record:base+'.json',binary:base+'.'+(extensions[mime]??'bin')};
}
async function rollbackImport(storage:FsStorage,projectId:string,threads:Array<{id:string}>,files:Array<{resource:ArchiveResource;blob:Blob}>){
  const failures:string[]=[];
  const remove=async(label:string,file:string)=>{try{await rm(file,{force:true});}catch(error){failures.push(label+': '+String(error));}};
  await remove('project',path.join(storage.directory,'projects',projectId+'.json'));
  await remove('preferences',path.join(storage.directory,'preferences',storageName(projectId)+'.json'));
  for(const thread of threads)await remove('chat '+thread.id,path.join(storage.directory,'chats',storageName(thread.id)+'.json'));
  for(const {resource,blob} of files){
    const collection=resource.collection==='plugin-files'?'plugin-files:'+resource.owner:resource.collection;
    await storage.removeAsset(collection,resource.key,'ic-canvas').catch(()=>{});
    const paths=archiveResourcePaths(storage,resource,blob.type);
    await remove('resource record '+resource.key,paths.record);
    await remove('resource file '+resource.key,paths.binary);
  }
  return failures;
}
export async function importProject(storage:FsStorage,input:string,newId?:string){
  return withWorkspaceMutation(storage,async()=>{
  const bytes=await boundedBytes(input);
  if(path.extname(input).toLowerCase()!=='.zip'){const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/^\uFEFF/,''));const doc=validateDocument(raw.schemaVersion===1?raw:raw.value);const id=safeId(newId??doc.id);invariant(!(await storage.read('projects',id)),'PROJECT_EXISTS','项目 ID 已存在');const next={...doc,id,nodes:doc.nodes.map(copyNode)};await storage.save('projects',id,next,'ic-canvas');return {projectId:id,revision:digest(next)};}
  let expanded=0,entries=0;unzipSync(bytes,{filter:file=>{expanded+=file.originalSize;entries++;invariant(expanded<=300*1024*1024&&entries<=20000,'ARCHIVE_TOO_LARGE','归档展开超出 300 MiB 或 20000 文件限制');return false;}});
  const archive=decodeWorkArchive(bytes);invariant(archive.entries.length===1&&archive.entries[0].kind==='canvas','ARCHIVE_INVALID','当前导入一个画布项目；多项目包须逐项明确目标');
  const entry=archive.entries[0];const id=safeId(newId??entry.document.id);invariant(!(await storage.read('projects',id)),'PROJECT_EXISTS','项目 ID 已存在');
  const threadIds=new Map<string,string>();for(const thread of entry.threads)threadIds.set(thread.id,id!==entry.document.id||await storage.read('chats',thread.id)?randomUUID():thread.id);
  invariant(!(await storage.read('preferences',id)),'PREFERENCES_CONFLICT','目标项目 ID 已有视口配置；未覆盖');
  const newFiles:Array<{resource:ArchiveResource;blob:Blob}>=[];
  for(const file of archive.files){const collection=file.resource.collection==='plugin-files'?'plugin-files:'+file.resource.owner: file.resource.collection;const row=await storage.read(collection,file.resource.key);const existing=await storage.openAsset(collection,file.resource.key);invariant(!row?.value||existing,'RESOURCE_INVALID','目标工作区中的同名素材记录已损坏',{resource:file.resource});if(existing){try{const current=await existing.handle.readFile();const archived=Buffer.from(await file.blob.arrayBuffer());invariant(current.equals(archived),'RESOURCE_CONFLICT','目标工作区已有不同内容的同名资源',{resource:file.resource});}finally{await existing.handle.close();}}else newFiles.push(file);}
  const document={...entry.document,id,nodes:entry.document.nodes.map(copyNode)};const threads=entry.threads.map(t=>({...t,id:threadIds.get(t.id)!,projectId:id}));
  try{
    await storage.installArchive({target:{kind:'canvas',document,threads},files:archive.files},'ic-canvas');
    await storage.save('preferences',id,entry.preferences,'ic-canvas');
  }catch(error){
    const failures=await rollbackImport(storage,id,threads,newFiles);
    if(failures.length)throw new CanvasError('ARCHIVE_ROLLBACK_INCOMPLETE','导入失败且清理不完整；请保留工作区并运行 workspace check',{cause:error instanceof Error?error.message:String(error),failures});
    throw error;
  }
  return {projectId:id,resources:archive.files.length,revision:digest(document)};
  });
}
