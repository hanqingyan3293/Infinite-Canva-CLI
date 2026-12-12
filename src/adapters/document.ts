import path from 'node:path';
import { mkdir, open } from 'node:fs/promises';
import { DurableCanvasHost } from '../core/history.js';
import { readJson, atomicJson, withFileLock, digest } from '../core/files.js';
import { newDocument, validateDocument } from '../core/document.js';
import { invariant } from '../core/errors.js';
import type { CanvasDocument } from '../contracts.js';
function unwrap(value: unknown): { document: CanvasDocument; wrap: (document: CanvasDocument) => unknown } {
  const raw = value as Record<string, unknown>;
  if (raw?.schemaVersion === 1) return { document: validateDocument(raw), wrap: doc => doc };
  if (raw?.key && raw.value) return { document: validateDocument(raw.value), wrap: doc => ({ ...raw, value: doc }) };
  invariant(false, 'DOCUMENT_INVALID', '支持原生画布文档 JSON 或原生存储项目记录；ZIP 请先导入工作区');
}
export async function createDocumentFile(file: string, title: string, id?: string) {
  file = path.resolve(file); await mkdir(path.dirname(file), { recursive: true });
  const document = newDocument(title, id); const handle = await open(file, 'wx', 0o600);
  try { await handle.writeFile(JSON.stringify(document, null, 2) + '\n'); await handle.sync(); } finally { await handle.close(); }
  return { document, file, revision: digest(document) };
}
export function documentHost(file: string): DurableCanvasHost {
  file = path.resolve(file);
  return new DurableCanvasHost({
    target: { mode: 'document', file },
    journalFile: path.join(path.dirname(file), '.ic-canvas', digest(path.basename(file)) + '.history.json'),
    load: async () => unwrap(await readJson(file)).document,
    save: async doc => { const original = unwrap(await readJson(file)); await atomicJson(file, original.wrap(doc)); },
    exclusive: action => withFileLock(file, action), close: async () => {},
  });
}
