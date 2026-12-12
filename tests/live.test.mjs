import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { executeCommand } from '../dist/index.js';

test('live stock tools require an explicit client/project and report an absent custom bridge honestly',async t=>{
  let received;
  const binding='e91f87a4-35e8-4a6d-a090-d418aa6252be';const descriptor={name:'plugin_read_fixture_snapshot',description:'fixture snapshot',binding,readOnly:true,inputSchema:{type:'object'},outputSchema:{type:'object'}};
  const server=createServer(async(req,res)=>{
    if(req.url==='/health'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true}));return;}
    if(req.url==='/ic-canvas/v1/capabilities'){res.writeHead(404,{'content-type':'text/plain'});res.end('not found');return;}
    if(req.url==='/api/tools/list'){const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString());assert.equal(body.clientId,'client-A');assert.equal(body.projectId,'project-B');res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({result:[descriptor]}));return;}
    if(req.url==='/api/tools'){const chunks=[];for await(const chunk of req)chunks.push(chunk);received=JSON.parse(Buffer.concat(chunks).toString('utf8'));res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({ok:true,result:{accepted:true,name:received.name,input:received.input}}));return;}
    res.writeHead(404);res.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;const target={mode:'live',url,clientId:'client-A',projectId:'project-B'};
  const check=await executeCommand({command:'connection.check',target});assert.equal(check.ok,true);assert.deepEqual(check.data.capabilities,{bridge:false,stockTools:true});
  const call=await executeCommand({command:'tool.call',input:{name:'canvas_get_state',args:{keyword:'forest'}},target});assert.equal(call.ok,true);assert.deepEqual(received,{name:'canvas_get_state',input:{keyword:'forest'},clientId:'client-A',projectId:'project-B'});assert.equal(call.data.accepted,true);
  const tools=await executeCommand({command:'plugin.tools',input:{id:'fixture'},target});assert.equal(tools.ok,true);assert.deepEqual(tools.data,[descriptor]);
  const pluginCall=await executeCommand({command:'plugin.call',input:{name:descriptor.name,binding,args:{sample:true}},target});assert.equal(pluginCall.ok,true);assert.deepEqual(received.input,{binding,input:{sample:true}});
  const rejected=await executeCommand({command:'connection.check',target:{mode:'live',url:'https://example.com',clientId:'client-A',projectId:'project-B'}});assert.equal(rejected.ok,false);assert.equal(rejected.error.code,'CONNECTION_INVALID');
});

test('live render reads actual native asset bytes and rejects a disconnected target',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-live-media-'));let connected=true;
  const png=await sharp({create:{width:64,height:32,channels:3,background:'#ff0000'}}).png().toBuffer();
  const tool={name:'plugin_read_ic-cli-bridge_read',description:'native read',binding:'c6c41871-e360-4bec-acdb-2d4dbe64cc18',readOnly:true,inputSchema:{type:'object'},outputSchema:{type:'object'}};
  const document={schemaVersion:1,id:'scene',title:'Live media',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),nodes:[{id:'image',type:'image',title:'Red source',position:{x:0,y:0},width:340,height:170,metadata:{storageKey:'red-source'}}],connections:[]};
  const state={document,revision:'native-revision',selectedNodeIds:[],viewport:{x:0,y:0,k:1}};
  const server=createServer(async(req,res)=>{
    const json=body=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body));};
    if(req.url==='/ic-canvas/v1/capabilities')return json({bridge:true,transport:'native-plugin-tools',clients:connected?[{clientId:'browser',projectId:'scene'}]:[]});
    if(req.url==='/api/tools/list'){for await(const _ of req){}return json({result:[tool]});}
    if(req.url==='/api/tools'){for await(const _ of req){}return json({result:{ok:true,data:state}});}
    if(req.url==='/api/assets/images/red-source'){res.writeHead(200,{'content-type':'image/png'});res.end(png);return;}
    res.writeHead(404);res.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const target={mode:'live',url:'http://127.0.0.1:'+server.address().port,clientId:'browser',projectId:'scene'},output=path.join(directory,'live.png');
  const rendered=await executeCommand({command:'render',input:{output},target});assert.equal(rendered.ok,true,JSON.stringify(rendered));assert.equal(rendered.data.embeddedImages,1);assert.equal(rendered.data.nativeScreenshot,false);
  const pixels=await sharp(await readFile(output)).raw().toBuffer({resolveWithObject:true});let red=0;for(let i=0;i<pixels.data.length;i+=pixels.info.channels)if(pixels.data[i]>200&&pixels.data[i+1]<50&&pixels.data[i+2]<50)red++;assert.ok(red>500);
  const wrongFormat=await executeCommand({command:'project.export',input:{output:path.join(directory,'fake.zip')},target});assert.equal(wrongFormat.error.code,'FORMAT_UNSUPPORTED');
  connected=false;const lost=await executeCommand({command:'render',input:{output:path.join(directory,'lost.png')},target});assert.equal(lost.error.code,'CANVAS_DISCONNECTED');
});
