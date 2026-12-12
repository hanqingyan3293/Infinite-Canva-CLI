import path from 'node:path';
import {openWorkspaceSession} from '@local/infinite-canvas-cli';

const directory=process.argv[2];
if(!directory)throw Error('Usage: node sdk-workspace.mjs NEW_WORKSPACE_DIRECTORY');
const session=await openWorkspaceSession(path.resolve(directory),true);
const projectId='sdk-example';
async function call(command,input={},options){
  const result=await session.execute({command,input,projectId,options});
  if(!result.ok)throw Error(JSON.stringify(result.error));
  return result.data;
}
try{
  const projects=await call('project.list');
  if(!projects.some(project=>project.id===projectId))await call('project.create',{id:projectId,title:'SDK 示例'});
  let project=await call('project.get');
  if(!project.document.nodes.some(node=>node.id==='sdk-intro')){
    const result=await call('node.add',{id:'sdk-intro',type:'text',text:'SDK 与 CLI 共用保存、版本和错误合同。'},{requestId:'sdk-intro-once',expectedRevision:project.revision});
    process.stdout.write(JSON.stringify({operation:'node.add',receipt:result})+String.fromCharCode(10));
  }
  project=await call('project.get');
  const saved=await call('project.save',{}, {expectedRevision:project.revision});
  process.stdout.write(JSON.stringify({workspace:path.resolve(directory),projectId,nodeCount:project.document.nodes.length,saved:saved.saved})+String.fromCharCode(10));
}finally{await session.close();}
