import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createDocumentFile, documentHost, editDocument, newDocument, executeCommand, openWorkspace, createProject, workspaceHost } from '../dist/index.js';
const root=path.resolve(import.meta.dirname,'..');
test('real CLI file roundtrip, extension preservation, atomic invalid batch, CAS and undo/redo',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'ic-canvas-中文 '));t.after(()=>rm(dir,{recursive:true,force:true}));const file=path.join(dir,'项目.json');
  const call=(args,ok=true)=>{const p=spawnSync(process.execPath,[path.join(root,'bin/ic-canvas.mjs'),'--document',file,'--json',...args],{cwd:dir,encoding:'utf8'});const v=JSON.parse(p.stdout);assert.equal(v.ok,ok,p.stderr||JSON.stringify(v));return v;};
  call(['project','create','--title','完整文本 😺']);
  const raw=JSON.parse(await readFile(file,'utf8'));raw.pluginUnknown={author:'kept'};await writeFile(file,JSON.stringify(raw));
  call(['node','add','--id','a','--text','第一行\n第二行']);call(['node','add','--id','b','--position','500,0']);
  call(['edge','add','a','b']);call(['group','create','a,b','--id','g']);
  const before=await readFile(file,'utf8');const revision=call(['inspect']).data.revision;
  const ops=path.join(dir,'ops.json');await writeFile(ops,JSON.stringify([{type:'move_nodes',items:[{id:'a',dx:12}]},{type:'delete_node',ids:['absent']} ]));
  const bad=call(['apply','--input',ops],false);assert.equal(bad.error.code,'NODE_NOT_FOUND');assert.equal(await readFile(file,'utf8'),before);
  const conflict=call(['--expected-revision','old','node','move','a','--dx','9'],false);assert.equal(conflict.error.code,'REVISION_CONFLICT');
  const changed=call(['--expected-revision',revision,'--request-id','edit-1','node','move','g','--dx','70']);
  assert.equal(call(['--request-id','edit-1','node','move','g','--dx','70']).data.replayed,true);
  call(['--request-id','edit-1','node','move','g','--dx','80'],false);
  call(['history','undo']);assert.deepEqual(JSON.parse(await readFile(file,'utf8')),JSON.parse(before));
  call(['history','redo']);assert.equal(call(['inspect']).data.revision,changed.data.revision);
  assert.deepEqual(JSON.parse(await readFile(file,'utf8')).pluginUnknown,{author:'kept'});
});
test('native workspace storage is independently writable and reopens with durable history',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'ic-workspace-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await openWorkspace(dir,true);await createProject(store,'独立项目','sample');const host=workspaceHost(store,'sample');
  await host.apply([{type:'add_node',id:'a',metadata:{content:'not a mock'}}]);await host.close();
  const next=workspaceHost(await openWorkspace(dir),'sample');assert.equal((await next.read()).document.nodes[0].metadata.content,'not a mock');await next.history('undo');assert.equal((await next.read()).document.nodes.length,0);await next.close();
});
test('dry-run does not change project bytes or create history',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'ic-dry-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=path.join(dir,'scene.json');await createDocumentFile(file,'dry');const original=await readFile(file);const host=documentHost(file);
  const result=await host.apply([{type:'add_node',id:'dry'}],{dryRun:true});assert.equal(result.saved,false);assert.deepEqual(await readFile(file),original);assert.equal((await host.history('list')).entries.length,0);
});
test('source operations keep unknown node extension fields across unrelated edits',()=>{
  const doc=newDocument('extension');doc.nodes=[{id:'n',type:'text',title:'n',position:{x:0,y:0},width:50,height:40,metadata:{content:'hello',pluginField:{id:1}},customNodeField:{kept:true}}];
  const next=editDocument(doc,[{type:'move_nodes',items:[{id:'n',dx:20}]}]);assert.deepEqual(next.nodes[0].customNodeField,{kept:true});assert.deepEqual(next.nodes[0].metadata.pluginField,{id:1});assert.equal(doc.nodes[0].position.x,0);
});

test('stdin operations preserve Chinese emoji quotes and line endings',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'ic-stdin-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100}));const file=path.join(dir,'scene.json');await createDocumentFile(file,'stdin');const text='中文 😺\r\n"引号"\n反斜杠 \\ 与换行';
  const output=spawnSync(process.execPath,[path.join(root,'bin/ic-canvas.mjs'),'--config',path.join(dir,'config.json'),'--document',file,'apply','--input','-'],{cwd:dir,encoding:'utf8',input:JSON.stringify([{type:'add_node',id:'stdin',metadata:{content:text}}])});assert.equal(output.status,0,output.stderr);assert.equal(JSON.parse(output.stdout).ok,true);assert.equal(JSON.parse(await readFile(file,'utf8')).nodes[0].metadata.content,text);
});

test('100-node batches are atomic and replay a saved receipt without repeating edits',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'ic-batch-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100}));const file=path.join(dir,'scene.json');await createDocumentFile(file,'Batch');const host=documentHost(file),before=await readFile(file);
  const operations=Array.from({length:100},(_,index)=>({type:'add_node',id:'n'+index,metadata:{content:'节点 '+index}}));
  const invalid=[...operations.slice(0,50),{type:'connect_nodes',fromNodeId:'n0',toNodeId:'missing'},...operations.slice(50)];
  await assert.rejects(host.apply(invalid,{requestId:'invalid-100'}),/NODE_NOT_FOUND/);assert.deepEqual(await readFile(file),before);assert.equal((await host.history('list')).entries.length,0);
  const saved=await host.apply(operations,{requestId:'valid-100'});assert.equal(saved.saved,true);assert.equal((await host.read()).document.nodes.length,100);
  assert.equal((await host.apply(operations,{requestId:'valid-100'})).replayed,true);assert.equal((await host.read()).document.nodes.length,100);
  await assert.rejects(host.apply(operations.slice(0,99),{requestId:'valid-100'}),{code:'REQUEST_CONFLICT'});await host.history('undo',{requestId:'undo-100'});assert.equal((await host.read()).document.nodes.length,0);
  const reopened=documentHost(file);assert.equal((await reopened.history('undo',{requestId:'undo-100'})).replayed,true);assert.equal((await reopened.read()).document.nodes.length,0);await assert.rejects(reopened.history('redo',{requestId:'undo-100'}),{code:'REQUEST_CONFLICT'});
});
