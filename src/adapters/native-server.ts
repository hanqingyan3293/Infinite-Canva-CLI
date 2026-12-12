import type {ServerResponse,IncomingMessage} from 'node:http';
import {NativeCommandService,type NativeCommandServices,nativeServiceCommands} from './native-commands.js';
import {errorInfo} from '../core/errors.js';
import type {CommandRequest} from '../contracts.js';
export type NativeClient={clientId:string;projectId:string|null;title:string|null;active:boolean;pluginTools:boolean};
export function nativeBridgeRoutes(listClients:()=>NativeClient[],services?:NativeCommandServices){
  const commands=services?new NativeCommandService(services):undefined;
  const middleware=(request:IncomingMessage,response:ServerResponse,next:()=>void)=>{
    const route=request.url?.split('?')[0];if(!route?.startsWith('/ic-canvas/v1/'))return next();
    const host=request.headers.host??'';let hostname='';try{hostname=new URL('http://'+host).hostname;}catch{}
    if(!['127.0.0.1','localhost','[::1]'].includes(hostname)||request.headers.origin&&request.headers.origin!=='http://'+host){response.writeHead(403);response.end();return;}
    if(route==='/ic-canvas/v1/command'&&request.method==='POST'&&commands){
      const controller=new AbortController();response.once('close',()=>{if(!response.writableEnded)controller.abort();});
      void (async()=>{try{
        const chunks:Buffer[]=[];let size=0;for await(const chunk of request){size+=chunk.length;if(size>1024*1024)throw Error('INPUT_TOO_LARGE');chunks.push(chunk);}
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8')) as CommandRequest;body.options={...body.options,signal:controller.signal};
        const result=await commands.execute(body);if(!response.destroyed){response.setHeader('Content-Type','application/json');response.end(JSON.stringify(result));}
      }catch(error){if(!response.destroyed){response.writeHead(400,{'content-type':'application/json'});response.end(JSON.stringify({ok:false,error:errorInfo(error)}));}}})();return;
    }
    if(request.method!=='GET'||!['/ic-canvas/v1/clients','/ic-canvas/v1/capabilities'].includes(route))return next();
    response.setHeader('Content-Type','application/json');response.setHeader('Cache-Control','no-store');
    response.end(JSON.stringify(route.endsWith('/clients')?{clients:listClients()}:{bridge:true,version:1,transport:'native-plugin-tools',capabilities:['read','apply','history','revision','flush'],commands:commands?nativeServiceCommands:[],clients:listClients()}));
  };
  return Object.assign(middleware,{close:async()=>{await commands?.close();}});
}
