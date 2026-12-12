import { build } from 'esbuild';
import { mkdir, writeFile,readFile } from 'node:fs/promises';
import {gzipSync} from 'node:zlib';
import {packTar} from 'modern-tar';
import path from 'node:path';
import { declarations } from './declarations.mjs';
import {adaptModelExecution} from './model-adapter.mjs';
const root = process.cwd();
await mkdir('dist', { recursive: true });
await mkdir('artifacts', { recursive: true });
const result = await build({
  entryPoints: ['src/index.ts', 'src/contracts.ts', 'src/cli/main.ts', 'src/worker.ts', 'src/mcp.ts', 'src/adapters/storage-records.ts', 'src/adapters/model-results.ts'], outdir: 'dist', outbase: 'src',
  bundle: true, platform: 'node', target: 'node22', format: 'esm', sourcemap: true, metafile: true,
  packages: 'external',
  alias: { '@infinite-canvas/shared': path.join(root, 'vendor/infinite-canvas/packages/shared/src'), '@infinite-canvas/model-runtime': path.join(root, 'vendor/infinite-canvas/packages/model-runtime/src') },
  plugins: [{ name: 'upstream-adapters', setup(builder) { builder.onResolve({ filter: /utils\/logger\.js$/ }, () => ({ path: path.join(root, 'src/adapters/upstream-logger.ts') })); builder.onResolve({filter:/^\.\/records\.js$/},args=>args.importer.replaceAll('\\','/').endsWith('/server/src/storage/fs-storage.ts')?{path:path.join(root,'src/adapters/storage-records.ts')}:undefined); builder.onLoad({filter:/server[\\/]src[\\/]models[\\/]execute[.]ts$/},async args=>({contents:adaptModelExecution((await readFile(args.path,'utf8')).replaceAll('\r\n','\n')),loader:'ts'})); } }],
});
await writeFile('artifacts/build-inputs.json', JSON.stringify(result.metafile, null, 2));
await declarations(root);
await build({entryPoints:['src/browser/host-access.ts'],outfile:'dist/browser-host.js',bundle:true,platform:'browser',target:'es2022',format:'esm'});
await mkdir('dist/native-plugin',{recursive:true});
await build({entryPoints:['src/browser/native-plugin.ts'],outfile:'dist/native-plugin/client.js',bundle:true,platform:'browser',target:'es2022',format:'esm',alias:{'@infinite-canvas/shared':path.join(root,'vendor/infinite-canvas/packages/shared/src'),'@infinite-canvas/plugin-sdk':path.join(root,'vendor/infinite-canvas/packages/plugin-sdk/src')},plugins:[{name:'native-host-react',setup(builder){builder.onResolve({filter:/^react$/},()=>({path:'react',namespace:'native-host'}));builder.onLoad({filter:/.*/,namespace:'native-host'},()=>({contents:'export const {isValidElement}=globalThis.InfiniteCanvasRuntime.React;'}));}}]});
await writeFile('dist/native-plugin/package.json',JSON.stringify({name:'canvas-plugin-ic-cli-bridge',version:'0.1.0',license:'MIT'}));
const pluginFiles=await Promise.all(['client.js','package.json'].map(async file=>{const bytes=await readFile(path.join('dist/native-plugin',file));return {header:{name:'package/'+file,size:bytes.length,type:'file'},body:bytes};}));
await writeFile('dist/ic-cli-bridge.tgz',gzipSync(await packTar(pluginFiles)));
await import('./catalog.mjs');
