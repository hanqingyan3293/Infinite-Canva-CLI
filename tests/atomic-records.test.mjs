import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rename,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {readDiskJson,writeDiskJson} from '../dist/adapters/storage-records.js';

test('atomic records tolerate Windows rename contention without destroying committed data',async t=>{
  const root=path.resolve(import.meta.dirname,'..'),directory=await mkdtemp(path.join(root,'.test-data/atomic-records-'));
  t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const entry=path.join(directory,'atomic.mjs');
  await build({entryPoints:[path.join(root,'src/core/atomic.ts')],outfile:entry,platform:'node',format:'esm',bundle:true});
  const {atomicReplace}=await import(pathToFileURL(entry).href);
  const file=path.join(directory,'record.json'),stage=path.join(directory,'stage.json');
  await writeFile(file,'old');await writeFile(stage,'new');let attempts=0;
  await atomicReplace(stage,file,async(...args)=>{if(++attempts<4)throw Object.assign(Error('busy'),{code:'EPERM'});await rename(...args);},'win32');
  assert.equal(attempts,4);assert.equal(await readFile(file,'utf8'),'new');
  await writeFile(stage,'uncommitted');attempts=0;
  await assert.rejects(atomicReplace(stage,file,async()=>{attempts++;throw Object.assign(Error('still locked'),{code:'EACCES'});},'win32'),{code:'EACCES'});
  assert.equal(attempts,10);assert.equal(await readFile(file,'utf8'),'new');assert.equal(await readFile(stage,'utf8'),'uncommitted');
  await writeDiskJson(file,{index:0,text:'并发记录'});let writing=true,reads=0;
  const reader=(async()=>{while(writing){const value=await readDiskJson(file);assert.equal(value.text,'并发记录');assert.ok(Number.isInteger(value.index));reads++;}})();
  try{for(let index=1;index<=80;index++)await writeDiskJson(file,{index,text:'并发记录'});}finally{writing=false;await reader;}
  assert.ok(reads>0);assert.equal((await readDiskJson(file)).index,80);assert.equal((await readdir(directory)).some(file=>file.endsWith('.tmp')),false);
});
