import { readdir, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { root } from './publication-files.mjs';
import { run } from './run-command.mjs';

await mkdir(path.join(root, '.test-data'), {recursive: true});
const tests = (await readdir(path.join(root, 'tests')))
  .filter(file => file.endsWith('.test.mjs')).sort().map(file => path.join('tests', file));
await run(process.execPath, ['--test', ...tests], {cwd: root});
