import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { executeCommand } from '../dist/index.js';

const exec=promisify(execFile);

test('plugin package inspection reports a digest and failed install restores the previous workspace state',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-plugin-中文 '));const packRoot=path.join(directory,'pack-root');const workspace=path.join(directory,'workspace');const packageDir=path.join(packRoot,'package');const tarball=path.join(directory,'plugin.tgz');
  await mkdir(path.join(packageDir,'dist'),{recursive:true});const installed=path.join(workspace,'plugins','rollback-fixture');await mkdir(path.join(installed,'dist'),{recursive:true});
  await writeFile(path.join(packageDir,'package.json'),JSON.stringify({name:'canvas-plugin-rollback-fixture',version:'1.0.0'}));await writeFile(path.join(packageDir,'dist','client.js'),'export default {};');
  await writeFile(path.join(installed,'package.json'),JSON.stringify({name:'canvas-plugin-rollback-fixture',version:'0.5.0'}));await writeFile(path.join(installed,'dist','client.js'),'old plugin source');
  await exec(process.platform==='win32'?'tar.exe':'tar',['-czf',tarball,'package'],{cwd:packRoot});
  t.after(()=>rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100}));
  const oldState={config:{registry:'https://plugins.invalid/index.json'},installs:{},enabled:{}};const storage={directory:workspace,read:async(collection,key)=>collection==='privateConfig'&&key==='plugin-manager'?{value:oldState}:null,save:async()=>{throw new Error('SIMULATED_PLUGIN_STATE_FAILURE');}};
  const target={mode:'workspace',workspace};
  const inspected=await executeCommand({command:'plugin.inspect',input:{file:tarball},target},undefined,storage);assert.equal(inspected.ok,true);assert.equal(inspected.data.id,'rollback-fixture');assert.match(inspected.data.sha256,/^[a-f0-9]{64}$/);
  const rejected=await executeCommand({command:'plugin.install',input:{file:tarball,sha256:'0'.repeat(64)},target},undefined,storage);assert.equal(rejected.ok,false);assert.equal(rejected.error.code,'PLUGIN_CHECKSUM_MISMATCH');
  const failed=await executeCommand({command:'plugin.install',input:{file:tarball,sha256:inspected.data.sha256},target},undefined,storage);assert.equal(failed.ok,false);assert.equal(failed.error.code,'PLUGIN_INSTALL_FAILED');
  assert.equal(await readFile(path.join(installed,'dist','client.js'),'utf8'),'old plugin source');assert.equal(JSON.parse(await readFile(path.join(installed,'package.json'),'utf8')).version,'0.5.0');
});
