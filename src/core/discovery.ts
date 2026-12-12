import {commandInputs,commandModes} from './command-input.js';
import {jsonSchema} from './json-schema.js';
import {invariant} from './errors.js';
import {toolInputSchemas,toolNames,toolDescriptions} from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/schemas.js';
import type {z} from 'zod';
export function describeCommand(name:string){
  const tool=Object.hasOwn(toolInputSchemas,name)?(toolInputSchemas as Record<string,typeof commandInputs[string]>)[name]:undefined,command=Object.hasOwn(commandInputs,name)?commandInputs[name]:undefined;
  const schema=tool??command;invariant(schema,'SCHEMA_NOT_FOUND','没有此命令或工具的 Schema');
  return {name,schemaVersion:'ic-canvas-command/1',kind:tool?'native-tool':'command',...(tool?{description:toolDescriptions[name as keyof typeof toolDescriptions]}:{modes:commandModes(name)}),input:{$schema:'http://json-schema.org/draft-07/schema#',...jsonSchema(schema)}};
}
export function discoverCommands(){return {
  schemaVersion:'ic-canvas-catalog/1',upstream:{version:'1.0.0',agentProtocol:12},
  modes:[{mode:'document',status:'implemented-partial',webRequired:false,save:'文件锁、持久事务日志与显式保存'},{mode:'workspace',status:'implemented-partial',webRequired:false,save:'原生 FsStorage 单写者与持久事务日志'},{mode:'live',status:'native-bridge-verified',webRequired:true,save:'原生 CanvasSession.flush，需桥接插件',projectMetadata:'改名和未保存标题需注册宿主项目接口'}],
  upstreamTools:toolNames,
  catalog:Object.entries(commandInputs).map(([command,schema])=>({command,modes:commandModes(command),inputNames:Object.keys(schema.shape),required:(Object.entries(schema.shape) as Array<[string,z.ZodTypeAny]>).filter(([,field])=>!field.isOptional()).map(([name])=>name),schemaCommand:'schema '+command,...(command==='task.watch'?{entrypoint:'CLI JSONL stream'}:{})})),
  limitations:['候选版验收状态见随包 artifacts/validation.json；真实供应商待独立授权验证','24 个内置协议已有本机回环证据；回环不能替代真实供应商验收','在线项目生命周期需宿主项目/导航注册；生成需共享引擎服务接入','live 历史及请求重放属于当前原生会话，关闭页面后不冒充持久历史','批量媒体需检查 partial/outcomes；只导出实际成功原件，不自动重试失败项','图片预览来自实际画布数据和素材，不是原生网页截图；视频/音频显示结构占位'],
};}
