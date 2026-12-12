import { channelsSchema, type ModelChannel } from '../../vendor/infinite-canvas/packages/shared/src/channels.js';
import { publicChannels, saveChannels } from '../../vendor/infinite-canvas/packages/server/src/models/channels.js';
import { builtinCallScripts } from '../../vendor/infinite-canvas/packages/model-runtime/src/call-scripts/builtin.js';
import { fetchChannelModels } from '../../vendor/infinite-canvas/packages/model-runtime/src/channels.js';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import { invariant } from './errors.js';
import { readJson, digest, atomicJson } from './files.js';
import type { JsonObject, MutationOptions } from '../contracts.js';
import { boundedBytes } from './resources.js';
export async function channels(storage:FsStorage){return (await storage.read<ModelChannel[]>('privateChannels','channels'))?.value??[];}
function validateChannels(value:ModelChannel[]){
  invariant(new Set(value.map(c=>c.id)).size===value.length&&new Set(value.flatMap(c=>c.groups.map(g=>g.id))).size===value.flatMap(c=>c.groups).length,'CONFIG_INVALID','渠道和分组 ID 不可重复');
  for(const channel of value){
    invariant(channel.id.trim()&&channel.name.trim()&&channel.groups.every(g=>g.id.trim()&&g.name.trim()),'CONFIG_INVALID','渠道和分组 ID、名称不能为空');
    let url:URL;try{url=new URL(channel.baseUrl);}catch{invariant(false,'CONFIG_INVALID','渠道地址无效');}
    invariant(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'CONFIG_INVALID','渠道地址无效');
  }
}
export async function modelCommand(storage:FsStorage,command:string,input:JsonObject,options:MutationOptions={}){
  const saved=await channels(storage);
  if(['channel.add','channel.update','channel.import','channel.key','channel.delete'].includes(command))invariant(!options.expectedRevision||options.expectedRevision===digest(saved),'REVISION_CONFLICT','渠道配置已变化，请重新运行 channel list');
  if(command==='model.protocols')return builtinCallScripts.map(({id,name,capability})=>({id,name,capability}));
  if(command==='channel.list')return {channels:publicChannels(saved),revision:digest(saved)};
  if(command==='channel.import'){
    invariant(input.input,'INPUT_INVALID','需要配置 JSON 文件');const raw=await readJson(input.input as string);const parsed=channelsSchema.parse(Array.isArray(raw)?raw:(raw as JsonObject).channels);
    validateChannels(parsed);
    return saveChannels(storage,parsed,'ic-canvas');
  }
  if(command==='channel.add'||command==='channel.update'){
    invariant(input.input,'INPUT_INVALID','需要单渠道 JSON 文件');const raw=await readJson(input.input as string);const parsed=channelsSchema.parse([raw]);const channel=parsed[0];invariant(channel.id===input.id,'INPUT_INVALID','文件中的渠道 ID 必须与命令 ID 一致');
    const exists=saved.some(c=>c.id===channel.id);invariant(command==='channel.add'?!exists:exists,command==='channel.add'?'CHANNEL_EXISTS':'CHANNEL_NOT_FOUND',command==='channel.add'?'渠道已存在':'渠道不存在');
    const next=command==='channel.add'?[...saved,channel]:saved.map(c=>c.id===channel.id?channel:c);validateChannels(next);return saveChannels(storage,next,'ic-canvas');
  }
  if(command==='channel.export'){invariant(input.output,'INPUT_INVALID','需要输出文件');await atomicJson(String(input.output),{channels:publicChannels(saved)});return {output:input.output,secretsIncluded:false};}
  if(command==='channel.delete'){invariant(saved.some(c=>c.id===input.id),'CHANNEL_NOT_FOUND','渠道不存在');await saveChannels(storage,saved.filter(c=>c.id!==input.id),'ic-canvas');return {id:input.id,deleted:true};}
  if(command==='channel.key'){
    const env=input.env?process.env[String(input.env)]:undefined;const key=input.file?new TextDecoder('utf-8',{fatal:true}).decode(await boundedBytes(String(input.file),100000)).trim():env;invariant(key&&key.length<=100000,'CONFIG_INVALID','凭据文件或环境变量为空');
    let found=false;const next=saved.map(c=>({...c,groups:c.groups.map(g=>g.id===input.id?(found=true,{...g,apiKey:key}):g)}));invariant(found,'CHANNEL_NOT_FOUND','分组不存在');await saveChannels(storage,next,'ic-canvas');return {groupId:input.id,hasApiKey:true};
  }
  const list=saved.flatMap(c=>c.groups.flatMap(g=>g.models.map(m=>({id:g.id+'::'+m.name,groupId:g.id,channelId:c.id,channel:c.name,model:m.name,capability:m.capability,scriptId:m.scriptId,configured:!!g.apiKey}))));
  if(command==='model.list')return list.filter(m=>!input.capability||m.capability===input.capability);
  if(command==='model.fetch'){const c=saved.find(c=>c.groups.some(g=>g.id===input.id));const g=c?.groups.find(g=>g.id===input.id);invariant(c&&g,'CHANNEL_NOT_FOUND','分组不存在');invariant(['openai','gemini'].includes(String(input.format??'openai')),'INPUT_INVALID','模型目录格式为 openai 或 gemini');return fetchChannelModels(c.baseUrl,g.apiKey,(input.format??'openai') as 'openai'|'gemini',(url)=>url,options.signal??new AbortController().signal);}
  invariant(false,'UNKNOWN_COMMAND','未知模型命令');
}
export {builtinCallScripts};
