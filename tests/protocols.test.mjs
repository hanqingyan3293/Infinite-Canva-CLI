import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import {openWorkspaceSession} from '../dist/index.js';

function wave(){const b=Buffer.alloc(44+1600);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(1600,40);return b;}
test('every frozen built-in model protocol runs through HTTP/SSE and persists a typed result',{timeout:60000},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-protocols-'));const session=await openWorkspaceSession(path.join(directory,'workspace'),true);
  const png=await sharp({create:{width:32,height:24,channels:3,background:'red'}}).png().toBuffer();const wav=wave(),video=await readFile(new URL('./fixtures/red-96x64.mp4',import.meta.url));const requests=[];
  let origin;
  const server=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);const url=new URL(req.url,origin);const parts=url.pathname.split('/').filter(Boolean);const id=parts.shift();const endpoint='/'+parts.join('/');const body=Buffer.concat(chunks).toString();requests.push({id,method:req.method,endpoint,headers:req.headers,body});
    const json=value=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};const sse=events=>{res.writeHead(200,{'content-type':'text/event-stream'});res.end(events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''));};const asset=origin+'/'+id+'/asset.mp4';
    if(endpoint==='/asset.mp4'){res.writeHead(200,{'content-type':'video/mp4'});res.end(video);return;}
    if(endpoint==='/asset.png'){res.writeHead(200,{'content-type':'image/png'});res.end(png);return;}
    if(req.method==='GET'){
      if(id==='gemini-video'){json({done:true,response:{generateVideoResponse:{generatedSamples:[{video:{uri:asset}}]}}});return;}
      if(id==='seedance-video'){json({status:'succeeded',content:{video_url:asset}});return;}
      if(id==='wan-video'){json({output:{task_status:'SUCCEEDED',video_url:asset}});return;}
      if(id==='kling-video'){json({code:0,data:{task_status:'succeed',task_result:{videos:[{url:asset}]}}});return;}
      if(id==='vidu-video'){json({state:'success',creations:[{url:asset}]});return;}
      if(id==='hailuo-video'){json(endpoint.includes('/files/retrieve')?{base_resp:{status_code:0},file:{download_url:asset}}:{base_resp:{status_code:0},status:'Success',file_id:'file-1'});return;}
      if(id==='grok-video-generations'||id==='grok2api-video'){json({status:'done',video:{url:asset,respect_moderation:true}});return;}
      json({status:'completed',url:asset});return;
    }
    if(id==='openai-audio'){res.writeHead(200,{'content-type':'audio/wav'});res.end(wav);return;}
    if(id==='openai-chat-audio'){json({choices:[{finish_reason:'stop',message:{audio:{data:wav.toString('base64')}}}]});return;}
    if(id==='openai-text'){sse([{type:'response.output_text.delta',delta:'protocol '+id},{type:'response.completed',response:{status:'completed'}}]);return;}
    if(id==='openai-chat-text'||id==='agnes-text'){sse([{choices:[{delta:{content:'protocol '+id},finish_reason:null}]},{choices:[{delta:{},finish_reason:'stop'}]}]);return;}
    if(id==='anthropic-text'){sse([{type:'content_block_delta',delta:{type:'text_delta',text:'protocol '+id}},{type:'message_delta',delta:{stop_reason:'end_turn'}},{type:'message_stop'}]);return;}
    if(id==='gemini-text'){sse([{candidates:[{content:{parts:[{text:'protocol '+id}]},finishReason:'STOP'}]}]);return;}
    if(id==='gemini-image'){json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png.toString('base64')}}]}}]});return;}
    if(id==='openai-responses-image'){json({status:'completed',output:[{type:'image_generation_call',status:'completed',result:png.toString('base64')}]});return;}
    if(id==='openai-chat-image'){json({choices:[{finish_reason:'stop',message:{images:[{type:'image_url',image_url:{url:origin+'/'+id+'/asset.png'}}]}}]});return;}
    if(id==='grok-image'){json({data:[{url:origin+'/'+id+'/asset.png'}]});return;}
    if(id==='openai-image'||id==='agnes-image'){json({data:[{b64_json:png.toString('base64')}]});return;}
    if(id==='openai-video'||id==='openai-multimodal-video'){json({id:'job-1'});return;}
    if(id==='gemini-video'){json({name:'operations/job-1'});return;}
    json({id:'job-1',name:'operations/job-1',request_id:'job-1',task_id:'job-1',video_id:'job-1',output:{task_id:'job-1'},code:0,data:{task_id:'job-1'},base_resp:{status_code:0}});
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));origin='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{await session.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const call=async(command,input={},options)=>{const result=await session.execute({command,input,projectId:'scene',options});assert.equal(result.ok,true,JSON.stringify(result));return result.data;};
  await call('project.create',{id:'scene',title:'All protocols'});const protocols=await call('model.protocols');assert.ok(protocols.length>20);
  const channels=protocols.map(p=>({id:p.id,name:p.id,baseUrl:origin+'/'+p.id+'/v1',groups:[{id:p.id,name:p.id,apiKey:'fixture-key',models:[{name:p.id,capability:p.capability,scriptId:p.id}]}]}));const config=path.join(directory,'channels.json');await writeFile(config,JSON.stringify(channels));await call('channel.import',{input:config});
  const evidence=[];
  for(const protocol of protocols){
    await call('node.add',{id:protocol.id,type:protocol.capability,metadata:{model:protocol.id+'::'+protocol.id,prompt:'hello',audioFormat:'wav'}});
    await call('generate.run',{id:protocol.id},{requestId:'protocol-'+protocol.id});const completed=await call('task.wait',{id:'protocol-'+protocol.id,timeout:15});
    assert.equal(completed.task.status,'completed',JSON.stringify({protocol:protocol.id,...completed}));assert.equal(completed.binding.resultApplied,true,JSON.stringify({protocol:protocol.id,...completed}));
    const calls=requests.filter(r=>r.id===protocol.id);assert.ok(calls.length>0,protocol.id);const submission=calls.find(r=>r.method==='POST');assert.ok(submission,protocol.id);
    assert.ok(submission.headers.authorization==='Bearer fixture-key'||submission.headers.authorization==='Token fixture-key'||submission.headers['x-api-key']==='fixture-key'||submission.headers['x-goog-api-key']==='fixture-key',protocol.id+' auth missing');
    evidence.push({id:protocol.id,capability:protocol.capability,requests:calls.map(c=>({method:c.method,endpoint:c.endpoint})),resultApplied:true});
  }
  t.diagnostic(JSON.stringify({source:'local HTTP/SSE fixtures',protocols:evidence.length,ids:evidence.map(e=>e.id)}));
});
