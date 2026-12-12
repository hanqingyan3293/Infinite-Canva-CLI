import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { executeCommand } from '../core/commands.js';
import { errorInfo, invariant } from '../core/errors.js';
import type { Target, JsonObject, MutationOptions } from '../contracts.js';

export async function startRepl(initialTarget:Target,commands:string[]){
  const interactive=Boolean(process.stdin.isTTY&&process.stderr.isTTY);
  const rl=createInterface({input:process.stdin,output:process.stderr,terminal:interactive,historySize:100,
    completer:(line:string):[string[],string]=>{const prefix=line.trimStart();return [commands.filter(c=>c.startsWith(prefix)),prefix];}});
  const target=Object.freeze({...initialTarget});const history:Array<{command:string;ok:boolean;at:string}>=[];
  const emit=(data:unknown)=>process.stdout.write(JSON.stringify(data)+'\n');
  let active:AbortController|undefined;
  const interrupt=()=>{if(active)active.abort();else rl.close();};rl.on('SIGINT',interrupt);
  if(interactive){process.stderr.write('Infinite Canvas 会话。输入 node.list 或 node.add {"type":"text","text":"你好"}。.help 查看帮助，.exit 退出。\n');rl.setPrompt('ic> ');rl.prompt();}
  try{
    for await(const raw of rl){
      const line=raw.trim();if(!line){if(interactive)rl.prompt();continue;}if(line==='.exit'||line==='.quit')break;
      if(line==='.help')emit({commands,syntax:'command.name {"input":"value"} or {"command":"node.list","input":{},"options":{}}',controls:['.help','.target','.history','.exit']});
      else if(line==='.target')emit({target});
      else if(line==='.history')emit({entries:history});
      else{
        let command='repl';active=new AbortController();
        try{
          let input:JsonObject={};let options:MutationOptions={};
          if(line.startsWith('{')){const request=JSON.parse(line);command=request.command;input=request.input??{};options=request.options??{};invariant(!request.target,'TARGET_CONFLICT','REPL 使用固定启动目标；请开启新会话以切换');}
          else{const split=line.indexOf(' ');command=split<0?line:line.slice(0,split);input=split<0?{}:JSON.parse(line.slice(split+1));}
          invariant(typeof command==='string'&&commands.includes(command),'UNKNOWN_COMMAND','未知命令；输入 .help 查看');
          invariant(input&&typeof input==='object'&&!Array.isArray(input)&&options&&typeof options==='object'&&!Array.isArray(options),'INPUT_INVALID','input/options 必须是 JSON 对象');
          invariant(!['project.open','project.select'].includes(command)||input.id===target.projectId,'TARGET_CONFLICT','REPL 固定启动目标；切换项目请开启新会话');
          const result=await executeCommand({command,input,target,options:{...options,signal:active.signal}});emit(result);history.push({command,ok:result.ok,at:new Date().toISOString()});
        }catch(error){emit({schemaVersion:'ic-canvas/1',ok:false,command,mode:target.mode,target,requestId:randomUUID(),warnings:[],error:errorInfo(error)});history.push({command,ok:false,at:new Date().toISOString()});}
        finally{active=undefined;if(history.length>100)history.shift();}
      }
      if(interactive)rl.prompt();
    }
  }finally{rl.close();}
}

export function completion(shell:string,words:string[]){
  const safe=words.filter(w=>/^[a-z][a-z0-9.-]*$/.test(w));
  if(shell==='powershell')return "Register-ArgumentCompleter -Native -CommandName ic-canvas -ScriptBlock { param($wordToComplete,$commandAst,$cursorPosition) @("+safe.map(w=>"'"+w+"'").join(',')+") | Where-Object { $_ -like ($wordToComplete + '*') } | ForEach-Object { [System.Management.Automation.CompletionResult]::new($_,$_, 'ParameterValue', $_) } }\n";
  if(shell==='bash')return "complete -W '"+safe.join(' ')+"' ic-canvas\n";
  if(shell==='zsh')return "#compdef ic-canvas\ncompdef '_arguments \"*:command:("+safe.join(' ')+")\"' ic-canvas\n";
  invariant(false,'INPUT_INVALID','支持 powershell、bash 或 zsh');
}
