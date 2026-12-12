import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { root } from './publication-files.mjs';
import { run, pnpmCommand } from './run-command.mjs';

const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const tarball = path.join(root, 'release/local-infinite-canvas-cli-' + pkg.version + '.tgz');
await readFile(tarball);
await mkdir(path.join(root, '.test-data'), {recursive: true});
const consumer = await mkdtemp(path.join(os.tmpdir(), 'ic-published-中文 '));
await writeFile(path.join(consumer, 'package.json'), JSON.stringify({name: 'publication-consumer', private: true, type: 'module',
  dependencies: {[pkg.name]: 'file:' + tarball.replaceAll('\\', '/'), sharp: pkg.dependencies.sharp}}));
const [command, args] = pnpmCommand(['install', '--prod', '--no-frozen-lockfile', '--ignore-workspace', '--ignore-scripts']);
await run(command, args, {cwd: consumer, capture: true});
const cli = path.join(consumer, 'node_modules/@local/infinite-canvas-cli/bin/ic-canvas.mjs');
const document = path.join(consumer, 'demo.json');
const cliRun = async (...args) => {
  const {stdout} = await run(process.execPath, [cli, '--document', document, ...args], {cwd: consumer, capture: true});
  const value = JSON.parse(stdout);
  if (!value.ok) throw Error('INSTALLED_COMMAND_FAILED: ' + value.command);
  return value;
};
await cliRun('project', 'create', '--id', 'published-demo');
await cliRun('node', 'add', '--id', 'hello', '--text', 'Installed tarball 中文');
await cliRun('render', '--output', path.join(consumer, 'demo.png'));
const inspected = await cliRun('inspect');
if (inspected.data.nodeCount !== 1) throw Error('INSTALLED_NODE_COUNT_MISMATCH');
await writeFile(path.join(consumer, 'smoke.mjs'),
  "import assert from 'node:assert/strict';\n" +
  "import {executeCommand,openWorkspaceSession} from '@local/infinite-canvas-cli';\n" +
  "import sharp from 'sharp';\n" +
  "const read=await executeCommand({command:'inspect',target:{mode:'document',file:'demo.json'}});assert.equal(read.ok,true);\n" +
  "const session=await openWorkspaceSession('./workspace',true);try{const bridge=await session.execute({command:'bridge.install'});assert.equal(bridge.ok,true,JSON.stringify(bridge));}finally{await session.close();}\n" +
  "assert.equal((await sharp('demo.png').metadata()).format,'png');\n" +
  "console.log(JSON.stringify({ok:true,sdk:true,bridge:true,png:true}));\n");
await run(process.execPath, ['smoke.mjs'], {cwd: consumer});
await mkdir(path.join(root, 'output'), {recursive: true});
const result = {ok: true, at: new Date().toISOString(), version: pkg.version, platform: process.platform,
  checks: ['tarball production install', 'CLI project/node/inspect', 'PNG rendering', 'SDK import', 'bridge asset resolution'],
  consumer: path.basename(consumer)};
await writeFile(path.join(root, 'output/package-smoke.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
