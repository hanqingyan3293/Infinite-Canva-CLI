import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import path from 'node:path';
import {newDocument,executeCommand} from '../dist/index.js';

test('5000 nodes and 10000 edges have bounded pages and durable edit history',{timeout:20000},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-large-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));const file=path.join(directory,'scene.json');const doc=newDocument('Large canvas','large');
  doc.nodes=Array.from({length:5000},(_,i)=>({id:'n'+i,type:'text',title:'Node '+i,position:{x:i%100*400,y:Math.floor(i/100)*300},width:340,height:240,metadata:{content:'Content '+i+' '+'x'.repeat(300)}}));
  doc.connections=Array.from({length:10000},(_,i)=>({id:'e'+i,fromNodeId:'n'+Math.floor(i/2),toNodeId:'n'+((Math.floor(i/2)+(i%2?2:1))%5000)}));await writeFile(file,JSON.stringify(doc));const target={mode:'document',file};const start=performance.now();
  const overview=await executeCommand({command:'inspect',target});assert.equal(overview.ok,true);assert.equal(overview.data.nodes.length,200);assert.equal(overview.data.nodeCount,5000);assert.ok(overview.data.connections.length<=500);assert.ok(Buffer.byteLength(JSON.stringify(overview))<200000);
  const edges=await executeCommand({command:'edge.list',input:{offset:9500,limit:500},target});assert.equal(edges.data.connections.length,500);assert.equal(edges.data.total,10000);assert.equal(edges.data.nextOffset,null);
  const changed=await executeCommand({command:'node.move',input:{ids:'n0',dx:10},target,options:{requestId:'large-move',expectedRevision:overview.data.revision}});assert.equal(changed.ok,true,JSON.stringify(changed));
  const undo=await executeCommand({command:'history.undo',target});assert.equal(undo.ok,true,JSON.stringify(undo));const redo=await executeCommand({command:'history.redo',target});assert.equal(redo.ok,true);
  const milliseconds=Math.round(performance.now()-start);t.diagnostic(JSON.stringify({nodes:5000,edges:10000,milliseconds,rssMiB:Math.round(process.memoryUsage().rss/1048576),overviewBytes:Buffer.byteLength(JSON.stringify(overview))}));assert.ok(milliseconds<15000,'large document flow should finish within 15 seconds');
});
