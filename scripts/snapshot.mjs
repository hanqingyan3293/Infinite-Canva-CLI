import { readdir, readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'vendor/infinite-canvas');
const manifestPath = path.join(root, 'artifacts/source-manifest.json');
const source = process.argv.find(a => a.startsWith('--source='))?.slice(9);
const verify = process.argv.includes('--verify');
if (!verify && !source) throw Error('Pass --source=<read-only backup> or --verify');
await mkdir(path.dirname(manifestPath), { recursive: true });
const old = verify ? JSON.parse(await readFile(manifestPath, 'utf8')) : null;
async function walk(dir, relative = '') {
  const result = [];
  for (const entry of await readdir(path.join(dir, relative), { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist'].includes(entry.name)) continue;
    const rel = path.posix.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw Error('Source link unsupported: ' + rel);
    if (entry.isDirectory()) result.push(...await walk(dir, rel));
    else if (entry.isFile()) result.push(rel);
  }
  return result.sort();
}
const files = [];
for (const rel of await walk(verify ? target : source)) {
  const bytes = await readFile(path.join(verify ? target : source, rel));
  if (!verify) {
    await mkdir(path.dirname(path.join(target, rel)), { recursive: true });
    await copyFile(path.join(source, rel), path.join(target, rel));
  }
  files.push({ path: rel, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
}
const digest = createHash('sha256').update(JSON.stringify(files)).digest('hex');
if (verify) {
  if (digest !== old.sha256) throw Error('UPSTREAM_SNAPSHOT_CHANGED');
} else await writeFile(manifestPath, JSON.stringify({ source: 'External source directory supplied explicitly; local path omitted', version: '1.0.0', capturedAt: new Date().toISOString(), files, sha256: digest }, null, 2));
console.log(JSON.stringify({ verified: verify, files: files.length, sha256: digest }));
