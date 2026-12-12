import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {openWorkspaceSession} from '../dist/index.js';

const exec=promisify(execFile);const root=path.resolve(import.meta.dirname,'..');
test('bridge package resolves from SDK, built CLI, source CLI and worker entrypoints',{timeout:90000},async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-bridge-中文 '));const config=path.join(directory,'config.json');
  const session=await openWorkspaceSession(path.join(directory,'sdk'),true);
  try{const installed=await session.execute({command:'bridge.install'});assert.equal(installed.ok,true,JSON.stringify(installed));assert.equal(installed.data.package.id,'ic-cli-bridge');}finally{await session.close();}
  const workspace=path.join(directory,'cli');const cli=path.join(root,'bin/ic-canvas.mjs');
  const run=async(entry,...args)=>{const result=await exec(process.execPath,[...entry,'--config',config,'--workspace',workspace,'--json',...args],{cwd:directory,env:{...process.env,TSX_TSCONFIG_PATH:path.join(root,'tsconfig.json')},timeout:25000});return JSON.parse(result.stdout);};
  t.after(async()=>{await run([cli],'worker','stop').catch(()=>{});await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  assert.equal((await run([cli],'project','create','--id','bridge','--title','Bridge test')).ok,true);
  assert.equal((await run([cli],'bridge','install')).data.package.id,'ic-cli-bridge');
  assert.equal((await run(['--import',pathToFileURL(path.join(root,'node_modules/tsx/dist/loader.mjs')).href,path.join(root,'src/cli/main.ts')],'bridge','install')).data.package.id,'ic-cli-bridge');
  assert.equal((await run([cli],'worker','start')).ok,true);
  assert.equal((await run([cli],'bridge','install')).data.package.id,'ic-cli-bridge');
  const installed=JSON.parse(await readFile(path.join(workspace,'plugins/ic-cli-bridge/package.json'),'utf8'));assert.equal(installed.name,'canvas-plugin-ic-cli-bridge');
});
