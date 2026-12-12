import path from 'node:path';
import sharp from 'sharp';
import type { CanvasState,JsonObject,CanvasHost } from '../contracts.js';
import { invariant } from './errors.js';
import { selectDocument } from './document.js';
import { writeOutputs } from './files.js';

const esc=(text:unknown)=>String(text??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
export function markdown(state:CanvasState){
  const d=state.document;
  return '# '+d.title+'\n\n'+d.nodes.map(n=>'## '+(n.title||n.type)+' ['+n.id+']\n\n'+(n.metadata?.content??n.metadata?.prompt??'')+'\n\n'+(n.metadata?.storageKey?'资源：'+n.metadata.storageKey+'\n':'')).join('\n')+'\n## 连线\n\n'+d.connections.map(e=>e.fromNodeId+' → '+e.toNodeId).join('\n')+'\n';
}
export async function render(state:CanvasState,input:JsonObject,readResource?:CanvasHost['readResource']){
  invariant(input.output,'INPUT_INVALID','需要 --output');const output=path.resolve(String(input.output));
  if(input.ids)state={...state,document:selectDocument(state.document,String(input.ids).split(','))};
  const extension=path.extname(output).toLowerCase();invariant(['.md','.svg','.png'].includes(extension),'INPUT_INVALID','输出扩展名必须为 .md、.svg 或 .png');
  if(extension==='.md'){
    await writeOutputs([{path:output,bytes:Buffer.from(markdown(state))}],Boolean(input.overwrite));
    return {output,format:'markdown',revision:state.revision};
  }
  const nodes=[...state.document.nodes].sort((a,b)=>Number(b.type==='group')-Number(a.type==='group'));
  invariant(nodes.length,'CANVAS_EMPTY','没有可以渲染的节点');
  const images=new Map<string,string>();const omittedMediaNodeIds:string[]=[];
  for(const node of nodes){
    if(!['image','video','audio'].includes(node.type))continue;
    if(node.type!=='image'){omittedMediaNodeIds.push(node.id);continue;}
    const meta=node.metadata;const key=meta?.storageKey??meta?.images?.find(image=>image.status==='success')?.storageKey;let bytes:Buffer|undefined;
    if(key&&readResource){const resource=await readResource('images',key);if(resource)bytes=Buffer.from(resource.bytes);}
    if(!bytes&&typeof meta?.content==='string'&&/^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(meta.content))bytes=Buffer.from(meta.content.slice(meta.content.indexOf(',')+1),'base64');
    if(!bytes){omittedMediaNodeIds.push(node.id);continue;}
    const thumbnail=await sharp(bytes).resize({width:Math.max(1,Math.min(1024,Math.round(node.width))),height:Math.max(1,Math.min(1024,Math.round(node.height))),fit:'inside',withoutEnlargement:true}).png().toBuffer();
    images.set(node.id,'data:image/png;base64,'+thumbnail.toString('base64'));
  }
  const minX=Math.min(...nodes.map(n=>n.position.x))-30,minY=Math.min(...nodes.map(n=>n.position.y))-30;
  const maxX=Math.max(...nodes.map(n=>n.position.x+n.width))+30,maxY=Math.max(...nodes.map(n=>n.position.y+n.height))+30;
  const rawWidth=maxX-minX,rawHeight=maxY-minY;const scale=Math.min(1,4096/rawWidth,4096/rawHeight);
  const width=Math.max(1,Math.ceil(rawWidth*scale)),height=Math.max(1,Math.ceil(rawHeight*scale));const byId=new Map(nodes.map(n=>[n.id,n]));
  const edges=state.document.connections.flatMap(e=>{
    const a=byId.get(e.fromNodeId),b=byId.get(e.toNodeId);
    return a&&b?['<path d="M '+(a.position.x+a.width)+' '+(a.position.y+a.height/2)+' L '+b.position.x+' '+(b.position.y+b.height/2)+'" fill="none" stroke="#64748b" stroke-width="2"/>']:[];
  }).join('');
  const bodies=nodes.map(n=>{
    const image=images.get(n.id);const text=image?'':String(n.metadata?.content??n.metadata?.prompt??n.metadata?.mimeType??'');
    const lineChars=Math.max(8,Math.floor((n.width-28)/15));
    const lines=text.split('\n').flatMap(s=>{const chars=[...s];return Array.from({length:Math.max(1,Math.ceil(chars.length/lineChars))},(_,i)=>chars.slice(i*lineChars,(i+1)*lineChars).join(''));}).slice(0,Math.max(1,Math.floor((n.height-55)/20)));
    return '<g transform="translate('+n.position.x+','+n.position.y+')"><rect width="'+n.width+'" height="'+n.height+'" rx="8" fill="'+(n.type==='group'?'#eef2ff':'#ffffff')+'" stroke="#94a3b8"/><text x="14" y="26" font-weight="bold" font-size="16">'+esc(n.title||n.type)+'</text>'+(image?'<image href="'+image+'" x="10" y="36" width="'+Math.max(1,n.width-20)+'" height="'+Math.max(1,n.height-46)+'" preserveAspectRatio="xMidYMid meet"/>':lines.map((l,i)=>'<text x="14" y="'+(52+i*20)+'" font-size="14">'+esc(l)+'</text>').join(''))+'</g>';
  }).join('');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="'+minX+' '+minY+' '+rawWidth+' '+rawHeight+'"><rect x="'+minX+'" y="'+minY+'" width="'+rawWidth+'" height="'+rawHeight+'" fill="#f8fafc"/><g font-family="Microsoft YaHei,Noto Sans CJK SC,Arial,sans-serif" fill="#172033">'+edges+bodies+'</g></svg>';
  const bytes=extension==='.svg'?Buffer.from(svg):await sharp(Buffer.from(svg)).png().toBuffer();
  await writeOutputs([{path:output,bytes}],Boolean(input.overwrite));
  return {output,width,height,revision:state.revision,renderer:'builtin-document-content',nativeScreenshot:false,mediaEmbedded:images.size>0&&omittedMediaNodeIds.length===0,embeddedImages:images.size,omittedMediaNodeIds};
}
