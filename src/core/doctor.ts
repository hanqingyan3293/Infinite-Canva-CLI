import {access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import type {Target} from '../contracts.js';
import {optionalJson} from './files.js';
import {errorInfo} from './errors.js';
import {LiveConnection} from '../adapters/live.js';
export async function diagnose(target?:Target){
  const checks:Array<{name:string;ok:boolean;data?:unknown;error?:unknown}>=[{name:'node',ok:Number(process.versions.node.split('.')[0])>=22,data:{version:process.version,minimum:22}}];
  for(const name of ['sharp','fs-native-extensions','mediainfo.js','@modelcontextprotocol/server'])try{
    if(name==='sharp')await import('sharp');else if(name==='fs-native-extensions')await import('fs-native-extensions');else if(name==='mediainfo.js')await access(fileURLToPath(import.meta.resolve('mediainfo.js/MediaInfoModule.wasm')));else await access(fileURLToPath(import.meta.resolve(name)));
    checks.push({name,ok:true});
  }catch(error){checks.push({name,ok:false,error:errorInfo(error)});}
  if(target)try{let data:unknown;if(target.mode==='live'){const connection=new LiveConnection(target);data={health:await connection.request('/health'),capabilities:await connection.capabilities()};}else if(target.mode==='workspace'){const manifest=await optionalJson<{schemaVersion:number}>(path.join(target.workspace!,'workspace.json'));if(manifest?.schemaVersion!==1)throw Error('WORKSPACE_NOT_FOUND');data={workspace:target.workspace,schemaVersion:manifest.schemaVersion};}else{const document=await optionalJson<{id:string;schemaVersion:number}>(target.file!);if(document?.schemaVersion!==1)throw Error('DOCUMENT_INVALID');data={file:target.file,projectId:document.id};}checks.push({name:'target',ok:true,data});}catch(error){checks.push({name:'target',ok:false,error:errorInfo(error)});}
  return {ok:checks.every(check=>check.ok),platform:process.platform,checks};
}
