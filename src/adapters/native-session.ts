const randomUUID=()=>globalThis.crypto.randomUUID();
import type {CanvasHost,CanvasState,CanvasDocument,Operation,MutationOptions,ChangeReceipt,Target} from '../contracts.js';
import {changes,editDocument} from '../core/document.js';
import {digest} from '../core/hash.js';
import {CanvasError,invariant} from '../core/errors.js';
import type { CanvasDocumentOp } from '../../vendor/infinite-canvas/packages/shared/src/canvas/ops/apply.js';

export interface NativeSession{
  readonly projectId:string;
  getSnapshot():{projectId:string;revision:number;nodes:CanvasDocument['nodes'];connections:CanvasDocument['connections'];selection:{nodeIds:string[];connectionId:string|null};viewport:{x:number;y:number;k:number};canUndo:boolean;canRedo:boolean};
  transact(operations:CanvasDocumentOp[],options:{source:{kind:'agent';id?:string};selection?:{nodeIds:string[];connectionId:string|null};viewport?:{x:number;y:number;k:number}}):unknown;
  undo(source:{kind:'agent';id?:string}):unknown;
  redo(source:{kind:'agent';id?:string}):unknown;
  flush():Promise<void>;
}
export class NativeSessionHost implements CanvasHost{
  private queue:Promise<unknown>=Promise.resolve();
  private receipts=new Map<string,{fingerprint:string;receipt:ChangeReceipt;title?:string}>();
  private historyReceipts=new Map<string,{fingerprint:string;receipt:{revision:string;previousRevision:string;saved:boolean;changes:ReturnType<typeof changes>;requestId:string}}>();
  constructor(readonly target:Target,private session:NativeSession,private document:()=>CanvasDocument,private rename?:(title:string)=>void|Promise<void>){invariant(target.projectId===session.projectId,'TARGET_MISMATCH','会话与项目不匹配');}
  private current():CanvasState{
    const snapshot=this.session.getSnapshot();const document=this.document();invariant(document.id===this.target.projectId&&snapshot.projectId===document.id,'TARGET_MISMATCH','网页已切换项目');
    const next={...document,nodes:snapshot.nodes,connections:snapshot.connections,viewport:snapshot.viewport,selectedNodeIds:snapshot.selection.nodeIds};
    const {updatedAt,...stable}=next;return {document:next,revision:digest([stable,snapshot.revision]),selectedNodeIds:[...snapshot.selection.nodeIds],viewport:{...snapshot.viewport}};
  }
  async read(signal?:AbortSignal){signal?.throwIfAborted();return this.current();}
  private exclusive<T>(action:()=>Promise<T>){const next=this.queue.then(action);this.queue=next.catch(()=>{});return next;}
  async apply(operations:Operation[],options:MutationOptions={}){return this.exclusive(async()=>{
    options.signal?.throwIfAborted();const requestId=options.requestId??randomUUID();const fingerprint=options.requestFingerprint??digest(operations);const previous=this.receipts.get(requestId);
    if(previous){invariant(previous.fingerprint===fingerprint,'REQUEST_CONFLICT','同一 requestId 的参数不同');if(!previous.receipt.saved){try{if(previous.title!==undefined&&this.current().document.title!==previous.title)await this.rename!(previous.title);await this.session.flush();previous.receipt.saved=true;previous.receipt.revision=this.current().revision;}catch(error){throw new CanvasError('SAVE_FAILED','操作已进入原生会话，保存重试仍未确认',{committed:true,requestId,cause:String(error)});}}return {...previous.receipt,replayed:true};}
    invariant(!this.historyReceipts.has(requestId),'REQUEST_CONFLICT','同一 requestId 已用于历史操作');
    const before=this.current();invariant(!options.expectedRevision||options.expectedRevision===before.revision,'REVISION_CONFLICT','实时画布已变化');
    const next=editDocument(before.document,operations);invariant(next.title===before.document.title||this.rename,'HOST_CAPABILITY_UNAVAILABLE','此宿主没有项目改名适配');
    const receipt:ChangeReceipt={previousRevision:before.revision,revision:digest(next),requestId,changes:changes(before.document,next),saved:false,...(options.dryRun?{dryRun:true}:{})};if(options.dryRun)return receipt;
    options.signal?.throwIfAborted();
    const graphChanged=digest([next.nodes,next.connections])!==digest([before.document.nodes,before.document.connections]);const viewChanged=digest([next.selectedNodeIds,next.viewport])!==digest([before.document.selectedNodeIds,before.document.viewport]);
    const connectionId=this.session.getSnapshot().selection.connectionId;
    if(graphChanged||viewChanged)await this.session.transact(graphChanged?[{type:'replace_graph',graph:{nodes:next.nodes,connections:next.connections}}]:[],{source:{kind:'agent',id:requestId},selection:{nodeIds:next.selectedNodeIds as string[]??[],connectionId:operations.some(op=>op.type==='select_nodes')||!next.connections.some(edge=>edge.id===connectionId)?null:connectionId},viewport:next.viewport as CanvasState['viewport']});
    receipt.revision=this.current().revision;this.receipts.set(requestId,{fingerprint,receipt,...(next.title===before.document.title?{}:{title:next.title})});if(this.receipts.size>1000)this.receipts.delete(this.receipts.keys().next().value!);
    try{if(next.title!==before.document.title)await this.rename!(next.title);await this.session.flush();receipt.saved=true;receipt.revision=this.current().revision;}
    catch(error){throw new CanvasError('SAVE_FAILED','操作已进入原生会话，但保存未确认；使用相同 requestId 重试保存',{committed:true,requestId,revision:receipt.revision,cause:String(error)});}
    return {...receipt};
  });}
  async history(action:'list'|'undo'|'redo',options:MutationOptions={}){return this.exclusive(async()=>{
    const snapshot=this.session.getSnapshot();const before=this.current();if(action==='list')return {revision:before.revision,canUndo:snapshot.canUndo,canRedo:snapshot.canRedo,scope:'native-session'};
    const requestId=options.requestId??randomUUID();const fingerprint=digest(['history',action]);const previous=this.historyReceipts.get(requestId);
    if(previous){invariant(previous.fingerprint===fingerprint,'REQUEST_CONFLICT','同一 requestId 的历史操作不同');if(!previous.receipt.saved){await this.session.flush();previous.receipt.saved=true;previous.receipt.revision=this.current().revision;}return {...previous.receipt,replayed:true};}
    invariant(!this.receipts.has(requestId),'REQUEST_CONFLICT','同一 requestId 已用于画布编辑');
    options.signal?.throwIfAborted();invariant(!options.expectedRevision||options.expectedRevision===before.revision,'REVISION_CONFLICT','实时画布已变化');invariant(action==='undo'?snapshot.canUndo:snapshot.canRedo,'HISTORY_EMPTY','原生会话没有可用历史');
    if(options.dryRun)return {saved:false,dryRun:true,revision:before.revision,action};
    const source={kind:'agent' as const,id:requestId};if(action==='undo')this.session.undo(source);else this.session.redo(source);
    const after=this.current();const receipt={revision:after.revision,previousRevision:before.revision,saved:false,changes:changes(before.document,after.document),requestId};this.historyReceipts.set(requestId,{fingerprint,receipt});if(this.historyReceipts.size>1000)this.historyReceipts.delete(this.historyReceipts.keys().next().value!);
    try{await this.session.flush();receipt.saved=true;receipt.revision=this.current().revision;}catch(error){throw new CanvasError('SAVE_FAILED','原生历史操作已执行，但保存未确认；使用相同 requestId 重试保存',{committed:true,requestId,cause:String(error)});}
    return {...receipt};
  });}
  async flush(options:MutationOptions={}){return this.exclusive(async()=>{
    options.signal?.throwIfAborted();const before=this.current();invariant(!options.expectedRevision||options.expectedRevision===before.revision,'REVISION_CONFLICT','实时画布已变化');
    try{await this.session.flush();}catch(error){throw new CanvasError('SAVE_FAILED','原生会话保存未确认',{cause:String(error)});}
    return {revision:this.current().revision,saved:true};
  });}
  async close(){await this.queue;await this.session.flush();}
}
