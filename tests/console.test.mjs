import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import os from 'node:os';
const exec=promisify(execFile);const cli=path.resolve(import.meta.dirname,'../bin/ic-canvas.mjs');

test('REPL consumes sequential JSON lines, preserves target and recovers after an invalid command',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-repl-中文 '));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const document=path.join(directory,'scene.json');const child=spawn(process.execPath,[cli,'--document',document,'repl'],{cwd:directory,windowsHide:true});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code));});
  child.stdin.end(['project.create '+JSON.stringify({title:'REPL canvas'}),'node.add '+JSON.stringify({id:'n',text:'中文\nsecond'}),'missing.command','project.get','.history','.exit',''].join('\n'));
  assert.equal(await exited,0,stderr);const lines=stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line));assert.equal(lines.length,5);assert.equal(lines[0].ok,true);assert.equal(lines[2].error.code,'UNKNOWN_COMMAND');assert.equal(lines[3].data.document.nodes[0].metadata.content,'中文\nsecond');assert.equal(lines[4].entries.length,4);assert.equal(lines[4].entries.some(e=>'input'in e),false);
});

test('context never leaks a project ID into another workspace and unknown connections cannot fall back',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-target-'));t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));const config=path.join(directory,'config.json');
  const run=async(args)=>{try{const r=await exec(process.execPath,[cli,'--config',config,'--json',...args],{cwd:directory});return JSON.parse(r.stdout);}catch(error){return JSON.parse(error.stdout);}};
  const first=path.join(directory,'first'),second=path.join(directory,'second');
  assert.equal((await run(['--workspace',first,'--project','a','context','set'])).ok,true);
  assert.equal((await run(['--workspace',second,'project','create','--id','b'])).ok,true);
  const wrong=await run(['--workspace',second,'project','get']);assert.equal(wrong.ok,false);assert.equal(wrong.error.code,'TARGET_REQUIRED');assert.equal(wrong.target.projectId,undefined);
  const unknown=await run(['--connection','missing','project','get']);assert.equal(unknown.error.code,'CONNECTION_NOT_FOUND');
  const ambiguous=await run(['--workspace',first,'--document',path.join(directory,'x.json'),'project','get']);assert.equal(ambiguous.error.code,'INPUT_INVALID');
  assert.equal((await run(['context','clear'])).ok,true);assert.equal((await run(['context','get'])).data,null);
  const completion=await run(['completion','powershell']);assert.match(completion.data.script,/Register-ArgumentCompleter/);assert.match(completion.data.script,/project/);
});
