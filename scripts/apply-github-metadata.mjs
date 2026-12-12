import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from './publication-files.mjs';
import { run } from './run-command.mjs';

const repository = process.argv[2];
if (!repository || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
  throw Error('Usage: node scripts/apply-github-metadata.mjs OWNER/REPO (changes GitHub About/topics)');
}
const metadata = JSON.parse(await readFile(path.join(root, 'repository-metadata.json'), 'utf8'));
const args = ['repo', 'edit', repository, '--description', metadata.description];
for (const topic of metadata.topics) args.push('--add-topic', topic);
if (metadata.homepage) args.push('--homepage', metadata.homepage);
await run('gh', args, {cwd: root});
for (const label of metadata.issueLabels ?? []) {
  await run('gh', ['label', 'create', label.name, '--repo', repository, '--color', label.color,
    '--description', label.description, '--force'], {cwd: root});
}
console.log(JSON.stringify({repository, applied: ['description', 'topics', 'issue labels', ...(metadata.homepage ? ['homepage'] : [])]}));
