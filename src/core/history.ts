import { randomUUID } from 'node:crypto';
import type { CanvasDocument, CanvasHost, CanvasState, ChangeReceipt, MutationOptions, Operation, Target } from '../contracts.js';
import { atomicJson, digest, optionalJson } from './files.js';
import { changes, editDocument, stateOf } from './document.js';
import { invariant } from './errors.js';
type Entry = { id: string; at: string; before: CanvasDocument; after: CanvasDocument; fingerprint: string; receipt: ChangeReceipt };
type Journal = { version: 1; past: Entry[]; future: Entry[]; requests: Array<{ id: string; fingerprint: string; receipt: ChangeReceipt }>; pending?: { entry: Entry; next: Journal } };
function boundedHistory(entries:Entry[]){const result:Entry[]=[];let bytes=0;for(const entry of entries.slice(-100).reverse()){const size=Buffer.byteLength(JSON.stringify(entry));if(result.length&&bytes+size>24*1024*1024)break;result.unshift(entry);bytes+=size;}return result;}
export type DocumentPersistence = {
  target: Target; journalFile: string;
  load(): Promise<CanvasDocument>; save(document: CanvasDocument): Promise<void>;
  exclusive<T>(callback: () => Promise<T>): Promise<T>; close(): Promise<void>;
  readResource?:CanvasHost['readResource'];
};
/** A recoverable save journal around upstream document operations. */
export class DurableCanvasHost implements CanvasHost {
  readonly target: Target;
  constructor(private persistence: DocumentPersistence) { this.target = persistence.target; }
  async read(signal?: AbortSignal): Promise<CanvasState> { signal?.throwIfAborted(); return stateOf(await this.persistence.load()); }
  private async journal(): Promise<Journal> {
    const journal = await optionalJson<Journal>(this.persistence.journalFile,256*1024*1024) ?? { version: 1, past: [], future: [], requests: [] };
    invariant(journal.version === 1 && Array.isArray(journal.past) && Array.isArray(journal.future) && Array.isArray(journal.requests), 'HISTORY_INVALID', '编辑日志损坏，请保留现场');
    return journal;
  }
  private async recover(): Promise<Journal> {
    const journal = await this.journal();
    if (!journal.pending) return journal;
    const current = await this.persistence.load(); const { entry, next } = journal.pending;
    invariant([digest(entry.before), digest(entry.after)].includes(digest(current)), 'RECOVERY_CONFLICT', '文件与未完成事务均不匹配；未覆盖当前文件');
    if (digest(current) === digest(entry.after)) { await atomicJson(this.persistence.journalFile, next); return next; }
    delete journal.pending; await atomicJson(this.persistence.journalFile, journal); return journal;
  }
  private async commit(before: CanvasDocument, after: CanvasDocument, entry: Entry, journal: Journal, next: Journal) {
    await atomicJson(this.persistence.journalFile, { ...journal, pending: { entry: { ...entry, before, after }, next } });
    await this.persistence.save(after);
    await atomicJson(this.persistence.journalFile, next);
  }
  async apply(operations: Operation[], options: MutationOptions = {}): Promise<ChangeReceipt> {
    options.signal?.throwIfAborted();
    return this.persistence.exclusive(async () => {
      const journal = options.dryRun ? await this.journal() : await this.recover();
      invariant(!journal.pending, 'RECOVERY_REQUIRED', '存在未完成写入，先进行恢复再预览');
      const before = await this.persistence.load(); const previousRevision = digest(before);
      const requestId = options.requestId ?? randomUUID(); const fingerprint = options.requestFingerprint??digest(operations);
      const existing = journal.requests.find(e => e.id === requestId);
      if (existing) { invariant(existing.fingerprint === fingerprint, 'REQUEST_CONFLICT', '同一 requestId 不能使用不同参数'); return { ...existing.receipt, replayed: true }; }
      invariant(!options.expectedRevision || previousRevision === options.expectedRevision, 'REVISION_CONFLICT', '画布已变化，请重新读取', { expected: options.expectedRevision, actual: previousRevision });
      const after = editDocument(before, operations);
      const receipt: ChangeReceipt = { previousRevision, revision: digest(after), requestId, changes: changes(before, after), saved: !options.dryRun, ...(options.dryRun ? { dryRun: true } : {}) };
      options.signal?.throwIfAborted();
      if (options.dryRun) return receipt;
      const entry: Entry = { id: requestId, at: new Date().toISOString(), before, after, fingerprint, receipt };
      const next: Journal = { version: 1, past: boundedHistory([...journal.past, entry]), future: [], requests: [...journal.requests, { id: requestId, fingerprint, receipt }].slice(-1000) };
      await this.commit(before, after, entry, journal, next);
      return receipt;
    });
  }
  async history(action: 'list' | 'undo' | 'redo', options: MutationOptions = {}): Promise<unknown> {
    if (action === 'list') { const j = await this.journal(); return { pending: Boolean(j.pending), canUndo: !!j.past.length, canRedo: !!j.future.length, entries: j.past.map(e => ({ id: e.id, at: e.at, changes: e.receipt.changes })) }; }
    return this.persistence.exclusive(async () => {
      options.signal?.throwIfAborted(); const journal = options.dryRun?await this.journal():await this.recover();invariant(!journal.pending,'RECOVERY_REQUIRED','存在未完成写入，先恢复再预览'); const current = await this.persistence.load(); const actual = digest(current);
      const requestId=options.requestId??randomUUID(),fingerprint=digest({history:action}),existing=journal.requests.find(entry=>entry.id===requestId);
      if(existing){invariant(existing.fingerprint===fingerprint,'REQUEST_CONFLICT','同一 requestId 不能对应不同历史操作');return {...existing.receipt,replayed:true};}
      invariant(!options.expectedRevision || options.expectedRevision === actual, 'REVISION_CONFLICT', '画布已变化');
      const entry = action === 'undo' ? journal.past.at(-1) : journal.future.at(-1);
      invariant(entry, 'HISTORY_EMPTY', '没有可用的撤销或重做记录');
      invariant(actual === digest(action === 'undo' ? entry.after : entry.before), 'HISTORY_CONFLICT', '项目已被外部修改，不覆盖当前内容');
      const after = action === 'undo' ? entry.before : entry.after;
      const receipt:ChangeReceipt={requestId,revision:digest(after),previousRevision:actual,saved:!options.dryRun,changes:changes(current,after),...(options.dryRun?{dryRun:true}:{})};
      const next = action === 'undo' ? { ...journal, past: journal.past.slice(0, -1), future: [...journal.future, entry] } : { ...journal, past: [...journal.past, entry], future: journal.future.slice(0, -1) };
      next.requests=[...journal.requests,{id:requestId,fingerprint,receipt}].slice(-1000);
      if(!options.dryRun)await this.commit(current, after, entry, journal, next);
      return receipt;
    });
  }
  async flush(options:MutationOptions={}){return this.persistence.exclusive(async()=>{
    options.signal?.throwIfAborted();await this.recover();const revision=digest(await this.persistence.load());
    invariant(!options.expectedRevision||options.expectedRevision===revision,'REVISION_CONFLICT','画布已变化');return {revision,saved:true};
  });}
  close() { return this.persistence.close(); }
  async readResource(collection:'images'|'media',key:string){return this.persistence.readResource?.(collection,key)??null;}
}
