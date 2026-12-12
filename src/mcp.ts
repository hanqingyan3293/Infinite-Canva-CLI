import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod4';
import { executeCommand } from './core/commands.js';
import type { Target, CommandRequest } from './contracts.js';
import {describeCommand,discoverCommands} from './core/discovery.js';
import {invariant,errorInfo} from './core/errors.js';

export async function serveMcp(target:Target){
  const handle=serveStdio(()=>{
  const server=new McpServer({name:'ic-canvas',version:'0.1.0-rc.1'});
  server.registerTool('canvas_discover',{description:'查询固定目标、可用命令、支持模式和限制。调用编辑前先确认能力。',inputSchema:z.object({})},async()=>({content:[{type:'text',text:JSON.stringify({target,...discoverCommands()})}]}));
  server.registerTool('canvas_schema',{description:'读取 CLI 命令或原生工具的参数 JSON Schema。',inputSchema:z.object({name:z.string().min(1)})},async({name})=>({content:[{type:'text',text:JSON.stringify(describeCommand(name))}]}));
  server.registerTool('canvas_command',{
    description:'Execute an Infinite Canvas CLI command against the fixed target of this MCP server. Commands use the same input/output and errors as ic-canvas. Do not use task.watch here; task.wait/get/results are request-response commands.',
    inputSchema:z.object({command:z.string().min(1),input:z.record(z.string(),z.unknown()).optional(),expectedRevision:z.string().optional(),requestId:z.string().optional(),dryRun:z.boolean().optional()}),
  },async (args,context)=>{
    const request:CommandRequest={command:args.command,input:args.input,target,options:{expectedRevision:args.expectedRevision,requestId:args.requestId,dryRun:args.dryRun,signal:context.mcpReq.signal}};
    let result;try{invariant(!['project.open','project.select'].includes(args.command)||args.input?.id===target.projectId,'TARGET_CONFLICT','MCP 固定启动目标；切换项目请重新启动会话');result=await executeCommand(request);}catch(error){result={schemaVersion:'ic-canvas/1',ok:false,command:args.command,mode:target.mode,target,requestId:args.requestId,warnings:[],error:errorInfo(error)};}
    return {content:[{type:'text',text:JSON.stringify(result)}],isError:!result.ok};
  });
  return server;
  });
  const close=()=>void handle.close();process.once('SIGINT',close);process.once('SIGTERM',close);
  return handle;
}
