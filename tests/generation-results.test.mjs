import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import sharp from 'sharp';
import {openWorkspaceSession} from '../dist/index.js';

test('group references retain media order and partial image downloads survive cold reopen',{timeout:20000},async t=>{
  const root=path.resolve(import.meta.dirname,'..'),directory=await mkdtemp(path.join(root,'.test-data/generation-results-')),workspace=path.join(directory,'workspace');let session=await openWorkspaceSession(workspace,true);
  const first=await sharp({create:{width:32,height:24,channels:3,background:'red'}}).png().toBuffer(),last=await sharp({create:{width:32,height:24,channels:3,background:'blue'}}).png().toBuffer();let origin,submissions=0,submission;
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    if(req.method!=='POST'){res.writeHead(404);res.end();return;}
    submissions++;assert.equal(req.url,'/v1/images/edits');submission=await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData();
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:[{b64_json:first.toString('base64')},{url:origin+'/missing.png'},{b64_json:last.toString('base64')},{b64_json:Buffer.from('not really a PNG').toString('base64')}]}));
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await session.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const call=async(command,input={},options)=>{const result=await session.execute({command,input,projectId:'scene',options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  await call('project.create',{id:'scene'});const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify([{id:'c',name:'fixture',baseUrl:origin+'/v1',groups:[{id:'g',name:'fixture',apiKey:'fixture',models:[{name:'image',capability:'image',scriptId:'openai-image'}]}]}]));await call('channel.import',{input:config});
  for(const [id,bytes]of [['a',first],['b',last]]){const file=path.join(directory,id+'.png');await writeFile(file,bytes);const asset=await call('asset.import',{id,file});await call('node.add',{id,type:'image',metadata:{storageKey:asset.data.storageKey}});}
  await call('node.add',{id:'words',text:'组内文字'});await call('group.create',{ids:['a','words','b'],id:'references'});
  await call('node.add',{id:'result',type:'image',metadata:{model:'g::image',prompt:'末尾提示',count:4}});await call('edge.add',{from:'references',to:'result'});await call('edge.add',{from:'a',to:'result'});
  await call('generate.run',{id:'result'},{requestId:'partial-once'});const done=await call('task.wait',{id:'partial-once',timeout:10});assert.equal(done.task.status,'completed',JSON.stringify(done));assert.equal(done.task.partial,true);assert.equal(done.binding.resultApplied,true);
  assert.deepEqual(done.task.outcomes.map(item=>[item.index,item.status]),[[0,'success'],[1,'failed'],[2,'success'],[3,'failed']]);assert.deepEqual(done.binding.inputs.referenceNodeIds,['a','b','words']);assert.equal(done.binding.inputs.images.length,2);
  assert.equal(submission.get('prompt').replaceAll('\r\n','\n'),'组内文字\n\n末尾提示');assert.equal(submission.get('n'),'4');const references=submission.getAll('image[]');assert.equal(references.length,2);assert.deepEqual(Buffer.from(await references[0].arrayBuffer()),first);assert.deepEqual(Buffer.from(await references[1].arrayBuffer()),last);
  const node=(await call('project.get')).document.nodes.find(n=>n.id==='result');assert.deepEqual(node.metadata.images.map(image=>image.status),['success','error','success','error']);assert.equal(node.metadata.images[2].id,'partial-once_2');assert.equal(node.metadata.images[1].errorDetails,'MODEL_RESULT_MISSING');assert.equal(node.metadata.images[3].errorDetails,'MEDIA_INVALID');
  const output=path.join(directory,'export.png');const exported=await call('task.export',{id:'partial-once',output});assert.equal(exported.partial,true);assert.equal(exported.files.length,2);assert.deepEqual(await readFile(exported.files[0].path),first);assert.deepEqual(await readFile(exported.files[1].path),last);
  await session.close();session=await openWorkspaceSession(workspace);assert.equal((await call('task.results',{id:'partial-once'})).task.partial,true);assert.equal((await call('generate.run',{id:'result'},{requestId:'partial-once'})).replayed,true);assert.equal(submissions,1);
});

test('a provider submission with a lost response is never blindly repeated',{timeout:15000},async t=>{
  const directory=await mkdtemp(path.join(path.resolve(import.meta.dirname,'..'),'.test-data/lost-receipt-')),workspace=path.join(directory,'workspace');let session=await openWorkspaceSession(workspace,true),submissions=0;
  const server=createServer(async(req,res)=>{for await(const _ of req){}submissions++;req.socket.destroy();});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await session.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const call=async(command,input={},options)=>{const result=await session.execute({command,input,projectId:'scene',options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  await call('project.create',{id:'scene'});const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify([{id:'c',name:'fixture',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',groups:[{id:'g',name:'fixture',apiKey:'fixture',models:[{name:'video',capability:'video',scriptId:'openai-video'}]}]}]));await call('channel.import',{input:config});await call('node.add',{id:'video',type:'video',metadata:{model:'g::video',prompt:'lost receipt'}});
  await call('generate.run',{id:'video'},{requestId:'lost-once'});assert.equal((await call('task.wait',{id:'lost-once',timeout:10})).task.status,'failed');
  await session.close();session=await openWorkspaceSession(workspace);assert.equal((await call('generate.run',{id:'video'},{requestId:'lost-once'})).replayed,true);const resume=await session.execute({command:'task.resume',input:{id:'lost-once'},projectId:'scene'});assert.equal(resume.error.code,'TASK_NOT_RESUMABLE');assert.equal(submissions,1);
});

test('mixed group references send actual image video and audio bytes to the multimodal protocol',{timeout:15000},async t=>{
  const root=path.resolve(import.meta.dirname,'..'),directory=await mkdtemp(path.join(root,'.test-data/mixed-references-')),workspace=path.join(directory,'workspace'),session=await openWorkspaceSession(workspace,true);
  const image=await sharp({create:{width:32,height:24,channels:3,background:'red'}}).png().toBuffer(),video=await readFile(new URL('./fixtures/red-96x64.mp4',import.meta.url)),audio=Buffer.alloc(44+160);audio.write('RIFF');audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(8000,24);audio.writeUInt32LE(16000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(160,40);let origin,form,submissions=0;
  const server=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);if(req.url==='/result.mp4'){res.writeHead(200,{'content-type':'video/mp4'});res.end(video);return;}res.writeHead(200,{'content-type':'application/json'});if(req.method==='POST'){submissions++;form=await new Response(Buffer.concat(chunks),{headers:{'content-type':req.headers['content-type']}}).formData();res.end(JSON.stringify({id:'mixed-job'}));}else res.end(JSON.stringify({status:'completed',url:origin+'/result.mp4'}));});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await session.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const call=async(command,input={},options)=>{const result=await session.execute({command,input,projectId:'scene',options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};await call('project.create',{id:'scene'});
  const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify([{id:'c',name:'fixture',baseUrl:origin+'/v1',groups:[{id:'g',name:'g',apiKey:'fixture',models:[{name:'video',capability:'video',scriptId:'openai-multimodal-video'}]}]}]));await call('channel.import',{input:config});
  for(const [id,bytes,ext]of [['image',image,'png'],['video',video,'mp4'],['audio',audio,'wav']]){const file=path.join(directory,id+'.'+ext);await writeFile(file,bytes);const asset=await call('asset.import',{id,file});await call('node.add',{id,type:id,metadata:{storageKey:asset.data.storageKey}});}
  await call('group.create',{ids:['image','video','audio'],id:'inputs'});await call('node.add',{id:'result',type:'video',metadata:{model:'g::video',prompt:'mixed',videoMode:'references'}});await call('edge.add',{from:'inputs',to:'result'});await call('generate.run',{id:'result'},{requestId:'mixed-once'});
  const done=await call('task.wait',{id:'mixed-once',timeout:10});assert.equal(done.task.status,'completed');assert.equal(done.binding.resultApplied,true);for(const key of ['images','videos','audios'])assert.equal(done.binding.inputs[key].length,1);
  for(const [field,bytes]of [['image[]',image],['video[]',video],['audio[]',audio]])assert.deepEqual(Buffer.from(await form.get(field).arrayBuffer()),bytes);assert.equal(submissions,1);
});
