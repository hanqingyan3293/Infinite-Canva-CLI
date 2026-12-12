import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {adaptModelExecution} from './model-adapter.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const source=path.join(root,'vendor/infinite-canvas');
const nl=String.fromCharCode(10),cr=String.fromCharCode(13);
const accessFile='packages/workbench/src/lib/plugins/ic-cli-project-access.ts';
const access=[
  "import { registerNativeProjectAccess, createNativeProjectManager, navigateNativeProject } from '@local/infinite-canvas-cli/browser';",
  "import { useCanvasStore } from '@workbench/stores/canvas/use-canvas-store';",
  "import { useAgentStore } from '@workbench/stores/use-agent-store';",
  '',
  'const release = registerNativeProjectAccess({',
  '    read: projectId => useCanvasStore.getState().openProject(projectId),',
  '    rename: (projectId, title) => {',
  '        const store = useCanvasStore.getState();',
  "        if (!store.openProject(projectId)) throw new Error('TARGET_MISMATCH');",
  '        store.renameProject(projectId, title);',
  '    },',
  '    projects: createNativeProjectManager(() => useCanvasStore.getState(), () => useAgentStore.getState().canvasContext?.snapshot.projectId, navigateNativeProject),',
  '});',
  'if (import.meta.hot) import.meta.hot.dispose(release);',
  '',
].join(nl);
const sessionFile='packages/server/src/canvas/session.ts';
const httpFile='packages/server/src/server/http.ts';
const runtimeFile='packages/workbench/src/lib/plugins/runtime.ts';
const indexFile='packages/server/src/index.ts';
const mcpFile='packages/workbench/src/components/agent/canvas-mcp-bridge.tsx';
const replacements={
  [mcpFile]:[['import { useEffect } from "react";','import { useEffect } from "react";'+nl+'import { useNavigate } from "react-router-dom";'+nl+"import { registerNativeNavigation } from '@local/infinite-canvas-cli/browser';"],['export function CanvasMcpBridge() {','export function CanvasMcpBridge() {'+nl+'    const navigate = useNavigate();'+nl+'    useEffect(() => registerNativeNavigation(navigate), [navigate]);']],
  [sessionFile]:[['    health() {',[
    '    listTargets() {',
    '        return [...this.clients.keys()].map(clientId => ({ clientId, projectId: this.states.get(clientId)?.projectId ?? null, title: this.states.get(clientId)?.title ?? null, active: clientId === this.activeClientId, pluginTools: this.pluginClients.has(clientId) }));',
    '    }','','    health() {',
  ].join(nl)]],
  [httpFile]:[['import { ModelTasks }',"import { nativeBridgeRoutes, NativeRouterHost } from '@local/infinite-canvas-cli';"+nl+'import { ModelTasks }'],['    if (options) mountStorage(app, options.storage);',[
    '    const modelTasks = options ? options.tasks ?? new ModelTasks(options.storage) : undefined;',
    '    const cliBridge = nativeBridgeRoutes(() => session.listTargets(), options && modelTasks ? { storage: options.storage, engine: modelTasks, hostFor: target => new NativeRouterHost(target, session) } : undefined);',
    '    app.locals.icCliBridge = cliBridge;',
    '    app.use(cliBridge);',
    '    if (options) mountStorage(app, options.storage);',
  ].join(nl)],['if (options) mountModels(app, options.storage, options.tasks ?? new ModelTasks(options.storage));','if (options && modelTasks) mountModels(app, options.storage, modelTasks);']],
  [indexFile]:[['    let tasks: ModelTasks | undefined;','    let cliBridge: { close(): Promise<void> } | undefined;'+nl+'    let tasks: ModelTasks | undefined;'],['                await tasks?.close();','                await cliBridge?.close();'+nl+'                await tasks?.close();'],['        http.on("request", createCanvasHttpApp(config, session, { storage, web: middleware, plugins, tasks }));',[
    '        const app = createCanvasHttpApp(config, session, { storage, web: middleware, plugins, tasks });',
    '        cliBridge = app.locals.icCliBridge;',
    '        http.on("request", app);',
  ].join(nl)]],
  [runtimeFile]:[['import { useThemeStore }',"import './ic-cli-project-access';"+nl+'import { useThemeStore }']],
};
const proposed=new Map([[accessFile,access],['packages/server/src/storage/records.ts',"export {readDiskJson,writeDiskJson} from '@local/infinite-canvas-cli/storage-records';"+nl]]);
const modelFile='packages/server/src/models/execute.ts';proposed.set(modelFile,adaptModelExecution((await readFile(path.join(source,modelFile),'utf8')).replaceAll(cr+nl,nl)));
for(const [file,edits]of Object.entries(replacements)){
  let text=await readFile(path.join(source,file),'utf8');text=text.replaceAll(cr+nl,nl);
  for(const [before,after]of edits){if(text.split(before).length!==2)throw Error('INTEGRATION_ANCHOR_CHANGED '+file);text=text.replace(before,after);}
  proposed.set(file,text);
}
const staging=path.join(root,'.test-data/integration-patch');await mkdir(staging,{recursive:true});
const exec=promisify(execFile);let patch='';
for(const [file,text]of proposed){
  const old=await readFile(path.join(source,file),'utf8').catch(e=>{if(e.code==='ENOENT')return '';throw e;});
  const before=path.join(staging,'before.txt'),after=path.join(staging,'after.txt');await writeFile(before,old.replaceAll(cr+nl,nl));await writeFile(after,text);
  let output;try{output=(await exec('git',['-c','core.quotePath=false','diff','--no-index','--no-color','--',before,after])).stdout;}catch(e){if(e.code!==1)throw e;output=e.stdout;}
  const lines=output.split(nl);const hunk=lines.findIndex(line=>line.startsWith('@@'));if(hunk<0)continue;
  patch+='diff --git a/'+file+' b/'+file+nl+(old?'':'new file mode 100644'+nl)+'--- '+(old?'a/'+file:'/dev/null')+nl+'+++ b/'+file+nl+lines.slice(hunk).join(nl);
}
await writeFile(path.join(root,'examples/native-host.patch'),patch);
process.stdout.write(JSON.stringify({patch:'examples/native-host.patch',files:[...proposed.keys()],applied:false})+nl);
