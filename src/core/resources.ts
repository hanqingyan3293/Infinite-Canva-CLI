import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, open, rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import { assetLibrarySchema, type StoredAsset } from '../../vendor/infinite-canvas/packages/shared/src/sync-records.js';
import { CanvasError, invariant } from './errors.js';
import { atomicJson, digest } from './files.js';
import type { JsonObject } from '../contracts.js';
export async function boundedBytes(file: string, limit = 200 * 1024 * 1024): Promise<Buffer> {
  const handle = await open(file,'r');
  try {const info=await handle.stat();invariant(info.isFile()&&info.size<=limit,'INPUT_TOO_LARGE','文件不存在或超过大小限制');const chunks:Buffer[]=[];let total=0;for(;;){const b=Buffer.alloc(Math.min(65536,limit+1-total));const r=await handle.read(b);if(!r.bytesRead)break;total+=r.bytesRead;invariant(total<=limit,'INPUT_TOO_LARGE','文件超过限制');chunks.push(b.subarray(0,r.bytesRead));}return Buffer.concat(chunks);}finally{await handle.close();}
}
export async function library(storage: FsStorage): Promise<StoredAsset[]> {
  const row=await storage.read('library','state');return row?.value?assetLibrarySchema.parse(row.value).state.assets:[];
}
export async function describeMedia(bytes:Buffer){
  const detected=await fileTypeFromBuffer(bytes);invariant(detected&&/^(image|audio|video)\//.test(detected.mime),'MEDIA_INVALID','不是支持的图片、音频或视频文件');
  let width=0,height=0;let durationMs:number|undefined;
  if(detected.mime.startsWith('image/')){const m=await sharp(bytes).metadata();width=m.width??0;height=m.height??0;invariant(width>0&&height>0,'MEDIA_INVALID','图片无法解码');}
  else{const {default:factory}=await import('mediainfo.js');const inspector=await factory({format:'object',locateFile:()=>fileURLToPath(import.meta.resolve('mediainfo.js/MediaInfoModule.wasm'))});
    try{const result=await inspector.analyzeData(bytes.length,(size,offset)=>bytes.subarray(offset,offset+size));const tracks=result.media?.track??[];const track=tracks.find(t=>(t['@type']==='Video'||t['@type']==='Audio')&&t['@type']===(detected.mime.startsWith('video/')?'Video':'Audio'));invariant(track&&(track['@type']==='Video'||track['@type']==='Audio'),'MEDIA_INVALID','音视频缺少可识别的媒体轨道');if(track['@type']==='Video'){width=Number(track.Width??0);height=Number(track.Height??0);invariant(width>0&&height>0,'MEDIA_INVALID','视频没有有效尺寸');}const duration=Number(track.Duration??tracks.find(t=>t['@type']==='General')?.Duration);if(Number.isFinite(duration)&&duration>=0)durationMs=Math.round(duration*1000);
    }finally{inspector.close();}
  }
  return {mimeType:detected.mime,width,height,...(durationMs===undefined?{}:{durationMs}),bytes:bytes.length,kind:detected.mime.split('/')[0] as 'image'|'video'|'audio',sha256:createHash('sha256').update(bytes).digest('hex')};
}
async function urlBytes(source:string,limit=200*1024*1024,signal?:AbortSignal){
  const url=new URL(source);invariant(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'INPUT_INVALID','素材 URL 必须为不含用户名密码的 HTTP(S) 地址');
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(120000),...(signal?[signal]:[])])});invariant(response.ok&&response.body,'ASSET_DOWNLOAD_FAILED','素材下载失败',{status:response.status});
  const chunks:Buffer[]=[];let size=0;const reader=response.body.getReader();try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;invariant(size<=limit,'INPUT_TOO_LARGE','远端素材超过大小限制');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks);
}
async function removeNewMedia(storage:FsStorage,collection:'images'|'media',key:string,mime:string){
  const extensions:Record<string,string>={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/svg+xml':'svg','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/webm':'weba'};
  const base=path.join(storage.directory,'assets',collection,key);const failures:string[]=[];
  await storage.removeAsset(collection,key,'ic-canvas').catch(()=>{});
  for(const file of [base+'.json',base+'.'+(extensions[mime]??'bin')])try{await rm(file,{force:true});}catch(error){failures.push(String(error));}
  if(failures.length)throw new CanvasError('ASSET_ROLLBACK_INCOMPLETE','素材导入失败且新文件清理不完整；请运行 workspace check',{key,failures});
}
export async function addAsset(storage:FsStorage,input:JsonObject,signal?:AbortSignal){
  const id=String(input.id??'asset_'+randomUUID().replaceAll('-',''));const existing=await library(storage);invariant(!existing.some(a=>a.id===id),'ASSET_EXISTS','素材 ID 已存在');
  const now=new Date().toISOString();let asset:StoredAsset;
  if(input.kind==='text'||input.text!==undefined||input.textFile){const decode=(bytes:Buffer)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);const content=input.sourceUrl?decode(await urlBytes(String(input.sourceUrl),30*1024*1024,signal)):input.textFile||input.file?decode(await boundedBytes(String(input.textFile??input.file),30*1024*1024)):String(input.text??'');asset={id,kind:'text',title:String(input.title??'文本'),coverUrl:'',createdAt:now,updatedAt:now,data:{content},source:input.sourceUrl?String(input.sourceUrl):'ic-canvas'};}
  else{
    invariant(Boolean(input.file)!==Boolean(input.sourceUrl),'INPUT_INVALID','需要素材文件或 --source-url，二选一');const bytes=input.sourceUrl?await urlBytes(String(input.sourceUrl),undefined,signal):await boundedBytes(String(input.file));const info=await describeMedia(bytes);invariant(!input.kind||info.kind===input.kind,'MEDIA_INVALID','素材类型与指定 kind 不一致');const collection=info.kind==='image'?'images':'media';const key='ic_'+info.sha256;
    const existingRecord=await storage.read(collection,key);const existingFile=await storage.openAsset(collection,key);let created=false;invariant(!existingRecord?.value||existingFile,'RESOURCE_INVALID','目标工作区中的同名素材记录已损坏');
    if(existingFile){try{invariant((await existingFile.handle.readFile()).equals(bytes),'RESOURCE_CONFLICT','相同素材摘要对应不同文件');}finally{await existingFile.handle.close();}}
    else{try{await storage.saveAsset(collection,key,Readable.from(bytes),info.mimeType,'ic-canvas');created=true;}catch(error){try{await removeNewMedia(storage,collection,key,info.mimeType);}catch(cleanupError){throw new CanvasError('ASSET_ROLLBACK_INCOMPLETE','素材导入失败且新文件清理不完整；请运行 workspace check',{cause:String(error),cleanup:String(cleanupError)});}throw error;}}
    asset={id,kind:info.kind,title:String(input.title??(input.sourceUrl?new URL(String(input.sourceUrl)).pathname.split('/').at(-1):path.basename(String(input.file)))??info.kind),coverUrl:'',createdAt:now,updatedAt:now,data:{storageKey:key,width:info.width,height:info.height,bytes:info.bytes,mimeType:info.mimeType},source:input.sourceUrl?String(input.sourceUrl):'ic-canvas',metadata:{sha256:info.sha256,...(info.durationMs===undefined?{}:{durationMs:info.durationMs})}} as StoredAsset;
    try{await storage.editAssetLibrary({put:[asset],remove:[]},'ic-canvas');}catch(error){if(created)await removeNewMedia(storage,collection,key,info.mimeType);throw error;}
    return asset;
  }
  await storage.editAssetLibrary({put:[asset],remove:[]},'ic-canvas');return asset;
}
export function assetSummary(asset:StoredAsset){return {id:asset.id,kind:asset.kind,title:asset.title,createdAt:asset.createdAt,updatedAt:asset.updatedAt,...(asset.kind==='text'?{preview:asset.data.content.slice(0,240)}:{...asset.data})};}
export async function assetCommand(storage:FsStorage,command:string,input:JsonObject,signal?:AbortSignal){
  if(command==='asset.import')return addAsset(storage,input,signal);
  const assets=await library(storage);const id=String(input.id??'');const asset=assets.find(a=>a.id===id);
  if(command==='asset.list'||command==='asset.search'){const query=String(input.query??'').toLowerCase();const matched=assets.filter(a=>(!input.kind||a.kind===input.kind)&&(!query||a.title.toLowerCase().includes(query)||(a.kind==='text'&&a.data.content.toLowerCase().includes(query))));const offset=Math.max(0,Number(input.offset??0));const limit=Math.min(200,Math.max(1,Number(input.limit??50)));return {total:matched.length,items:matched.slice(offset,offset+limit).map(assetSummary),nextOffset:offset+limit<matched.length?offset+limit:null};}
  invariant(asset,'ASSET_NOT_FOUND','素材不存在');
  if(command==='asset.get')return asset;
  if(command==='asset.update'){const updated={...asset,title:input.title===undefined?asset.title:String(input.title),note:input.note===undefined?asset.note:String(input.note),updatedAt:new Date().toISOString()};await storage.editAssetLibrary({put:[updated],remove:[]},'ic-canvas');return updated;}
  if(command==='asset.references'){if(asset.kind==='text')return [];return storage.inspectReferences({collection:asset.kind==='image'?'images':'media',key:asset.data.storageKey!},new AbortController().signal);}
  if(command==='asset.delete'){
    // Delete the library identity only. Media remains for project references and recovery.
    const file=path.join(storage.directory,'private/ic-canvas/trash/assets',digest(id)+'.json');await atomicJson(file,{id,kind:'asset',deletedAt:new Date().toISOString(),value:asset});
    try{await storage.editAssetLibrary({put:[],remove:[id]},'ic-canvas');}catch(error){try{await rm(file,{force:true});}catch(cleanupError){throw new CanvasError('TRASH_ROLLBACK_INCOMPLETE','素材未能从目录删除，且回收记录清理失败；请运行 trash list',{cause:String(error),cleanup:String(cleanupError)});}throw error;}return {id,removedFromLibrary:true,mediaPreserved:true};
  }
  if(command==='asset.export'||command==='asset.preview'){
    invariant(input.output,'INPUT_INVALID','需要 --output');const output=path.resolve(String(input.output));await mkdir(path.dirname(output),{recursive:true});
    if(asset.kind==='text'){invariant(command!=='asset.preview','MEDIA_INVALID','文本使用 asset get');await writeFile(output,asset.data.content,{flag:input.overwrite?'w':'wx'});}
    else{const media=await storage.openAsset(asset.kind==='image'?'images':'media',asset.data.storageKey!);invariant(media,'RESOURCE_NOT_FOUND','素材原件缺失');let bytes:Buffer;try{bytes=await media.handle.readFile();}finally{await media.handle.close();}if(command==='asset.preview'){invariant(asset.kind==='image','MEDIA_INVALID','当前缩略图只支持图片');bytes=await sharp(bytes).resize({width:1024,height:1024,fit:'inside',withoutEnlargement:true}).png().toBuffer();}await writeFile(output,bytes,{flag:input.overwrite?'w':'wx'});}
    return {output,id};
  }
  invariant(false,'UNKNOWN_COMMAND','未知素材命令');
}
