import ts from 'typescript';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

export async function declarations(root){
  const config=ts.readConfigFile(path.join(root,'tsconfig.json'),ts.sys.readFile);
  if(config.error)throw Error(ts.flattenDiagnosticMessageText(config.error.messageText,'\n'));
  const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,root);
  const outDir=path.join(root,'types');const outputs=[];
  const program=ts.createProgram(parsed.fileNames,{...parsed.options,noEmit:false,declaration:true,emitDeclarationOnly:true,outDir,rootDir:root});
  const result=program.emit(undefined,(file,source)=>{
    if(!file.endsWith('.d.ts'))return;
    const rewrite=(specifier)=>{
      const match=specifier.match(/^@infinite-canvas\/(shared|model-runtime|plugin-sdk)(?:\/(.*))?$/);if(!match)return specifier;
      const target=path.join(outDir,'vendor/infinite-canvas/packages',match[1],'src',(match[2]??'index').replace(/\.js$/,'')+'.js');
      const relative=path.relative(path.dirname(file),target).replaceAll('\\','/');return relative.startsWith('.')?relative:'./'+relative;
    };
    const rewritten=source.replace(/(['"])(@infinite-canvas\/(?:shared|model-runtime|plugin-sdk)(?:\/[^'"]+)?)\1/g,(_all,quote,specifier)=>quote+rewrite(specifier)+quote);
    outputs.push({file,source:rewritten});
  });
  const errors=[...ts.getPreEmitDiagnostics(program),...result.diagnostics].filter(d=>d.category===ts.DiagnosticCategory.Error);
  if(errors.length)throw Error(ts.formatDiagnosticsWithColorAndContext(errors,{getCurrentDirectory:()=>root,getCanonicalFileName:f=>f,getNewLine:()=> '\n'}));
  for(const output of outputs){await mkdir(path.dirname(output.file),{recursive:true});await writeFile(output.file,output.source);}
}
