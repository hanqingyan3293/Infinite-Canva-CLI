import type {CanvasDocument} from '../contracts.js';
import type {NativeProjectAccess} from './host-access.js';
import {invariant} from '../core/errors.js';
type ProjectStore={hydrated:boolean;projects:CanvasDocument[];openProject:(id:string)=>CanvasDocument|null;createProject:(title:string)=>string;flush:(id?:string)=>Promise<void>};
export function createNativeProjectManager(store:()=>ProjectStore,current:()=>string|undefined,navigate:(id?:string)=>void):NonNullable<NativeProjectAccess['projects']>{
  const creates=new Map<string,{title:string;id:string}>();
  return async(input,signal)=>{
    signal?.throwIfAborted();const state=store();invariant(state.hydrated,'PROJECTS_NOT_READY','原生项目库尚未加载');
    invariant(input.expectedProjectId===undefined||input.expectedProjectId===(current()??null),'CANVAS_CHANGED','原生页面已切换项目');
    if(input.action==='list')return {projects:state.projects.map(p=>({id:p.id,title:p.title,nodeCount:p.nodes.length,connectionCount:p.connections.length,updatedAt:p.updatedAt}))};
    if(input.action==='create'){
      const title=input.title??'未命名画布',prior=creates.get(input.requestId);invariant(!prior||prior.title===title,'REQUEST_CONFLICT','同 requestId 创建标题不同');
      const id=prior?.id??state.createProject(title);if(!prior)creates.set(input.requestId,{title,id});
      await state.flush(id);signal?.throwIfAborted();return {projectId:id,saved:true,replayed:Boolean(prior)};
    }
    const previous=current();if(previous)await state.flush(previous);signal?.throwIfAborted();
    if(input.action==='open'){invariant(input.id&&state.openProject(input.id),'PROJECT_NOT_FOUND','原生项目不存在');navigate(input.id);return {projectId:input.id,saved:true,navigationRequested:true};}
    invariant(previous&&input.id===previous,'CANVAS_CHANGED','关闭需要明确当前原生项目');navigate();return {projectId:previous,saved:true,navigationRequested:true};
  };
}
