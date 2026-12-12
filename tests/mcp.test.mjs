import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

test('MCP stdio child process shares CLI target, editing and error semantics',async t=>{
  const directory=await mkdtemp(path.join(os.tmpdir(),'ic-mcp-中文 '));const document=path.join(directory,'canvas.json');const cli=path.resolve(import.meta.dirname,'../bin/ic-canvas.mjs');
  const transport=new StdioClientTransport({command:process.execPath,args:[cli,'--document',document,'mcp'],cwd:directory,stderr:'pipe'});const client=new Client({name:'ic-test-client',version:'1.0.0'});
  let stderr='';transport.stderr?.on('data',chunk=>stderr+=chunk);
  t.after(async()=>{await client.close();await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  await client.connect(transport);const tools=await client.listTools();assert.ok(tools.tools.some(tool=>tool.name==='canvas_command'));
  assert.ok(tools.tools.some(tool=>tool.name==='canvas_discover'));assert.ok(tools.tools.some(tool=>tool.name==='canvas_schema'));
  const catalog=await client.callTool({name:'canvas_discover',arguments:{}});assert.equal(JSON.parse(catalog.content[0].text).target.file,document);
  const schema=await client.callTool({name:'canvas_schema',arguments:{name:'node.add'}});assert.equal(JSON.parse(schema.content[0].text).input.properties.width.type,'number');
  const call=async(command,input={})=>{const response=await client.callTool({name:'canvas_command',arguments:{command,input}});const text=response.content.find(c=>c.type==='text')?.text;assert.ok(text,JSON.stringify(response));return {response,result:JSON.parse(text)};};
  const created=await call('project.create',{id:'mcp-scene',title:'MCP canvas'});assert.equal(created.result.ok,true,stderr);
  const added=await call('node.add',{id:'mcp-node',type:'text',text:'MCP 原文'});assert.equal(added.result.ok,true);assert.equal(added.result.target.file,document);
  const read=await call('project.get');assert.equal(read.result.data.document.nodes[0].metadata.content,'MCP 原文');
  const typo=await call('node.add',{text:'bad input',widht:100});assert.equal(typo.result.ok,false);assert.equal(typo.result.error.code,'INPUT_INVALID');assert.ok(typo.result.error.details.some(issue=>issue.code==='unrecognized_keys'));
  const invalid=await call('missing.command');assert.equal(invalid.result.ok,false);assert.equal(invalid.response.isError,true);assert.equal(invalid.result.error.code,'UNKNOWN_COMMAND');
});
