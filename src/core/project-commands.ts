import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import type { CanvasDocument, JsonObject, MutationOptions } from '../contracts.js';
import { atomicJson, digest, optionalJson, safeId } from './files.js';
import { validateDocument } from './document.js';
import { CanvasError, invariant } from './errors.js';
import { withWorkspaceMutation } from './storage-lock.js';
import {copyNode} from './node-copy.js';
export async function projectLifecycle(storage:FsStorage,command:string,input:JsonObject,projectId:string,options:MutationOptions={}){
  return withWorkspaceMutation(storage,async()=>{
    safeId(projectId);const row=await storage.read<CanvasDocument>('projects',projectId);invariant(row?.value,'PROJECT_NOT_FOUND','项目不存在');const doc=validateDocument(row.value);const revision=digest(doc);invariant(!options.expectedRevision||options.expectedRevision===revision,'REVISION_CONFLICT','项目已变化');
    if(command==='project.duplicate'){const id=safeId(String(input.id??'canvas_'+randomUUID().replaceAll('-','')));invariant(!(await storage.read('projects',id)),'PROJECT_EXISTS','项目 ID 已存在');const now=new Date().toISOString();const copy={...structuredClone(doc),nodes:doc.nodes.map(copyNode),id,title:String(input.title??doc.title+' 副本'),createdAt:now,updatedAt:now};if(!options.dryRun)await storage.save('projects',id,copy,'ic-canvas');return {projectId:id,sourceProjectId:projectId,resourcesShared:true,revision:digest(copy),saved:!options.dryRun};}
    if(command==='project.delete'){
      const id='trash_'+randomUUID().replaceAll('-','');
      if(!options.dryRun){
        const trashFile=path.join(storage.directory,'private/ic-canvas/trash/projects',id+'.json');
        await atomicJson(trashFile,{id,kind:'project',projectId,deletedAt:new Date().toISOString(),value:doc});
        try{const deleted=await storage.deleteProject(projectId,{expectedDocument:doc},'ic-canvas');invariant(deleted?.value===null,'REVISION_CONFLICT','项目已变化，未删除');}
        catch(error){try{await rm(trashFile,{force:true});}catch(cleanupError){throw new CanvasError('TRASH_ROLLBACK_INCOMPLETE','项目未能确认删除，且回收记录清理失败；请运行 trash list',{cause:error instanceof Error?error.message:String(error),cleanup:String(cleanupError)});}throw error;}
      }
      return {projectId,trashId:id,saved:!options.dryRun,resourcesPreserved:true};
    }
    invariant(false,'UNKNOWN_COMMAND','未知项目操作');
  });
}
export async function trashCommand(storage:FsStorage,command:string,input:JsonObject){
  return withWorkspaceMutation(storage,async()=>{
  const root=path.join(storage.directory,'private/ic-canvas/trash');const entries:Array<{file:string;data:JsonObject}>=[];
  for(const kind of ['projects','assets']){const folder=path.join(root,kind);const names=await readdir(folder).catch(e=>{if(e.code==='ENOENT')return [];throw e;});for(const name of names.filter(n=>n.endsWith('.json'))){const file=path.join(folder,name);const data=await optionalJson<JsonObject>(file);if(data)entries.push({file,data});}}
  if(command==='trash.list')return entries.map(({data})=>({id:data.id,kind:data.kind,projectId:data.projectId,deletedAt:data.deletedAt,title:(data.value as JsonObject)?.title}));
  const found=entries.find(e=>e.data.id===input.id);invariant(found,'TRASH_NOT_FOUND','回收记录不存在');
  if(command==='trash.restore'){
    if(found.data.kind==='project'){const d=validateDocument(found.data.value);const current=await storage.read('projects',d.id);invariant(!current?.value,'PROJECT_EXISTS','同 ID 项目已存在，未覆盖');await storage.save('projects',d.id,d,'ic-canvas');}
    else{const assets=(await import('./resources.js'));const list=await assets.library(storage);invariant(!list.some(a=>a.id===found.data.id),'ASSET_EXISTS','同 ID 素材已存在');await storage.editAssetLibrary({put:[found.data.value as never],remove:[]},'ic-canvas');}
    await rm(found.file);return {id:input.id,restored:true};
  }
  invariant(command==='trash.purge'&&input.yes===true,'CONFIRM_REQUIRED','永久删除记录需要 --yes；媒体原件仍由引用清理处理');await rm(found.file);return {id:input.id,purged:true,mediaPreserved:true};
  });
}
