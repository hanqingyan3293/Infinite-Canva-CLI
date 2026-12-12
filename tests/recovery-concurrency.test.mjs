import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import os from 'node:os';
import {openWorkspaceSession,openWorkspace,workspaceHost,createProject} from '../dist/index.js';

test('remote video identity resumes after workspace close without a second provider submission',{timeout:20000},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-recovery-'));const workspace=path.join(directory,'workspace');let session=await openWorkspaceSession(workspace,true);let complete=false,submissions=0;const video=await readFile(new URL('./fixtures/red-96x64.mp4',import.meta.url));
  let origin;const server=createServer(async(req,res)=>{for await(const _ of req){}const json=value=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};if(req.method==='POST'&&req.url==='/v1/videos'){submissions++;json({id:'stable-remote-job'});}else if(req.url==='/v1/videos/stable-remote-job')json(complete?{status:'completed',url:origin+'/result.mp4'}:{status:'in_progress'});else if(req.url==='/result.mp4'){res.writeHead(200,{'content-type':'video/mp4'});res.end(video);}else{res.writeHead(404);res.end();}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await session.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const call=async(command,input={},options)=>{const result=await session.execute({command,input,projectId:'scene',options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  await call('project.create',{id:'scene'});const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify([{id:'fixture',name:'Fixture',baseUrl:origin+'/v1',groups:[{id:'g',name:'g',apiKey:'fixture',models:[{name:'movie',capability:'video',scriptId:'openai-video'}]}]}]));await call('channel.import',{input:config});await call('node.add',{id:'movie',type:'video',metadata:{model:'g::movie',prompt:'stable'}});
  await call('generate.run',{id:'movie'},{requestId:'resume-once'});
  let remote;for(let i=0;i<100;i++){try{remote=JSON.parse(await readFile(path.join(workspace,'private/task/resume-once.json'),'utf8')).value.remote;}catch{}if(remote?.upstreamId)break;await delay(20);}
  assert.equal(remote?.upstreamId,'stable-remote-job');assert.match(remote.channelFingerprint,/^[a-f0-9]{64}$/);await session.close();complete=true;session=await openWorkspaceSession(workspace);
  const completed=await call('task.wait',{id:'resume-once',timeout:10});assert.equal(completed.task.status,'completed');assert.equal(completed.binding.resultApplied,true);assert.equal(submissions,1);
  assert.equal((await call('generate.run',{id:'movie'},{requestId:'resume-once'})).replayed,true);assert.equal(submissions,1);
});

test('native workspace lock and concurrent revision checks prevent lost updates',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-lock-'));const storage=await openWorkspace(directory,true);t.after(async()=>{await storage.close();await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});await createProject(storage,'CAS','scene');const first=workspaceHost(storage,'scene'),second=workspaceHost(storage,'scene');
  await assert.rejects(openWorkspace(directory),error=>error.code==='WORKSPACE_LOCKED');
  const revision=(await first.read()).revision;const results=await Promise.allSettled([first.apply([{type:'add_node',id:'a'}],{expectedRevision:revision}),second.apply([{type:'add_node',id:'b'}],{expectedRevision:revision})]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.code,'REVISION_CONFLICT');assert.equal((await first.read()).document.nodes.length,1);
});
