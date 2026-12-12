import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,lstat} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {unzipSync,strFromU8} from 'fflate';
import {openWorkspaceSession} from '../dist/index.js';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function wave(){const samples=8000;const buffer=Buffer.alloc(44+samples*2);buffer.write('RIFF');buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);buffer.writeUInt32LE(16,16);buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(8000,24);buffer.writeUInt32LE(16000,28);buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(samples*2,40);for(let i=0;i<samples;i++)buffer.writeInt16LE(Math.round(5000*Math.sin(i*Math.PI*440/4000)),44+i*2);return buffer;}

test('real audio/video protocol results, media imports, archive/original exports and backup cold reopen',{timeout:30000},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-media-中文 '));const workspace=path.join(directory,'workspace');const restored=path.join(directory,'restored');let session=await openWorkspaceSession(workspace,true);let second;
  const wav=wave(),video=await readFile(new URL('./fixtures/red-96x64.mp4',import.meta.url));const png=await sharp({create:{width:96,height:64,channels:3,background:'#ff0000'}}).png().toBuffer();let audioCalls=0,videoCalls=0;
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    if(req.url==='/v1/audio/speech'){audioCalls++;assert.equal(req.headers.authorization,'Bearer fixture-key');const body=JSON.parse(Buffer.concat(chunks).toString());assert.equal(body.response_format,'wav');res.writeHead(200,{'content-type':'audio/wav'});res.end(wav);}
    else if(req.url==='/v1/videos'&&req.method==='POST'){videoCalls++;res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({id:'job-1'}));}
    else if(req.url==='/v1/videos/job-1'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({status:'completed',url:'http://127.0.0.1:'+server.address().port+'/result.mp4'}));}
    else if(req.url==='/result.mp4'){res.writeHead(200,{'content-type':'video/mp4'});res.end(video);}
    else if(req.url==='/image.png'){res.writeHead(200,{'content-type':'image/png'});res.end(png);}
    else{res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await session.close();await second?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const call=async(command,input={},projectId='scene')=>{const result=await session.execute({command,input,projectId});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  await call('project.create',{id:'scene',title:'音视频往返'});
  const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify([{id:'local',name:'Fixture',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',groups:[{id:'g',name:'fixture',apiKey:'fixture-key',models:[{name:'voice',capability:'audio',scriptId:'openai-audio'},{name:'movie',capability:'video',scriptId:'openai-video'}]}]}]));await call('channel.import',{input:config});
  for(const [kind,model]of [['audio','voice'],['video','movie']]){
    await call('node.add',{id:kind,type:kind,metadata:{model:'g::'+model,prompt:'hello',audioFormat:'wav'}});
    await session.execute({command:'generate.run',projectId:'scene',input:{id:kind},options:{requestId:kind+'-once'}}).then(result=>assert.equal(result.ok,true,JSON.stringify(result)));
    const completed=await call('task.wait',{id:kind+'-once',timeout:10});assert.equal(completed.task.status,'completed',JSON.stringify(completed));assert.equal(completed.binding.resultApplied,true,JSON.stringify(completed));
    const output=path.join(directory,'result.'+(kind==='audio'?'wav':'mp4'));await call('task.export',{id:kind+'-once',output});assert.equal(hash(await readFile(output)),hash(kind==='audio'?wav:video));
  }
  assert.equal(audioCalls,1);assert.equal(videoCalls,1);
  const audioFile=path.join(directory,'audio.wav');await writeFile(audioFile,wav);const importedAudio=await call('asset.import',{file:audioFile,id:'audio-asset'});assert.equal(importedAudio.kind,'audio');assert.equal(importedAudio.metadata.durationMs,1000);
  const videoFile=path.join(directory,'video.mp4');await writeFile(videoFile,video);const importedVideo=await call('asset.import',{file:videoFile,id:'video-asset'});assert.equal(importedVideo.data.width,96);assert.equal(importedVideo.data.height,64);assert.equal(importedVideo.metadata.durationMs,500);
  const textFile=path.join(directory,'prompt.txt');await writeFile(textFile,'原文 😺\n"引号"');assert.equal((await call('asset.import',{textFile,id:'text-asset'})).data.content,'原文 😺\n"引号"');
  const image=await call('asset.import',{sourceUrl:'http://127.0.0.1:'+server.address().port+'/image.png',id:'image-asset'});await call('asset.insert',{id:image.id});
  const original=await call('project.get');const imageNode=original.document.nodes.find(n=>n.metadata?.storageKey===image.data.storageKey);
  const preview=path.join(directory,'preview.png');const rendered=await call('render',{output:preview,ids:imageNode.id});assert.equal(rendered.embeddedImages,1);assert.equal(rendered.mediaEmbedded,true);const pixels=await sharp(preview).raw().toBuffer({resolveWithObject:true});let red=0;for(let i=0;i<pixels.data.length;i+=pixels.info.channels)if(pixels.data[i]>200&&pixels.data[i+1]<50&&pixels.data[i+2]<50)red++;assert.ok(red>500,'render must include the actual red image');
  const resourceZip=path.join(directory,'nodes.zip');await call('node.export',{ids:imageNode.id,output:resourceZip});const resources=unzipSync(await readFile(resourceZip));assert.equal(hash(resources['media/0.png']),hash(png));
  const archive=path.join(directory,'project.zip');await call('project.export',{output:archive});await call('project.import',{input:archive,id:'imported'});assert.equal((await call('project.get',{},'imported')).document.nodes.length,original.document.nodes.length);
  const backup=path.join(directory,'backup.zip');await call('workspace.backup',{output:backup});const backupZip=unzipSync(await readFile(backup));assert.equal(JSON.parse(strFromU8(backupZip['ic-backup.json'])).secretsIncluded,true);
  await call('workspace.restore',{input:backup,output:restored});second=await openWorkspaceSession(restored);const read=await second.execute({command:'project.get',projectId:'scene'});assert.equal(read.ok,true);assert.equal(read.data.document.nodes.length,original.document.nodes.length);
  const refusal=await session.execute({command:'workspace.restore',input:{input:backup,output:restored}});assert.equal(refusal.error.code,'OUTPUT_EXISTS');
  assert.equal((await call('workspace.check')).ok,true);await lstat(restored);
});
