import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {executeCommand} from '../dist/index.js';

test('group copy and templates preserve membership, unknown fields, references and request replay',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-templates-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));const target={mode:'document',file:path.join(directory,'canvas.json')};
  const call=async(command,input={},options)=>{const result=await executeCommand({command,input,target,options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  await call('project.create',{title:'Templates'});await call('node.add',{id:'a',text:'Hello $'+'{name}',metadata:{custom:{keep:true}}});await call('node.add',{id:'b',text:'Second'});await call('edge.add',{id:'link',from:'a',to:'b'});await call('group.create',{id:'group',ids:'a,b'});
  const copied=await call('node.duplicate',{ids:'group'},{requestId:'duplicate-group'});assert.equal(copied.changes.createdNodeIds.length,3);assert.equal(copied.changes.addedConnections.length,1);assert.equal((await call('node.duplicate',{ids:'group'},{requestId:'duplicate-group'})).replayed,true);
  const afterCopy=await call('project.get');const copies=afterCopy.document.nodes.filter(n=>copied.changes.createdNodeIds.includes(n.id));const group=copies.find(n=>n.type==='group');assert.equal(copies.filter(n=>n.metadata?.groupId===group.id).length,2);assert.deepEqual(copies.find(n=>n.metadata?.content?.startsWith('Hello')).metadata.custom,{keep:true});
  const template=path.join(directory,'fragment.json');await call('template.capture',{ids:'a,b,group',output:template});const applied=await call('template.apply',{input:template,params:{name:'世界'},x:1200},{requestId:'template-once'});assert.equal(applied.changes.createdNodeIds.length,3);assert.equal((await call('template.apply',{input:template,params:{name:'世界'},x:1200},{requestId:'template-once'})).replayed,true);
  assert.ok((await call('project.get')).document.nodes.some(n=>n.metadata?.content==='Hello 世界'));
  await call('node.resize',{id:'a',height:480});const node=(await call('project.get')).document.nodes.find(n=>n.id==='a');assert.equal(node.width,680);assert.equal(node.height,480);
  const before=(await call('project.get')).revision;const undoPreview=await call('history.undo',{}, {dryRun:true});assert.equal(undoPreview.saved,false);assert.equal((await call('project.get')).revision,before);
  const invalid=await executeCommand({command:'project.export',input:{output:target.file},target});assert.equal(invalid.error.code,'OUTPUT_CONFLICT');
  await call('node.update',{id:'a',metadata:{status:'loading',icCanvasTaskIds:['old-task'],tasks:[{taskId:'old-task',projectId:'old-project',nodeId:'a',sourceId:'old-source'}]}});
  const groupTemplate=path.join(directory,'group.json');await call('template.capture',{ids:'group',output:groupTemplate});const captured=JSON.parse(await readFile(groupTemplate,'utf8')).document;assert.equal(captured.nodes.length,3);assert.equal(captured.nodes.find(n=>n.id==='a').metadata.tasks,undefined);assert.equal(captured.nodes.find(n=>n.id==='a').metadata.icCanvasTaskIds,undefined);
  const singleTemplate=path.join(directory,'single.json');await call('template.capture',{ids:'a',output:singleTemplate});const single=JSON.parse(await readFile(singleTemplate,'utf8')).document;assert.equal(single.nodes[0].metadata.groupId,undefined);assert.equal(single.nodes[0].metadata.status,'idle');
  const detached=await call('template.apply',{input:singleTemplate,params:{name:'Detached'}});const detachedNode=(await call('project.get')).document.nodes.find(n=>n.id===detached.changes.createdNodeIds[0]);assert.equal(detachedNode.metadata.content,'Hello Detached');assert.equal(detachedNode.metadata.tasks,undefined);assert.equal(detachedNode.metadata.icCanvasTaskIds,undefined);
});
