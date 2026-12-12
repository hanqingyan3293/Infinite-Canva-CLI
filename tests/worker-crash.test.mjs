import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import os from 'node:os';
import {executeCommand} from '../dist/index.js';

const exec=promisify(execFile);
test('a killed owned worker resumes its durable remote job without a second provider submission',{timeout:90000},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-crash-中文 '));const workspace=path.join(directory,'workspace');let done=false,submissions=0,origin;
  const video=await readFile(new URL('./fixtures/red-96x64.mp4',import.meta.url));
  const server=createServer(async(req,res)=>{for await(const _ of req){}const json=value=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};
    if(req.method==='POST'&&req.url==='/v1/videos'){submissions++;return json({id:'owned-crash-remote-id'});}
    if(req.url==='/v1/videos/owned-crash-remote-id')return json(done?{status:'completed',url:origin+'/result.mp4'}:{status:'in_progress'});
    if(req.url==='/result.mp4'){res.writeHead(200,{'content-type':'video/mp4'});res.end(video);return;}res.writeHead(404);res.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  const target={mode:'workspace',workspace,projectId:'scene'};
  const call=async(command,input={},options)=>{const result=await executeCommand({command,input,target,options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  t.after(async()=>{await executeCommand({command:'worker.stop',target});server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  await call('project.create',{id:'scene'});const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify([{id:'local',name:'Fixture',baseUrl:origin+'/v1',groups:[{id:'g',name:'Fixture',apiKey:'fixture-key',models:[{name:'movie',capability:'video',scriptId:'openai-video'}]}]}]));
  await call('channel.import',{input:config});await call('node.add',{id:'movie',type:'video',metadata:{model:'g::movie',prompt:'resume'}});await call('generate.run',{id:'movie'},{requestId:'crash-once'});
  const taskFile=path.join(workspace,'private/task/crash-once.json');let remote;
  for(let i=0;i<150;i++){try{remote=JSON.parse(await readFile(taskFile,'utf8')).value.remote;}catch{}if(remote?.upstreamId)break;await delay(20);}
  assert.equal(remote?.upstreamId,'owned-crash-remote-id');const info=JSON.parse(await readFile(path.join(workspace,'private/ic-canvas/worker.json'),'utf8'));assert.equal(info.workspace,path.resolve(workspace));
  if(process.platform==='win32'){
    const query='$p=Get-CimInstance Win32_Process -Filter "ProcessId='+info.pid+'";if($p){[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p.CommandLine))}';
    const inspected=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',query],{windowsHide:true,timeout:10000});const command=Buffer.from(inspected.stdout.trim(),'base64').toString('utf8');
    assert.ok(command.includes(workspace)&&command.includes('worker.js'),'verify PID ownership before forced termination');
    await exec('taskkill.exe',['/PID',String(info.pid),'/F'],{windowsHide:true,timeout:10000});
  }else{const command=await readFile('/proc/'+info.pid+'/cmdline','utf8');assert.ok(command.includes(workspace)&&command.includes('worker.js'));process.kill(info.pid,'SIGKILL');}
  done=true;const completed=await call('task.wait',{id:'crash-once',timeout:15});assert.equal(completed.task.status,'completed');assert.equal(completed.binding.resultApplied,true);assert.equal(submissions,1);
  assert.equal((await call('generate.run',{id:'movie'},{requestId:'crash-once'})).replayed,true);assert.equal(submissions,1);
});
