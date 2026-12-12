import type { FsStorage } from '../../vendor/infinite-canvas/packages/server/src/storage/fs-storage.js';
const queues=new WeakMap<FsStorage,Promise<void>>();
/** Serialize a read-check-write command across CLI requests sharing one workspace owner. */
export async function withWorkspaceMutation<T>(storage:FsStorage,action:()=>Promise<T>):Promise<T>{const wait=queues.get(storage)??Promise.resolve();let release!:()=>void;queues.set(storage,new Promise<void>(resolve=>{release=resolve;}));await wait;try{return await action();}finally{release();}}
