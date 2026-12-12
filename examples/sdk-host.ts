import {NativeSessionHost,executeCommand,type NativeSession,type CanvasDocument,type Target} from '@local/infinite-canvas-cli';

export interface HostProjectStore{
  read(projectId:string):CanvasDocument|null;
  rename(projectId:string,title:string):void|Promise<void>;
}
/** Adapt the application's real session and store, preserving its own save queue. */
export function attachCanvas(target:Target,session:NativeSession,store:HostProjectStore){
  const host=new NativeSessionHost(target,session,()=>{
    const document=store.read(session.projectId);
    if(!document)throw Error('TARGET_MISMATCH');
    return document;
  },title=>store.rename(session.projectId,title));
  return {
    execute:(request:Parameters<typeof executeCommand>[0])=>executeCommand(request,host),
    close:()=>host.close(),
  };
}
