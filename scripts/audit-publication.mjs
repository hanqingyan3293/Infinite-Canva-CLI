import { readFile, access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { root, sourceFiles, sourceRoots } from './publication-files.mjs';

const failures = [];
const files = await sourceFiles();
const allowedTop = new Set([...sourceRoots.map(file => file.split('/')[0]),
  '.git', 'node_modules', 'dist', 'types', 'release', 'output', '.test-data', '.playwright-cli']);
for (const name of await readdir(root)) if (!allowedTop.has(name)) failures.push('Unexpected repository entry: ' + name);
let insideGit = true;
try { execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {cwd: root, stdio: 'ignore'}); }
catch { insideGit = false; }
if (insideGit) {
  const tracked = new Set(execFileSync('git', ['ls-files', '-z'], {cwd: root}).toString().split('\0').filter(Boolean));
  for (const file of files) if (!tracked.has(file)) failures.push('Publication file is not tracked by Git: ' + file);
  const manifest = JSON.parse(await readFile(path.join(root, 'artifacts/source-manifest.json'), 'utf8'));
  const indexed = execFileSync('git', ['ls-files', '-s', '-z', '--', 'vendor/infinite-canvas'], {cwd: root})
    .toString().split('\0').filter(Boolean).map(record => {
      const match = record.match(/^(?:100644|100755) ([a-f0-9]{40,64}) 0\t(.+)$/);
      if (!match) throw Error('UPSTREAM_INDEX_FORMAT_INVALID');
      return {blob: match[1], path: match[2].slice('vendor/infinite-canvas/'.length)};
    });
  const source = new Map(manifest.files.map(file => [file.path, file.sha256]));
  if (indexed.length !== source.size || indexed.some(file => !source.has(file.path))) failures.push('Git index does not contain the complete upstream snapshot');
  if (indexed.length === source.size) {
    const packed = execFileSync('git', ['cat-file', '--batch'], {cwd: root, input: indexed.map(file => file.blob + '\n').join(''), maxBuffer: 128 * 1024 * 1024});
    let offset = 0;
    for (const file of indexed) {
      const line = packed.indexOf(10, offset);
      if (line < 0) throw Error('UPSTREAM_INDEX_BATCH_INVALID');
      const header = packed.toString('ascii', offset, line).split(' ');
      const size = Number(header[2]);
      if (header[0] !== file.blob || header[1] !== 'blob' || !Number.isSafeInteger(size) || size < 0) throw Error('UPSTREAM_INDEX_BATCH_INVALID');
      offset = line + 1;
      const digest = createHash('sha256').update(packed.subarray(offset, offset + size)).digest('hex');
      if (digest !== source.get(file.path)) failures.push('Upstream Git blob differs from source manifest: ' + file.path);
      offset += size + 1;
    }
  }
}
const privatePath = /(?:^|\/)(?:node_modules|\.test-data|\.playwright-cli|\.git|\.env(?:\.[^/]*)?|apikey\.md|HANDOFF\.md|EXECUTION\.md|PLAN\.md)(?:\/|$)/i;
const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
  /\bsk-[A-Za-z0-9_-]{30,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
];
let scanned = 0;
for (const file of files) {
  if (!file.startsWith('vendor/') && privatePath.test(file)) failures.push('Private filename: ' + file);
  const bytes = await readFile(path.join(root, file));
  if (bytes.includes(0)) continue;
  const text = bytes.toString('utf8');
  scanned++;
  for (const pattern of secretPatterns) if (pattern.test(text)) failures.push('Credential pattern in ' + file);
  if (!file.startsWith('vendor/') && /[A-Z]:[\\/](?:Users|File)[\\/]/.test(text)) failures.push('Machine-specific path in ' + file);
  if (!file.startsWith('vendor/') && /[\x01-\x08\x0b\x0c\x0e-\x1f]/.test(text)) failures.push('Control character in ' + file);
  if (file.endsWith('.md') && !file.startsWith('vendor/')) {
    for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
      const target = match[1].split('#')[0];
      if (!target || /^(?:https?:|mailto:)/.test(target)) continue;
      try { await access(path.resolve(root, path.dirname(file), decodeURIComponent(target))); }
      catch { failures.push('Broken local link: ' + file + ' -> ' + target); }
    }
  }
}
const metadata = JSON.parse(await readFile(path.join(root, 'repository-metadata.json'), 'utf8'));
if (!metadata.description || metadata.description.length > 350) failures.push('Invalid About description');
if (metadata.topics.length > 20 || metadata.topics.some(x => !/^[a-z0-9][a-z0-9-]{0,49}$/.test(x))) failures.push('Invalid GitHub topics');
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
if (!manifest.private) failures.push('Registry publication guard removed');
if (manifest.files.some(x => /HANDOFF|receipt|build-inputs|output|release|node_modules/.test(x))) failures.push('Unsafe package file allowlist');
if (failures.length) throw Error('PUBLICATION_AUDIT_FAILED\n' + [...new Set(failures)].join('\n'));
console.log(JSON.stringify({ok: true, sourceFiles: files.length, textFilesScanned: scanned,
  notes: ['Heuristic credential scan is not a complete security audit.', 'No remote settings were changed.']}));
