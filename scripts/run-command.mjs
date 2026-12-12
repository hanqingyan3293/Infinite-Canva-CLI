import { spawn } from 'node:child_process';
import { appendFile } from 'node:fs/promises';

export async function run(command, args, {cwd, log, capture = false, env} = {}) {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, {cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '', stderr = '';
    child.stdout.on('data', bytes => { stdout += bytes; if (!capture) process.stdout.write(bytes); });
    child.stderr.on('data', bytes => { stderr += bytes; if (!capture) process.stderr.write(bytes); });
    child.once('error', reject);
    child.once('close', async code => {
      try {
        if (log) await appendFile(log, stdout + stderr);
        if (code !== 0) reject(Object.assign(Error('COMMAND_FAILED: ' + command + ' (' + code + ')'), {stdout, stderr, code}));
        else resolve({stdout, stderr, code});
      } catch (error) { reject(error); }
    });
  });
}

export function pnpmCommand(args) {
  const entry = process.env.npm_execpath;
  if (!entry || !/pnpm/i.test(entry)) throw Error('Run this script through pnpm so the pinned package manager can be reused.');
  return /\.(?:c?js|mjs)$/i.test(entry) ? [process.execPath, [entry, ...args]] : [entry, args];
}
