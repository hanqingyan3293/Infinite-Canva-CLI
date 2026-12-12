import type {CanvasDocument} from '../contracts.js';
export {createNativeProjectManager} from './project-manager.js';

/** Register the workbench's own project store, without alternate persistence. */
export interface NativeProjectAccess {
  read(projectId:string):CanvasDocument|null;
  rename(projectId:string,title:string):void|Promise<void>;
  projects?(input:{action:'list'|'create'|'open'|'close';id?:string;title?:string;requestId:string;expectedProjectId?:string|null},signal?:AbortSignal):Promise<unknown>;
}
const key=Symbol.for('ic-canvas.native-project-access.v1');
const registry=globalThis as unknown as Record<symbol,NativeProjectAccess|undefined>;
export function registerNativeProjectAccess(access:NativeProjectAccess){
  const previous=registry[key];registry[key]=access;
  return ()=>{if(registry[key]===access)registry[key]=previous;};
}
export function nativeProjectAccess(){return registry[key];}
const navigationKey=Symbol.for('ic-canvas.native-navigation.v1');
const navigationRegistry=globalThis as unknown as Record<symbol,((route:string)=>void)|undefined>;
export function registerNativeNavigation(navigate:(route:string)=>void){navigationRegistry[navigationKey]=navigate;return ()=>{if(navigationRegistry[navigationKey]===navigate)delete navigationRegistry[navigationKey];};}
export function navigateNativeProject(projectId?:string){
  const navigate=navigationRegistry[navigationKey];if(!navigate)throw Error('HOST_NAVIGATION_UNAVAILABLE');
  // Let the native tool channel acknowledge before route scope disposal.
  setTimeout(()=>navigate(projectId?'/canvas/'+encodeURIComponent(projectId):'/canvas'),100);
}
