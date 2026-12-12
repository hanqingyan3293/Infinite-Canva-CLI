import path from 'node:path';
import os from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Target } from '../contracts.js';
import { atomicJson, optionalJson, withFileLock } from '../core/files.js';
import { invariant } from '../core/errors.js';
import { LiveConnection } from '../adapters/live.js';

export type CliSettings={connections:Record<string,{url:string}>;context?:Target};
export type TargetOptions={document?:string;workspace?:string;project?:string;url?:string;client?:string;connection?:string};
export const settingsFile=(explicit?:string)=>path.resolve(explicit??path.join(process.env.IC_CANVAS_HOME??path.join(os.homedir(),'.ic-canvas'),'config.json'));
export async function readSettings(file:string):Promise<CliSettings>{
  const settings=await optionalJson<CliSettings>(file)??{connections:{}};
  invariant(settings&&settings.connections&&typeof settings.connections==='object'&&!Array.isArray(settings.connections),'CONFIG_INVALID','连接配置不是有效对象');
  return settings;
}
export async function updateSettings<T>(file:string,mutate:(settings:CliSettings)=>T):Promise<T>{
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});try{await writeFile(file,JSON.stringify({connections:{}}),{flag:'wx',mode:0o600});}catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;}
  return withFileLock(file,async()=>{const settings=await readSettings(file);
    const value=mutate(settings);await atomicJson(file,settings);return value;
  });
}
export function resolveTarget(options:TargetOptions,settings:CliSettings):Target{
  const explicit=[Boolean(options.document),Boolean(options.workspace),Boolean(options.url||options.connection)].filter(Boolean).length;
  invariant(explicit<=1&&!(options.url&&options.connection),'INPUT_INVALID','document、workspace、url/connection 只能选择一个目标');
  const context=settings.context;
  if(options.document)return {mode:'document',file:path.resolve(options.document)};
  if(options.workspace){const workspace=path.resolve(options.workspace);const same=context?.mode==='workspace'&&path.resolve(context.workspace??'')===workspace;return {mode:'workspace',workspace,projectId:options.project??(same?context.projectId:undefined)};}
  if(options.url||options.connection){
    const entry=options.connection&&Object.hasOwn(settings.connections,options.connection)?settings.connections[options.connection]:undefined;
    invariant(!options.connection||entry,'CONNECTION_NOT_FOUND','连接不存在；运行 connect list 查看');
    const url=options.url??entry!.url;const normalized=new LiveConnection({mode:'live',url}).url;
    const same=context?.mode==='live'&&context.url===normalized&&(!options.client||options.client===context.clientId);
    return {mode:'live',url:normalized,clientId:options.client??(same?context.clientId:undefined),projectId:options.project??(same?context.projectId:undefined)};
  }
  invariant(context,'TARGET_REQUIRED','选择 --document、--workspace 或 --url/--connection，或先设置 context');
  invariant(['document','workspace','live'].includes(context.mode),'CONFIG_INVALID','已保存的 context 模式无效');
  invariant(!(options.client&&context.mode!=='live'),'INPUT_INVALID','--client 仅适用于在线目标');
  const target={...context,projectId:options.project??context.projectId,...(options.client?{clientId:options.client}:{})};
  if(target.mode==='live')new LiveConnection(target);
  return target;
}
