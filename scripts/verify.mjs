import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from './publication-files.mjs';
import { run } from './run-command.mjs';

await mkdir(path.join(root, '.test-data'), {recursive: true});
await mkdir(path.join(root, 'output'), {recursive: true});
const log = path.join(root, 'output/verification.log');
await writeFile(log, '');
const record = {schemaVersion: 'ic-canvas-publication-check/1', at: new Date().toISOString(),
  node: process.version, platform: process.platform, steps: [], ok: false,
  realSuppliers: 'not tested; all test providers are owned loopback fixtures'};
const checks = [
  ['source:verify', ['scripts/snapshot.mjs', '--verify']],
  ['build', ['scripts/build.mjs']],
  ['typecheck', ['node_modules/typescript/bin/tsc', '--noEmit']],
  ['test', ['scripts/test.mjs']],
  ['audit:publication', ['scripts/audit-publication.mjs']],
];
try {
  for (const [name, args] of checks) {
    const start = Date.now();
    console.log('\nChecking ' + name);
    await run(process.execPath, args, {cwd: root, log});
    record.steps.push({name, ok: true, milliseconds: Date.now() - start});
  }
  record.ok = true;
} catch (error) {
  record.error = String(error.message);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(root, 'output/publication-check.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify(record));
}
