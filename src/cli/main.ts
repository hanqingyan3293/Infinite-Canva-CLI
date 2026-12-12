import { Command } from 'commander';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { executeCommand } from '../core/commands.js';
import { errorInfo, exitCode } from '../core/errors.js';
import { toolNames, toolDescriptions } from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/schemas.js';
import { atomicJson, optionalJson } from '../core/files.js';
import type { Target, JsonObject } from '../contracts.js';
import { settingsFile, readSettings, resolveTarget, updateSettings } from './context.js';
import { startRepl, completion } from './console.js';
import {describeCommand,discoverCommands} from '../core/discovery.js';
import {diagnose} from '../core/doctor.js';
const program=new Command().name('ic-canvas').description('Infinite Canvas 独立命令行：画布、项目、素材和生成任务').version('0.1.0-rc.1');
const registeredCommands:Array<{command:string;arguments:string[];options:string[];inputNames:string[]}>=[];
program.option('--document <file>','离线项目 JSON').option('--workspace <dir>','独立原生工作区').option('--project <id>','明确项目 ID').option('--url <url>','原生服务地址').option('--client <id>','网页客户端 ID').option('--connection <name>','已登记连接').option('--config <file>','独立 CLI 配置路径').option('--json','输出一份 JSON').option('--jsonl','逐行事件输出').option('--expected-revision <digest>','预期内容版本').option('--request-id <id>','幂等请求 ID').option('--dry-run','只预检，不写入').exitOverride();
const controller=new AbortController();process.once('SIGINT',()=>controller.abort());
const configFile=()=>settingsFile(program.opts().config);
async function config(){return readSettings(configFile());}
function emit(data:unknown){process.stdout.write(JSON.stringify(data,null,program.opts().jsonl?undefined:2)+'\n');}
function emitControl(command:string,data?:unknown,error?:{code:string;message:string;details?:unknown}){emit({schemaVersion:'ic-canvas/1',ok:!error,command,mode:'control',target:null,requestId:randomUUID(),...(data===undefined?{}:{data}),warnings:[],...(error?{error}:{})});}
async function run(command:string,input:JsonObject={}){
  const opts=program.opts();const target=resolveTarget(opts,await config());
  for(const key of ['metadata','patch','args','options','params'])if(typeof input[key]==='string')input[key]=JSON.parse(input[key] as string);
  if(input.input==='-'){const chunks:Buffer[]=[];let bytes=0;for await(const chunk of process.stdin){bytes+=chunk.length;if(bytes>30*1024*1024)throw Error('INPUT_TOO_LARGE');chunks.push(chunk);}input.operations=JSON.parse(Buffer.concat(chunks).toString('utf8'));delete input.input;}
  if(command==='task.watch'){
    if(target.mode==='document')throw Error('MODE_UNSUPPORTED');
    const interval=Number(input.interval??1000);const timeout=Number(input.timeout??0);if(!Number.isFinite(interval)||interval<100||interval>60000||!Number.isFinite(timeout)||timeout<0||timeout>86400)throw Error('INPUT_INVALID');
    const deadline=timeout?Date.now()+timeout*1000:Infinity;let previous='';let sequence=0;
    for(;;){
      controller.signal.throwIfAborted();const current=await executeCommand({command:'task.get',input:{id:String(input.id)},target,options:{signal:controller.signal}});
      if(!current.ok){emit({...current,command:'task.watch'});process.exitCode=exitCode(current.error?.code??'OPERATION_FAILED');return;}
      const data=current.data as {task:{taskId:string;revision:string;status:string;text?:string;result?:unknown};binding?:unknown};const task=data.task;
      if(task.revision!==previous){previous=task.revision;sequence++;if(opts.jsonl)process.stdout.write(JSON.stringify({schemaVersion:'ic-canvas/1',type:'task.update',requestId:current.requestId,sequence,at:new Date().toISOString(),taskId:task.taskId,revision:task.revision,status:task.status,text:task.text})+'\n');}
      if(['completed','failed','interrupted','cancelled','paused'].includes(task.status)){
        let finalData=data;if(task.status==='completed'){const applied=await executeCommand({command:'task.wait',input:{id:String(input.id),timeout:0},target,options:{signal:controller.signal}});if(applied.ok)finalData=applied.data as typeof data;}
        const result={...current,command:'task.watch',data:finalData};if(opts.jsonl)process.stdout.write(JSON.stringify({schemaVersion:'ic-canvas/1',type:'task.complete',requestId:current.requestId,sequence:sequence+1,at:new Date().toISOString(),data:finalData})+'\n');else emit(result);return;
      }
      if(Date.now()>=deadline){const result={...current,command:'task.watch',ok:false,error:{code:'WAIT_TIMEOUT',message:'停止监视不会取消生成。'},data};if(opts.jsonl)process.stdout.write(JSON.stringify({schemaVersion:'ic-canvas/1',type:'task.timeout',requestId:current.requestId,sequence:sequence+1,at:new Date().toISOString(),data,error:result.error})+'\n');else emit(result);process.exitCode=exitCode('WAIT_TIMEOUT');return;}
      await delay(interval,undefined,{signal:controller.signal});
    }
  }
  const result=await executeCommand({command,input,target,options:{expectedRevision:opts.expectedRevision,requestId:opts.requestId,dryRun:opts.dryRun,signal:controller.signal}});
  if(result.ok&&['project.open','project.select','project.close'].includes(command))await updateSettings(configFile(),settings=>{if(command==='project.close'&&target.mode==='document')delete settings.context;else settings.context=result.target;});
  emit(result);if(!result.ok)process.exitCode=exitCode(result.error!.code);
}
function leaf(parent:Command,signature:string,id:string,options:Array<[string,string]>=[]){const cmd=parent.command(signature);for(const [flag,help]of options)cmd.option(flag,help);registeredCommands.push({command:id,arguments:cmd.registeredArguments.map(a=>a.name()),options:cmd.options.map(o=>o.flags),inputNames:[...cmd.registeredArguments.map(a=>a.name()),...cmd.options.map(o=>o.attributeName())]});cmd.action(async(...args:unknown[])=>{const instance=args.at(-1) as Command;const input:JsonObject={...instance.opts()};for(let i=0;i<instance.registeredArguments.length;i++)input[instance.registeredArguments[i].name()]=instance.processedArgs[i];await run(id,input);});return cmd;}
const project=program.command('project').description('项目管理');
leaf(project,'save','project.save');leaf(project,'flush','project.flush');
leaf(project,'open <id>','project.open');leaf(project,'select <id>','project.select');leaf(project,'close','project.close');
leaf(project,'list','project.list');leaf(project,'create','project.create',[['--title <title>','标题'],['--id <id>','项目 ID']]);leaf(project,'get','project.get');leaf(project,'rename <title>','project.rename');leaf(project,'validate','project.validate');leaf(project,'diff','project.diff',[['--input <file>','待比较 JSON']]);leaf(project,'export','project.export',[['--output <file>','输出 JSON/ZIP 文件'],['--ids <ids>','导出指定节点及组成员'],['--overwrite','覆盖普通输出文件']]);
leaf(project,'import','project.import',[['--input <file>','原生 ZIP/JSON'],['--id <id>','目标项目 ID']]);leaf(project,'duplicate','project.duplicate',[['--id <id>','副本 ID'],['--title <title>','副本标题']]);leaf(project,'delete','project.delete');
leaf(program,'inspect','inspect',[['--keyword <text>','标题/文本搜索'],['--offset <n>','节点分页偏移'],['--connection-offset <n>','相关连线分页偏移']]);
leaf(program,'apply','apply',[['--input <file>','操作 JSON 文件或 -']]);
const node=program.command('node').description('节点');
leaf(node,'list','node.list',[['--keyword <text>','关键词'],['--offset <n>','偏移'],['--connection-offset <n>','连线分页偏移']]);leaf(node,'get <ids>','node.get');
leaf(node,'export <ids>','node.export',[['--output <file>','节点原件 ZIP 包'],['--overwrite','覆盖输出文件']]);
leaf(node,'add','node.add',[['--type <type>','节点类型'],['--id <id>','节点 ID'],['--title <title>','标题'],['--text <text>','文本'],['--text-file <file>','UTF-8 文本'],['--position <x,y>','画布位置'],['--width <n>','宽度'],['--height <n>','高度'],['--metadata <json>','节点元数据']]);
leaf(node,'update <id>','node.update',[['--title <title>','标题'],['--text <text>','文本'],['--text-file <file>','文本文件'],['--metadata <json>','合并 metadata'],['--patch <json>','属性补丁']]);
leaf(node,'move <ids>','node.move',[['--x <n>','X'],['--y <n>','Y'],['--dx <n>','水平偏移'],['--dy <n>','垂直偏移']]);leaf(node,'resize <id>','node.resize',[['--width <n>','宽度'],['--height <n>','高度'],['--free','不保持原比例']]);leaf(node,'delete <ids>','node.delete');leaf(node,'duplicate <ids>','node.duplicate',[['--dx <n>','X 偏移'],['--dy <n>','Y 偏移']]);
const edge=program.command('edge').description('连线');leaf(edge,'list','edge.list',[['--offset <n>','偏移'],['--limit <n>','每页 1 到 500']]);leaf(edge,'add <from> <to>','edge.add',[['--id <id>','连线 ID']]);leaf(edge,'delete [ids]','edge.delete',[['--all','删除所有连线']]);
const group=program.command('group');leaf(group,'create <ids>','group.create',[['--id <id>','分组 ID'],['--title <title>','组名']]);leaf(group,'ungroup <ids>','group.ungroup');leaf(group,'members <id> <ids>','group.members');
const layout=program.command('layout');leaf(layout,'align <ids>','layout.align',[['--align <mode>','left/center/right/top/middle/bottom']]);leaf(layout,'distribute <ids>','layout.distribute',[['--axis <axis>','horizontal/vertical']]);leaf(layout,'grid <ids>','layout.grid',[['--columns <n>','列数'],['--gap <n>','间距']]);
const selection=program.command('selection');leaf(selection,'get','selection.get');leaf(selection,'set <ids>','selection.set');leaf(selection,'clear','selection.clear');
const viewport=program.command('viewport');leaf(viewport,'get','viewport.get');leaf(viewport,'set','viewport.set',[['--x <n>','X'],['--y <n>','Y'],['--zoom <n>','缩放']]);
const history=program.command('history');for(const action of ['list','undo','redo'])leaf(history,action,'history.'+action);
const flow=program.command('flow');leaf(flow,'create','flow.create',[['--mode <mode>','text/image/video/audio'],['--prompt <text>','提示词'],['--prompt-file <file>','提示词文件'],['--model <id>','模型 ID'],['--reference <ids>','参考节点 ID'],['--title <title>','标题']]);
const asset=program.command('asset').description('工作区素材');
leaf(asset,'list','asset.list',[['--query <text>','关键词'],['--kind <kind>','类型'],['--limit <n>','页大小'],['--offset <n>','偏移']]);leaf(asset,'get <id>','asset.get');
leaf(asset,'import [file]','asset.import',[['--id <id>','ID'],['--title <title>','标题'],['--kind <kind>','类型'],['--text <text>','文本'],['--text-file <file>','文本文件'],['--source-url <url>','明确下载 HTTP(S) 素材']]);
leaf(asset,'insert <id>','asset.insert',[['--x <n>','X'],['--y <n>','Y']]);leaf(asset,'update <id>','asset.update',[['--title <text>','标题'],['--note <text>','备注']]);leaf(asset,'delete <id>','asset.delete');leaf(asset,'references <id>','asset.references');for(const cmd of ['export','preview'])leaf(asset,cmd+' <id>','asset.'+cmd,[['--output <file>','输出路径'],['--overwrite','允许覆盖输出']]);
const trash=program.command('trash');leaf(trash,'list','trash.list');leaf(trash,'restore <id>','trash.restore');leaf(trash,'purge <id>','trash.purge',[['--yes','确认永久删除记录']]);
const workspace=program.command('workspace');leaf(workspace,'stats','workspace.stats');
leaf(workspace,'cleanup','workspace.cleanup',[['--yes','确认清理未引用原件，默认仅预览'],['--limit <n>','候选显示上限']]);
leaf(workspace,'check','workspace.check');leaf(workspace,'backup','workspace.backup',[['--output <file>','完整私有备份'],['--overwrite','覆盖输出']]);leaf(workspace,'restore','workspace.restore',[['--input <file>','备份文件'],['--output <directory>','新的工作区目录']]);
const plugin=program.command('plugin');leaf(plugin,'list','plugin.list');leaf(plugin,'info <id>','plugin.info');leaf(plugin,'inspect','plugin.inspect',[['--file <file>','本地 npm tarball']]);for(const action of ['install','update'])leaf(plugin,action+' [name]','plugin.'+action,[['--package-version <version>','包版本'],['--file <file>','本地 npm tarball'],['--sha256 <hex>','校验包摘要']]);for(const action of ['enable','disable','remove'])leaf(plugin,action+' <id>','plugin.'+action);leaf(plugin,'registry','plugin.registry',[['--registry <url>','软件源 index.json 地址']]);
leaf(plugin,'tools [id]','plugin.tools');leaf(plugin,'call <name>','plugin.call',[['--binding <uuid>','工具目录返回的绑定'],['--args <json>','插件工具参数']]);
const prompt=program.command('prompt');leaf(prompt,'search','prompt.search',[['--query <text>','关键词'],['--offset <n>','偏移']]);leaf(prompt,'get <id>','prompt.get');leaf(prompt,'add','prompt.add',[['--id <id>','ID'],['--title <text>','标题'],['--text <text>','原文'],['--file <file>','UTF-8 文件']]);leaf(prompt,'update <id>','prompt.update',[['--title <text>','标题'],['--text <text>','原文'],['--file <file>','UTF-8 文件']]);leaf(prompt,'import','prompt.import',[['--input <file>','提示词包']]);leaf(prompt,'export','prompt.export',[['--output <file>','提示词包']]);
const model=program.command('model');leaf(model,'list','model.list',[['--capability <type>','text/image/audio/video']]);leaf(model,'protocols','model.protocols');leaf(model,'fetch <id>','model.fetch',[['--format <format>','openai/gemini']]);
const channel=program.command('channel');leaf(channel,'list','channel.list');leaf(channel,'add <id>','channel.add',[['--input <file>','单渠道 JSON']]);leaf(channel,'update <id>','channel.update',[['--input <file>','单渠道 JSON']]);leaf(channel,'import','channel.import',[['--input <file>','渠道 JSON']]);leaf(channel,'export','channel.export',[['--output <file>','输出，不含密钥']]);leaf(channel,'delete <id>','channel.delete');leaf(channel,'key <id>','channel.key',[['--env <name>','密钥环境变量'],['--file <file>','密钥文件']]);
const generate=program.command('generate');leaf(generate,'run <id>','generate.run',[['--model <id>','model list 的 ID'],['--mode <mode>','生成模式'],['--prompt <text>','提示词'],['--options <json>','生成参数']]);
const task=program.command('task');leaf(task,'list','task.list',[['--offset <n>','偏移'],['--limit <n>','每页 1 到 200']]);for(const action of ['get','results','cancel','resume','apply'])leaf(task,action+' <id>','task.'+action);leaf(task,'wait <id>','task.wait',[['--timeout <seconds>','等待时限']]);leaf(task,'watch <id>','task.watch',[['--interval <ms>','轮询间隔，默认 1000'],['--timeout <seconds>','0 表示持续监视']]);leaf(task,'export <id>','task.export',[['--output <file>','保存文本或媒体原件'],['--overwrite','允许覆盖输出']]);
const worker=program.command('worker');leaf(worker,'start','worker.start');leaf(worker,'stop','worker.stop');
leaf(program,'render','render',[['--output <file>','PNG/SVG/Markdown 输出'],['--ids <ids>','指定节点'],['--overwrite','覆盖输出']]);
const template=program.command('template');leaf(template,'capture','template.capture',[['--output <file>','模板文件'],['--ids <ids>','选定节点'],['--overwrite','覆盖输出']]);leaf(template,'apply','template.apply',[['--input <file>','模板文件'],['--params <json>','替换参数'],['--x <n>','X 偏移'],['--y <n>','Y 偏移']]);
const tool=program.command('tool');leaf(tool,'list','tool.list');leaf(tool,'call <name>','tool.call',[['--args <json>','工具 JSON 参数']]);
const client=program.command('client');leaf(client,'list','client.list');
const bridge=program.command('bridge');leaf(bridge,'install','bridge.install');
program.command('repl').description('固定目标交互会话，支持 JSONL 管道').action(async()=>{await startRepl(resolveTarget(program.opts(),await config()),registeredCommands.map(c=>c.command).filter(c=>c!=='task.watch'));});
program.command('completion <shell>').description('输出 powershell/bash/zsh 补全脚本').action(shell=>{const names=new Set<string>();const visit=(command:Command)=>{for(const c of command.commands){names.add(c.name());visit(c);}};visit(program);const script=completion(shell,[...names]);if(program.opts().json||program.opts().jsonl)emitControl('completion',{shell,script});else process.stdout.write(script);});
program.command('mcp').description('固定目标的 MCP stdio 服务').action(async()=>{const target=resolveTarget(program.opts(),await config());const {serveMcp}=await import('../mcp.js');await serveMcp(target);});
program.command('discover').description('查询实际命令、支持模式和已知限制').action(()=>emitControl('discover',{...discoverCommands(),commands:program.commands.map(c=>c.name()),cli:registeredCommands}));
program.command('schema [name]').description('查询命令或原生工具的参数类型与限制').action(name=>emitControl('schema',name?describeCommand(name):{tools:toolNames.map(name=>({name,description:toolDescriptions[name]})),commands:discoverCommands().catalog.map(c=>c.command)}));
program.command('doctor').description('检查运行依赖及明确目标的服务/文件状态').action(async()=>{const settings=await config(),opts=program.opts();const hasTarget=Boolean(settings.context||opts.document||opts.workspace||opts.url||opts.connection);const report=await diagnose(hasTarget?resolveTarget(opts,settings):undefined);emitControl('doctor',{...report,configFile:configFile(),cwd:process.cwd()});if(!report.ok)process.exitCode=3;});
const connect=program.command('connect');
connect.command('list').action(async()=>emitControl('connect.list',(await config()).connections));
connect.command('add <name>').action(async name=>{const target=resolveTarget(program.opts(),await config());if(target.mode!=='live'||!target.url||['__proto__','constructor','prototype'].includes(name))throw Error('INPUT_INVALID');const entry={url:target.url};await updateSettings(configFile(),c=>{c.connections[name]=entry;});emitControl('connect.add',{name,...entry});});
connect.command('remove <name>').action(async name=>{await updateSettings(configFile(),c=>{if(!Object.hasOwn(c.connections,name))throw Error('CONNECTION_NOT_FOUND');delete c.connections[name];});emitControl('connect.remove',{name,removed:true});});
connect.command('check <name>').action(async name=>{const connections=(await config()).connections;const url=Object.hasOwn(connections,name)?connections[name].url:undefined;if(!url)throw Error('CONNECTION_NOT_FOUND');const result=await executeCommand({command:'connection.check',target:{mode:'live',url}});emit(result);if(!result.ok)process.exitCode=exitCode(result.error!.code);});
const context=program.command('context');
context.command('get').action(async()=>emitControl('context.get',(await config()).context??null));
context.command('set').action(async()=>{const target=resolveTarget(program.opts(),await config());await updateSettings(configFile(),c=>{c.context=target;});emitControl('context.set',target);});
context.command('clear').action(async()=>{await updateSettings(configFile(),c=>{delete c.context;});emitControl('context.clear',{cleared:true});});
try{await program.parseAsync(process.argv);}catch(error){if((error as {code?:string}).code==='commander.helpDisplayed'||(error as {code?:string}).code==='commander.version'){}else{const info=errorInfo(error);emitControl('cli',undefined,info);process.exitCode=exitCode(info.code);}}
