import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import type {FsStorage} from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import type {JsonObject} from '../contracts.js';
import {library} from './resources.js';
import {invariant} from './errors.js';
import {atomicJson,readJson} from './files.js';
import type {StoredAsset} from '../../vendor/infinite-canvas/packages/shared/src/sync-records.js';
export async function promptCommand(storage:FsStorage,command:string,input:JsonObject){
  const assets=await library(storage);const entries=assets.filter((a):a is Extract<StoredAsset,{kind:'text'}>=>a.kind==='text');
  if(command==='prompt.search'){const q=String(input.query??'').toLowerCase();const matched=entries.filter(p=>p.title.toLowerCase().includes(q)||p.data.content.toLowerCase().includes(q));const offset=Math.max(0,Number(input.offset??0));return {total:matched.length,items:matched.slice(offset,offset+50).map(p=>({id:p.id,title:p.title,preview:p.data.content.slice(0,240)}))};}
  if(command==='prompt.get'){const p=entries.find(p=>p.id===input.id);invariant(p,'PROMPT_NOT_FOUND','提示词不存在');return p;}
  if(command==='prompt.export'){invariant(input.output,'INPUT_INVALID','需要输出文件');await atomicJson(String(input.output),{format:'ic-canvas-prompts/1',items:entries.map(p=>({id:p.id,title:p.title,content:p.data.content}))});return {output:input.output,count:entries.length};}
  if(command==='prompt.import'){invariant(input.input,'INPUT_INVALID','需要输入文件');const data=await readJson<{format:string;items:Array<{id:string;title:string;content:string}>}>(String(input.input));invariant(data.format==='ic-canvas-prompts/1'&&Array.isArray(data.items),'INPUT_INVALID','提示词文件无效');const at=new Date().toISOString();const put=data.items.map(p=>{invariant(p&&typeof p.title==='string'&&typeof p.content==='string'&&(p.id===undefined||typeof p.id==='string'),'INPUT_INVALID','提示词标题和正文必须为文本');return {id:p.id||'prompt_'+randomUUID(),title:p.title,kind:'text' as const,coverUrl:'',createdAt:at,updatedAt:at,source:'ic-canvas-prompt',data:{content:p.content}};});invariant(new Set(put.map(p=>p.id)).size===put.length&&!put.some(p=>assets.some(e=>e.id===p.id)),'PROMPT_EXISTS','导入 ID 重复或与现有素材冲突');await storage.editAssetLibrary({put,remove:[]},'ic-canvas');return {imported:put.length};}
  if(command==='prompt.add'||command==='prompt.update'){const old=entries.find(p=>p.id===input.id);if(command==='prompt.update')invariant(old,'PROMPT_NOT_FOUND','提示词不存在');else invariant(!assets.some(a=>a.id===input.id),'PROMPT_EXISTS','同 ID 的素材已存在；修改使用 prompt update');const content=input.file?await readFile(String(input.file),'utf8'):String(input.text??old?.data.content??'');const at=new Date().toISOString();const asset={...old,id:old?.id??String(input.id??'prompt_'+randomUUID()),title:String(input.title??old?.title??'提示词'),kind:'text' as const,coverUrl:'',createdAt:old?.createdAt??at,updatedAt:at,source:'ic-canvas-prompt',data:{content}};await storage.editAssetLibrary({put:[asset],remove:[]},'ic-canvas');return asset;}
  invariant(false,'UNKNOWN_COMMAND','未知提示词命令');
}
