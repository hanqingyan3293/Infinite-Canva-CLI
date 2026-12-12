import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';

const exec=promisify(execFile);
const cli=path.resolve(import.meta.dirname,'../bin/ic-canvas.mjs');

test('control output envelopes, isolated connections and native tool JSON schemas',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-contracts-中文 '));
  const config=path.join(directory,'config.json');
  t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const run=async(...args)=>{
    const result=await exec(process.execPath,[cli,'--config',config,'--json',...args],{cwd:directory,timeout:10000});
    return JSON.parse(result.stdout);
  };
  const doctor=await run('doctor');assert.equal(doctor.ok,true);assert.equal(doctor.command,'doctor');assert.equal(doctor.mode,'control');assert.equal(doctor.target,null);
  const discover=await run('discover');assert.equal(discover.ok,true);assert.equal(discover.command,'discover');assert.ok(discover.data.modes.some(x=>x.mode==='live'&&x.status==='native-bridge-verified'));
  for(const entry of discover.data.cli)assert.ok(discover.data.catalog.some(c=>c.command===entry.command),'missing shared schema: '+entry.command);
  const moveSchema=await run('schema','node.move');assert.equal(moveSchema.data.input.additionalProperties,false);assert.equal(moveSchema.data.input.properties.dx.type,'number');assert.ok(moveSchema.data.input.required.includes('ids'));
  const taskSchema=await run('schema','task.wait');assert.equal(taskSchema.data.input.properties.timeout.minimum,0);assert.equal(taskSchema.data.input.properties.timeout.maximum,86400);
  const schema=await run('schema','canvas_get_state');assert.equal(schema.ok,true);assert.equal(schema.data.input.type,'object');assert.equal(schema.data.input.properties.offset.minimum,0);assert.ok(!schema.data.input.required?.includes('offset'));
  const operationSchema=await run('schema','canvas_apply_ops');assert.equal(operationSchema.data.input.properties.ops.items.oneOf.length,12);
  const toolList=await run('schema');assert.ok(toolList.data.tools.some(x=>x.name==='canvas_apply_ops'));
  const added=await run('connect','add','local','--url','http://127.0.0.1:8188/path');assert.equal(added.data.url,'http://127.0.0.1:8188');
  const listed=await run('connect','list');assert.equal(listed.data.local.url,'http://127.0.0.1:8188');
  let failure;try{await exec(process.execPath,[cli,'--config',config,'--json','schema','missing_tool'],{cwd:directory,timeout:10000});}catch(error){failure=error;}
  assert.ok(failure);const rejected=JSON.parse(failure.stdout);assert.equal(rejected.ok,false);assert.equal(rejected.error.code,'SCHEMA_NOT_FOUND');
});
