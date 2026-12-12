import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, lstat,link } from 'node:fs/promises';
import path from 'node:path';
import lockfile from 'proper-lockfile';
import { CanvasError,invariant } from './errors.js';
import {writeDiskJson} from '../adapters/storage-records.js';
export {digest} from './hash.js';
export async function readJson<T = unknown>(file: string, maxBytes = 30 * 1024 * 1024): Promise<T> {
  const handle = await open(file, 'r');
  try {
    invariant((await handle.stat()).isFile(), 'INPUT_INVALID', '输入必须是文件');
    invariant((await handle.stat()).size <= maxBytes, 'INPUT_TOO_LARGE', '输入超过大小限制');
    // Bound the actual read even if another writer grows the file after stat.
    const chunks: Buffer[] = []; let total = 0;
    for (;;) { const bytes = Buffer.alloc(Math.min(65536, maxBytes + 1 - total)); const { bytesRead } = await handle.read(bytes); if (!bytesRead) break; total += bytesRead; invariant(total <= maxBytes, 'INPUT_TOO_LARGE', '输入超过大小限制'); chunks.push(bytes.subarray(0, bytesRead)); }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)).replace(/^\uFEFF/, '')) as T;
  } finally { await handle.close(); }
}
export async function optionalJson<T>(file: string,maxBytes?:number): Promise<T | null> {
  try { return await readJson<T>(file,maxBytes); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
}
export async function atomicJson(file: string, value: unknown): Promise<void> {
  await writeDiskJson(file,value);
}
export async function withFileLock<T>(file: string, run: () => Promise<T>): Promise<T> {
  const metadata = await lstat(file);
  invariant(metadata.isFile() && !metadata.isSymbolicLink(), 'INPUT_INVALID', '只操作普通项目文件');
  const release = await lockfile.lock(file, { realpath: true, retries: { retries: 2, minTimeout: 30, maxTimeout: 100 }, stale: 30000 });
  try { return await run(); } finally { await release(); }
}
export function safeId(id: string): string { invariant(/^[a-zA-Z0-9_-]{1,120}$/.test(id), 'INPUT_INVALID', 'ID 只能含字母、数字、下划线和连字符'); return id; }
export async function writeOutputs(files:Array<{path:string;bytes:Buffer}>,overwrite=false){
  const plans=files.map(file=>({...file,path:path.resolve(file.path),stage:path.resolve(file.path)+'.'+randomUUID()+'.tmp',backup:path.resolve(file.path)+'.'+randomUUID()+'.backup',hadPrevious:false,published:false,backedUp:false}));
  const identities=plans.map(p=>process.platform==='win32'?p.path.toLowerCase():p.path);invariant(new Set(identities).size===plans.length,'INPUT_INVALID','导出目标重复');
  for(const plan of plans){const existing=await lstat(plan.path).catch(error=>{if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;});invariant(!existing||(overwrite&&existing.isFile()&&!existing.isSymbolicLink()),existing?'OUTPUT_EXISTS':'INPUT_INVALID','目标已存在或不是普通文件；覆盖普通文件需 --overwrite',{path:plan.path});plan.hadPrevious=Boolean(existing);}
  try{
    for(const plan of plans){await mkdir(path.dirname(plan.path),{recursive:true});const handle=await open(plan.stage,'wx',0o600);try{await handle.writeFile(plan.bytes);await handle.sync();}finally{await handle.close();}}
    for(const plan of plans){if(plan.hadPrevious){await rename(plan.path,plan.backup);plan.backedUp=true;}if(overwrite){await rename(plan.stage,plan.path);plan.published=true;}else{await link(plan.stage,plan.path);plan.published=true;await rm(plan.stage);}}
  }catch(error){
    const failures=[];for(const plan of [...plans].reverse())try{if(plan.published)await rm(plan.path,{force:true});if(plan.backedUp)await rename(plan.backup,plan.path);}catch(rollback){failures.push({path:plan.path,error:String(rollback),backup:plan.backup});}
    if(failures.length)throw new CanvasError('OUTPUT_ROLLBACK_INCOMPLETE','导出失败且原文件恢复不完整；请保留 backup 文件',{cause:String(error),failures});throw error;
  }finally{for(const plan of plans)await rm(plan.stage,{force:true}).catch(()=>{});}
  for(const plan of plans)if(plan.backedUp)await rm(plan.backup,{force:true});
  return plans.map(plan=>({path:plan.path,bytes:plan.bytes.length}));
}
