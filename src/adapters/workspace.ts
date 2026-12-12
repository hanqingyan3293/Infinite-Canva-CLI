import path from 'node:path';
import { access } from 'node:fs/promises';
import { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
import type { CanvasDocument } from '../contracts.js';
import { DurableCanvasHost } from '../core/history.js';
import { newDocument, validateDocument } from '../core/document.js';
import { digest, safeId } from '../core/files.js';
import { invariant } from '../core/errors.js';
import { withWorkspaceMutation } from '../core/storage-lock.js';
export async function openWorkspace(directory: string, create = false): Promise<FsStorage> {
  directory = path.resolve(directory);
  if (!create) await access(path.join(directory, 'workspace.json'));
  return FsStorage.open(directory);
}
export async function listProjects(storage: FsStorage) {
  return (await storage.list('projects')).filter(r => r.value !== null).map(r => { const d = validateDocument(r.value); return { id: d.id, title: d.title, nodeCount: d.nodes.length, connectionCount: d.connections.length, updatedAt: d.updatedAt, revision: digest(d) }; });
}
export async function createProject(storage: FsStorage, title: string, id?: string) {
  return withWorkspaceMutation(storage, async () => {
    const doc = newDocument(title, id); invariant(!(await storage.read('projects', doc.id)), 'PROJECT_EXISTS', '项目 ID 已存在，包括已删除记录');
    await storage.save('projects', doc.id, doc, 'ic-canvas'); return { projectId: doc.id, revision: digest(doc) };
  });
}
export function workspaceHost(storage: FsStorage, projectId: string): DurableCanvasHost {
  return new DurableCanvasHost({
    target: { mode: 'workspace', workspace: storage.directory, projectId },
    journalFile: path.join(storage.directory, 'private/ic-canvas/history', digest(projectId) + '.json'),
    load: async () => { const row = await storage.read<CanvasDocument>('projects', projectId); invariant(row?.value, 'PROJECT_NOT_FOUND', '项目不存在或已删除'); return validateDocument(row.value); },
    save: async doc => { await storage.save('projects', projectId, doc, 'ic-canvas'); },
    exclusive: action => withWorkspaceMutation(storage,action),
    readResource:async(collection,key)=>{const file=await storage.openAsset(collection,key);if(!file)return null;try{return {bytes:await file.handle.readFile(),mimeType:file.mime};}finally{await file.handle.close();}},
    close: async () => { await storage.close(); },
  });
}
