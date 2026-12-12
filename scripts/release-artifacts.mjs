import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { packTar } from 'modern-tar';
import path from 'node:path';
import { root, sourceFiles, packageFiles } from './publication-files.mjs';
import { run, pnpmCommand } from './run-command.mjs';

await run(process.execPath, ['scripts/audit-publication.mjs'], {cwd: root});
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const vendor = JSON.parse(await readFile(path.join(root, 'artifacts/source-manifest.json'), 'utf8'));
const output = path.join(root, 'release');
await mkdir(output, {recursive: true});
const [packCommand, packArgs] = pnpmCommand(['pack', '--pack-destination', 'release', '--json']);
const packed = await run(packCommand, packArgs, {cwd: root, capture: true});
const npmTarball = 'local-infinite-canvas-cli-' + manifest.version + '.tgz';
await readFile(path.join(output, npmTarball));
const packedInfo = JSON.parse(packed.stdout);
const packedFiles = packedInfo.files.map(entry => entry.path);
for (const file of ['bin/ic-canvas.mjs', 'dist/index.js', 'dist/worker.js', 'dist/ic-cli-bridge.tgz', 'types/src/index.d.ts', 'LICENSE', 'README.md', 'examples/native-host.patch']) {
  if (!packedFiles.includes(file)) throw Error('PACKAGE_FILE_MISSING: ' + file);
}
if (packedFiles.some(file => /^(?:node_modules|output|release|\.test-data)\/|build-inputs|HANDOFF|receipt/.test(file))) {
  throw Error('PRIVATE_PACKAGE_ENTRY');
}
const sourceArchive = 'infinite-canvas-cli-' + manifest.version + '-source.tar.gz';
const sources = await sourceFiles();
const entries = await Promise.all(sources.map(async file => {
  const body = await readFile(path.join(root, file));
  return {header: {name: 'Infinite-Canva-CLI/' + file, size: body.length, type: 'file',
    mode: file === 'bin/ic-canvas.mjs' ? 0o755 : 0o644, mtime: new Date(0)}, body};
}));
await writeFile(path.join(output, sourceArchive), gzipSync(await packTar(entries)));
const digest = async name => createHash('sha256').update(await readFile(path.join(output, name))).digest('hex');
const hashes = {};
for (const name of [npmTarball, sourceArchive]) hashes[name] = await digest(name);
await writeFile(path.join(output, 'SHA256SUMS.txt'), Object.entries(hashes).map(([name, hash]) => hash + '  ' + name).join('\n') + '\n');
const verification = await readFile(path.join(root, 'output/publication-check.json'), 'utf8').then(JSON.parse).catch(() => null);
const result = {schemaVersion: 'ic-canvas-release/1', preparedAt: new Date().toISOString(), published: false,
  version: manifest.version, npmTarball, sourceArchive, hashes, sourceFiles: sources.length,
  packageFiles: (await packageFiles()).length, upstreamFiles: vendor.files.length, upstreamSha256: vendor.sha256,
  localVerification: verification, packageEntries: packedFiles.length,
  realSuppliers: 'not verified; external authorization required'};
await writeFile(path.join(output, 'manifest.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ok: true, npmTarball, sourceArchive, published: false}));
