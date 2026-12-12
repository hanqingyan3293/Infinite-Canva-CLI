import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { readJson, digest } from './files.js';
import { validateDocument,selectDocument } from './document.js';
import {copyNode} from './node-copy.js';
import { invariant } from './errors.js';
import type { CanvasState,JsonObject,Operation } from '../contracts.js';
export async function captureTemplate(state:CanvasState,input:JsonObject){invariant(input.output,'INPUT_INVALID','需要 --output');const selected=input.ids?(Array.isArray(input.ids)?input.ids.map(String):String(input.ids).split(',')):state.document.nodes.map(n=>n.id);const doc=selectDocument(state.document,selected);await writeFile(String(input.output),JSON.stringify({format:'ic-canvas-template/1',document:{...doc,nodes:doc.nodes.map(copyNode)}},null,2),{flag:input.overwrite?'w':'wx'});return {output:input.output,nodeCount:doc.nodes.length,mediaIncluded:false};}
export async function instantiateTemplate(input:JsonObject,requestId?:string):Promise<Operation[]>{
  invariant(input.input,'INPUT_INVALID','需要模板文件');const raw=await readJson<{format:string;document:unknown}>(String(input.input));invariant(raw.format==='ic-canvas-template/1','INPUT_INVALID','模板格式无效');const doc=validateDocument(raw.document);const params=input.params as Record<string,string>|undefined;
  const replace=(v:unknown):unknown=>typeof v==='string'?v.replace(/\$\{([A-Za-z0-9_]+)\}/g,(all,key)=>params?.[key]??all):Array.isArray(v)?v.map(replace):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,replace(x)])):v;
  const nodes=doc.nodes.map(source=>{const node=copyNode(source);return {...node,title:replace(node.title) as string,metadata:node.metadata?{...replace(node.metadata) as typeof node.metadata,...(node.metadata.groupId?{groupId:node.metadata.groupId}:{})}:undefined};}).sort((a,b)=>Number(b.type==='group')-Number(a.type==='group'));const generated=(kind:string,id:string)=>kind+'_'+(requestId?digest([requestId,id]).slice(0,32):randomUUID().replaceAll('-',''));const map=new Map(nodes.map(n=>[n.id,generated('node',n.id)]));const dx=Number(input.x??0),dy=Number(input.y??0);invariant(Number.isFinite(dx)&&Number.isFinite(dy),'INPUT_INVALID','位置无效');
  return [...nodes.map(n=>({type:'add_node',node:{...n,id:map.get(n.id),position:{x:n.position.x+dx,y:n.position.y+dy},metadata:{...n.metadata,...(n.metadata?.groupId?{groupId:map.get(n.metadata.groupId)}:{})}}})),...doc.connections.map(e=>({type:'connect_nodes',connection:{...e,id:generated('edge',e.id),fromNodeId:map.get(e.fromNodeId),toNodeId:map.get(e.toNodeId)}}))];
}
