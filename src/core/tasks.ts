import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import { ModelTasks } from '../../vendor/infinite-canvas/packages/server/src/models/tasks.js';
import type { ModelTask, LocalModelRequest, ModelSource } from '../../vendor/infinite-canvas/packages/shared/src/model-http.js';
import { localModelRequestSchema } from '../../vendor/infinite-canvas/packages/shared/src/model-http.js';
import type { CanvasDocument, JsonObject, MutationOptions,CanvasHost,Target } from '../contracts.js';
import { channels,builtinCallScripts } from './models.js';
import { invariant } from './errors.js';
import { atomicJson, digest, optionalJson, safeId, writeOutputs } from './files.js';
import { workspaceHost } from '../adapters/workspace.js';
import { withWorkspaceMutation } from './storage-lock.js';
import { boundedBytes,describeMedia } from './resources.js';
import {modelOutcomes} from '../adapters/model-results.js';
export type TaskBinding={version:1;taskId:string;projectId:string;nodeId:string;nodeDigest:string;inputDigest:string;resultApplied?:boolean;applyError?:string;submission:'prepared'|'started';hostTarget?:Target;inputs?:{modelId:string;scriptId:string;promptDigest:string;referenceNodeIds:string[];images:ModelSource[];videos:ModelSource[];audios:ModelSource[]}};
type Binding=TaskBinding;
export type NativeTaskEngine=Pick<ModelTasks,'ready'|'submit'|'read'|'cancel'|'resume'|'close'>;
type ServiceOptions={engine?:NativeTaskEngine;hostFor?:(target:Target)=>CanvasHost};
export class TaskService{
  readonly tasks:NativeTaskEngine;private observers=new Map<string,Promise<void>>();private stop=new AbortController();
  constructor(readonly storage:FsStorage,private services:ServiceOptions={}){this.tasks=services.engine??new ModelTasks(storage);}
  private host(projectId:string,target?:Target){if(target){invariant(target.mode==='live'&&target.projectId===projectId&&target.clientId,'TASK_TARGET_MISMATCH','在线任务目标无效');invariant(this.services.hostFor,'HOST_CAPABILITY_UNAVAILABLE','此服务未接入原生画布会话');return this.services.hostFor(target);}return workspaceHost(this.storage,projectId);}
  private bindingFile(taskId:string){return path.join(this.storage.directory,'private/ic-canvas/task-bindings',safeId(taskId)+'.json');}
  private async binding(taskId:string){
    const binding=await optionalJson<Binding>(this.bindingFile(taskId));if(!binding)return null;
    invariant(binding.version===1&&binding.taskId===taskId&&typeof binding.projectId==='string'&&typeof binding.nodeId==='string'&&/^[a-f0-9]{64}$/.test(binding.nodeDigest)&&/^[a-f0-9]{64}$/.test(binding.inputDigest)&&['prepared','started'].includes(binding.submission),'TASK_BINDING_INVALID','任务归属记录损坏；保留任务与原件');
    return binding;
  }
  private verifyTarget(task:ModelTask,binding:Binding){
    invariant(task.taskId===binding.taskId&&task.target?.page==='canvas'&&task.target.projectId===binding.projectId&&task.target.nodeId===binding.nodeId,'TASK_TARGET_MISMATCH','任务与保存的项目/节点归属不一致');
  }
  async restore(){await this.tasks.ready;for(const row of await this.storage.list('task')){const record=row.value as {snapshot:ModelTask};const binding=record?.snapshot?await this.binding(row.key):null;if(binding&&Boolean(binding.hostTarget)===Boolean(this.services.hostFor)){this.verifyTarget(record.snapshot,binding);this.observe(row.key);}}}
  async submit(projectId:string,nodeId:string,input:JsonObject,options:MutationOptions={},hostTarget?:Target){
    await this.tasks.ready;const taskId=safeId(String(options.requestId??'task_'+randomUUID().replaceAll('-','')));
    return withWorkspaceMutation(this.storage,async()=>{
    const frozenTarget=hostTarget?{mode:'live' as const,clientId:hostTarget.clientId,projectId}:undefined;
    const inputDigest=digest(hostTarget?[projectId,nodeId,input,frozenTarget]:[projectId,nodeId,input]);const prior=await this.binding(taskId);
    if(prior){invariant(prior.inputDigest===inputDigest,'REQUEST_CONFLICT','同一任务 ID 的参数不同');const existing=await this.storage.read<{snapshot:ModelTask}>('task',taskId);
      if(existing?.value){this.verifyTarget(existing.value.snapshot,prior);if(!options.dryRun)this.observe(taskId);return {task:existing.value.snapshot,replayed:true,...(options.dryRun?{dryRun:true,submitted:false}:{})};}
      invariant(!options.dryRun,'SUBMIT_UNCERTAIN','未提交的请求仍有准备记录；请用新 requestId 预检');
      invariant(prior.submission==='prepared','SUBMIT_UNCERTAIN','提交状态缺失，未重新发起生成');await rm(this.bindingFile(taskId),{force:true});
    }
    const state=await this.host(projectId,frozenTarget).read(options.signal),document=state.document;const node=document.nodes.find(n=>n.id===nodeId);invariant(node,'NODE_NOT_FOUND','生成节点不存在');
    invariant(!options.expectedRevision||state.revision===options.expectedRevision,'REVISION_CONFLICT','项目已变化');const mode=String(input.mode??node.type);invariant(['text','image','audio','video'].includes(mode)&&mode===node.type,'INPUT_INVALID','生成模式必须与目标节点类型一致');
    const modelId=String(input.model??node.metadata?.model??'');const candidates=(await channels(this.storage)).flatMap(c=>c.groups.flatMap(g=>g.models.filter(m=>g.id+'::'+m.name===modelId&&m.capability===mode).map(m=>({c,g,m}))));invariant(candidates.length===1,'MODEL_CONFIG_MISSING','使用 model list 返回的明确模型 ID');const {g,m}=candidates[0];const script=builtinCallScripts.find(s=>s.id===m.scriptId&&s.capability===mode);invariant(script,'MODEL_CONFIG_MISSING','模型需要支持的内置调用协议');
    const referenced=new Set<string>(),visiting=new Set<string>();const collect=(id:string)=>{invariant(!visiting.has(id)&&id!==nodeId,'GRAPH_CYCLE','生成参考存在循环');if(referenced.has(id))return;const n=document.nodes.find(n=>n.id===id);invariant(n,'NODE_NOT_FOUND','参考节点不存在');visiting.add(id);referenced.add(id);if(n.type==='group')for(const member of document.nodes.filter(x=>x.metadata?.groupId===id))collect(member.id);for(const edge of document.connections.filter(e=>e.toNodeId===id))collect(edge.fromNodeId);visiting.delete(id);};for(const e of document.connections.filter(e=>e.toNodeId===nodeId))collect(e.fromNodeId);
    const refs=[...referenced].map(id=>document.nodes.find(n=>n.id===id)!).filter(n=>n.type!=='group');const source=(key:string,kind:string):ModelSource=>({collection:kind==='image'?'images':'media',key});
    const media=(kind:string)=>{const values:ModelSource[]=[];const seen=new Set<string>();const add=(value:ModelSource)=>{const fingerprint=digest(value);if(!seen.has(fingerprint)){seen.add(fingerprint);values.push(value);}};for(const n of refs)if(n.type===kind){const keys=[n.metadata?.storageKey,...(n.metadata?.images??[]).filter(x=>x.status==='success').map(x=>x.storageKey)].filter((x):x is string=>!!x);for(const key of keys)add(source(key,kind));}for(const reference of node.metadata?.references??[])if(reference.kind===kind)add('storageKey'in reference?source(reference.storageKey,kind):{url:reference.url});return values;};
    const prompt=[...refs.filter(n=>n.type==='text').map(n=>n.metadata?.content??''),String(input.prompt??node.metadata?.composerContent??node.metadata?.prompt??'')].filter(Boolean).join('\n\n');
    const metadata=node.metadata??{};const request:LocalModelRequest={action:mode as LocalModelRequest['action'],call:{groupId:g.id,model:m.name,scriptId:script.id,script:script.source,systemPrompt:'',reasoningEffort:'auto'},prompt,images:media('image'),videos:media('video'),audios:media('audio'),options:{count:metadata.count??1,size:metadata.size??'1024x1024',quality:metadata.quality??'auto',background:metadata.background??'auto',voice:metadata.audioVoice??'alloy',format:metadata.audioFormat??'mp3',speed:metadata.audioSpeed??'1',seconds:metadata.seconds??'5',resolution:metadata.vquality??'720p',ratio:'16:9',mode:metadata.videoMode??'frames',...input.options as object},...(mode==='text'?{messages:[{role:'user',content:prompt}]}:{})};
    request.call.reasoningEffort=metadata.reasoningEffort??'auto';Object.assign(request.options!,{ratio:metadata.ratio??'16:9',instructions:metadata.audioInstructions??'',generateAudio:metadata.generateAudio??'auto',watermark:metadata.watermark??'auto',...input.options as object});
    const count=Number(request.options!.count);invariant(Number.isInteger(count)&&count>=1&&count<=16,'INPUT_INVALID','一次生成数量必须为 1 到 16 的整数');request.options!.count=count;
    if(mode==='text'){invariant(!request.videos?.length&&!request.audios?.length,'MODEL_REFERENCES_UNSUPPORTED','当前文本协议仅支持文字与图片参考');if(request.images?.length)request.messages=[{role:'user',content:[{type:'text',text:prompt},...request.images.map(image=>({type:'image_url' as const,image_url:image}))]}];}
    localModelRequestSchema.parse(request);
    for(const source of [...request.images??[],...request.videos??[],...request.audios??[]]){if('collection'in source){const file=await this.storage.openAsset(source.collection,source.key);invariant(file,'RESOURCE_NOT_FOUND','生成参考原件缺失');await file.handle.close();}else{const url=new URL(source.url);invariant(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'INPUT_INVALID','生成参考 URL 必须为 HTTP(S) 地址');}}
    if(options.dryRun)return {dryRun:true,submitted:false,projectId,nodeId,revision:state.revision,modelId,scriptId:script.id,mode,promptCharacters:prompt.length,referenceCount:refs.length,options:request.options};
    const binding:Binding={version:1,taskId,projectId,nodeId,nodeDigest:digest(node),inputDigest,submission:'prepared',inputs:{modelId,scriptId:script.id,promptDigest:digest(prompt),referenceNodeIds:refs.map(n=>n.id),images:request.images??[],videos:request.videos??[],audios:request.audios??[]},...(frozenTarget?{hostTarget:frozenTarget}:{})};await atomicJson(this.bindingFile(taskId),binding);options.signal?.throwIfAborted();
    binding.submission='started';await atomicJson(this.bindingFile(taskId),binding);const task=await this.tasks.submit(taskId,request,{page:'canvas',projectId,nodeId});this.observe(taskId);return {task,submitted:true,cost:null};
    });
  }
  private observe(taskId:string){if(this.observers.has(taskId)||this.stop.signal.aborted)return;const work=(async()=>{let task=await this.get(taskId);while(task.status==='running'){task=await this.tasks.read(taskId,task.revision,this.stop.signal);}if(task.status==='completed')await this.applyResult(taskId,task);})().catch(async error=>{if(this.stop.signal.aborted)return;const binding=await optionalJson<Binding>(this.bindingFile(taskId));if(binding)await atomicJson(this.bindingFile(taskId),{...binding,applyError:error instanceof Error?error.message:String(error)});}).finally(()=>this.observers.delete(taskId));this.observers.set(taskId,work);}
  async get(taskId:string){safeId(taskId);const task=await this.tasks.read(taskId,undefined,new AbortController().signal);const binding=await this.binding(taskId);if(binding)this.verifyTarget(task,binding);const receipt=await modelOutcomes(this.storage.directory,taskId);const retainedResults=receipt?.outcomes.flatMap(item=>item.status==='success'?[item.result]:[])??[];return {...task,...(receipt?{outcomes:receipt.outcomes,partial:receipt.outcomes.some(item=>item.status==='failed'),...(!task.result&&retainedResults.length?{retainedResults}:{})}:{})};}
  async list(){await this.tasks.ready;return (await this.storage.list('task')).flatMap(row=>{const r=row.value as {snapshot?:ModelTask};return r?.snapshot?[r.snapshot]:[];});}
  async applyResult(taskId:string,task:ModelTask,explicitTarget?:Target){
    const binding=await this.binding(taskId);invariant(binding,'TASK_BINDING_MISSING','任务归属缺失');this.verifyTarget(task,binding);
    invariant(!this.services.hostFor||binding.hostTarget,'TASK_BINDING_MISSING','此任务没有在线结果绑定；未直接写入工作区');
    invariant(task.status==='completed','TASK_NOT_COMPLETE','任务尚未成功完成');
    invariant(task.target?.page==='canvas'&&task.target.projectId===binding.projectId&&task.target.nodeId===binding.nodeId,'TASK_TARGET_MISMATCH','任务与节点归属不一致');
    if(binding.resultApplied)return;
    if(explicitTarget){invariant(binding.hostTarget&&explicitTarget.mode==='live'&&explicitTarget.projectId===binding.projectId,'TASK_TARGET_MISMATCH','仅能向原项目明确接收结果');binding.hostTarget={mode:'live',clientId:explicitTarget.clientId,projectId:explicitTarget.projectId};}
    const host=this.host(binding.projectId,binding.hostTarget),state=await host.read(this.stop.signal),doc=state.document;const node=doc.nodes.find(n=>n.id===binding.nodeId);invariant(node,'TASK_TARGET_MISSING','结果保留，但目标已删除');
    if((node.metadata?.icCanvasTaskIds as string[]|undefined)?.includes(taskId)){await atomicJson(this.bindingFile(taskId),{...binding,resultApplied:true});return;}
    invariant(digest(node)===binding.nodeDigest,'TASK_TARGET_CHANGED','节点已修改，结果保留；使用 task results 读取');
    const result=task.result,outcomes=(await modelOutcomes(this.storage.directory,taskId))?.outcomes;const metadata:JsonObject={status:'success',icCanvasTaskIds:[...(node.metadata?.icCanvasTaskIds as string[]??[]),taskId],...(outcomes?{icCanvasResultOutcomes:outcomes}:{})};
    if(typeof result==='string'){invariant(task.action==='text','TASK_RESULT_INVALID','媒体任务返回了文本结果');metadata.content=result;}
    else{const outputs=Array.isArray(result)?result:[result];invariant(outputs.length>0,'TASK_RESULT_MISSING','任务没有产物');const images=[];for(const [index,item]of outputs.entries()){invariant(item&&'collection'in item,'TASK_RESULT_INVALID','任务产物格式无效');const asset=await this.storage.openAsset(item.collection,item.key);invariant(asset,'RESOURCE_NOT_FOUND','生成原件缺失');let bytes:Buffer;try{bytes=await asset.handle.readFile();}finally{await asset.handle.close();}const info=await describeMedia(bytes);invariant(info.kind===task.action,'TASK_RESULT_INVALID','实际媒体类型与任务类型不一致');if(item.collection==='images')images.push({id:taskId+'_'+index,status:'success',content:'',storageKey:item.key,naturalWidth:info.width,naturalHeight:info.height,bytes:bytes.length,mimeType:asset.mime});else Object.assign(metadata,{storageKey:item.key,mimeType:asset.mime,bytes:bytes.length,...(info.width?{naturalWidth:info.width,naturalHeight:info.height}:{}),...(info.durationMs===undefined?{}:{durationMs:info.durationMs})});}if(images.length)Object.assign(metadata,{images,primaryImageId:images[0].id,storageKey:images[0].storageKey,naturalWidth:images[0].naturalWidth,naturalHeight:images[0].naturalHeight});}
    if(outcomes&&task.action==='image'){const successes=metadata.images as Array<{storageKey:string;id:string;[key:string]:unknown}>;metadata.images=outcomes.map(item=>item.status==='success'?{...successes.find(image=>image.storageKey===item.result.key),id:taskId+'_'+item.index}:{id:taskId+'_'+item.index,status:'error',content:'',errorDetails:item.code,naturalWidth:0,naturalHeight:0,bytes:0,mimeType:''});metadata.primaryImageId=(metadata.images as Array<{status:string;id:string}>).find(item=>item.status==='success')?.id;}
    await host.apply([{type:'update_node',id:binding.nodeId,metadata}],{expectedRevision:state.revision,requestId:'result_'+taskId,signal:this.stop.signal});await atomicJson(this.bindingFile(taskId),{...binding,resultApplied:true,applyError:undefined});
  }
  private async exportResult(taskId:string,input:JsonObject){
    invariant(input.output,'INPUT_INVALID','需要 --output');const task=await this.get(taskId),result=task.result??task.retainedResults;invariant(task.status!=='running'&&result!==undefined,'TASK_RESULT_MISSING','任务没有可导出的成功结果');
    const output=path.resolve(String(input.output));const values=Array.isArray(result)?result:[result];invariant(values.length>0,'TASK_RESULT_MISSING','任务结果为空');
    const files:Array<{path:string;bytes:Buffer;mimeType:string}>=[];
    for(const [index,value]of values.entries()){
      if(typeof value==='string'){files.push({path:output,bytes:Buffer.from(value,'utf8'),mimeType:'text/plain; charset=utf-8'});continue;}
      invariant(value&&typeof value==='object'&&'collection'in value&&'key'in value,'TASK_RESULT_INVALID','任务结果格式不支持导出');
      const asset=await this.storage.openAsset(value.collection,value.key);invariant(asset,'RESOURCE_NOT_FOUND','任务结果原件缺失');let bytes:Buffer;try{bytes=await asset.handle.readFile();}finally{await asset.handle.close();}
      const ext=path.extname(output);const stem=ext?output.slice(0,-ext.length):output;const destination=values.length===1?output:`${stem}-${index+1}${ext||'.'+(asset.mime.split('/')[1]??'bin')}`;
      files.push({path:destination,bytes,mimeType:asset.mime});
    }
    invariant(new Set(files.map(f=>f.path)).size===files.length,'INPUT_INVALID','导出目标文件重复');
    await writeOutputs(files,Boolean(input.overwrite));
    return {taskId,partial:Boolean(task.partial),files:files.map(({path:file,mimeType,bytes})=>({path:file,mimeType,bytes:bytes.length})),overwritten:Boolean(input.overwrite)};
  }
  async command(command:string,input:JsonObject,signal?:AbortSignal,target?:Target){
    if(command==='task.list'){const offset=Number(input.offset??0),limit=Number(input.limit??50);invariant(Number.isInteger(offset)&&offset>=0&&Number.isInteger(limit)&&limit>=1&&limit<=200,'INPUT_INVALID','任务分页 offset 为非负整数，limit 为 1 到 200');return (await this.list()).filter(task=>!target||task.target?.page==='canvas'&&task.target.projectId===target.projectId).sort((a,b)=>b.createdAt-a.createdAt).slice(offset,offset+limit).map(({result,text,upstream,...task})=>({...task,hasResult:result!==undefined,textCharacters:text?.length??0}));}const id=safeId(String(input.id??''));
    if(target){const task=await this.get(id);invariant(task.target?.page==='canvas'&&task.target.projectId===target.projectId,'TASK_TARGET_MISMATCH','任务不属于所选项目');}
    if(command==='task.get'||command==='task.results'){const task=await this.get(id);return {task,binding:await this.binding(id)};}
    if(command==='task.cancel'){await this.tasks.cancel(id);return {task:await this.get(id),remoteCancelConfirmed:false};}
    if(command==='task.resume'){const before=await this.get(id);invariant(before.status==='paused','TASK_NOT_RESUMABLE','仅有可信远端身份的暂停任务可续查');const row=await this.storage.read<{remote?:{upstreamId?:string;channelFingerprint?:string};snapshot:ModelTask}>('task',id);invariant(row?.value?.remote?.upstreamId&&row.value.remote.channelFingerprint,'TASK_RESUME_UNAVAILABLE','此任务未保存可验证的远端任务身份；未重新提交');const binding=await this.binding(id);if(binding)this.verifyTarget(row.value.snapshot,binding);await this.tasks.resume(id);this.observe(id);return this.get(id);}
    if(command==='task.apply'){await this.applyResult(id,await this.get(id),target);return {task:await this.get(id),binding:await this.binding(id)};}
    if(command==='task.export')return this.exportResult(id,input);
    if(command==='task.wait'){const seconds=Number(input.timeout??300);invariant(Number.isFinite(seconds)&&seconds>=0&&seconds<=86400,'INPUT_INVALID','等待时限必须为 0 到 86400 秒');const deadline=Date.now()+seconds*1000;let task=await this.get(id);while(task.status==='running'){signal?.throwIfAborted();const remaining=deadline-Date.now();invariant(remaining>0,'WAIT_TIMEOUT','任务仍在运行；停止等待不会取消生成',{taskId:id});try{task=await this.tasks.read(id,task.revision,AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(remaining)]));}catch(error){if((error as Error).name==='TimeoutError')invariant(false,'WAIT_TIMEOUT','任务仍在运行；停止等待不会取消生成',{taskId:id});throw error;}}if(task.status==='completed'&&await this.binding(id)){this.observe(id);await this.observers.get(id);task=await this.get(id);return {task,binding:await this.binding(id)};}return {task};}
    invariant(false,'UNKNOWN_COMMAND','未知任务命令');
  }
  async close(){this.stop.abort();if(!this.services.engine)await this.tasks.close();await Promise.allSettled(this.observers.values());}
}
