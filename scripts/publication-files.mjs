import { readdir, readFile, lstat } from 'node:fs/promises';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '..');
export const sourceRoots = [
  '.editorconfig', '.gitattributes', '.gitignore', '.github', 'AGENTS.md',
  'README.md', 'README.en.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md',
  'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', 'RELEASE_NOTES.md',
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json',
  'repository-metadata.json', 'bin', 'src', 'tests', 'scripts', 'docs',
  'examples', 'skills', 'vendor',
  'artifacts/source-manifest.json', 'artifacts/validation.json',
];
export async function walk(relative) {
  const info = await lstat(path.join(root, relative));
  if (info.isSymbolicLink()) throw Error('PUBLIC_SOURCE_LINK: ' + relative);
  if (!info.isDirectory()) return [relative.replaceAll('\\', '/')];
  const files = [];
  for (const item of (await readdir(path.join(root, relative))).sort()) {
    files.push(...await walk(path.posix.join(relative, item)));
  }
  return files;
}
export async function sourceFiles() {
  return (await Promise.all(sourceRoots.map(walk))).flat().sort();
}
export async function packageFiles() {
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  return [...new Set(['package.json', ...(await Promise.all(manifest.files.map(walk))).flat()])].sort();
}
