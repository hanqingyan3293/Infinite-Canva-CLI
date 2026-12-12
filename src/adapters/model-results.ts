import path from 'node:path';
import type {ModelAsset} from '../../vendor/infinite-canvas/packages/shared/src/model-http.js';
import {writeDiskJson,readDiskJson} from './storage-records.js';
import {describeMedia} from '../core/resources.js';
import {invariant} from '../core/errors.js';
export async function validateModelMedia(bytes:Buffer,kind:'image'|'audio'|'video'){const actual=await describeMedia(bytes);invariant(actual.kind===kind,'MODEL_RESULT_INVALID','模型结果实际媒体类型不符');}
export type ModelOutcome={index:number;status:'success';result:ModelAsset}|{index:number;status:'failed';code:string};
function receiptFile(directory:string,taskId:string){if(!/^[a-zA-Z0-9_-]{1,120}$/.test(taskId))throw Error('TASK_ID_INVALID');return path.join(directory,'private/ic-canvas/task-results',taskId+'.json');}
export async function modelOutcomes(directory:string,taskId:string){return readDiskJson<{taskId:string;outcomes:ModelOutcome[]}>(receiptFile(directory,taskId));}
export async function settleModelResults(directory:string,taskId:string|undefined,results:PromiseSettledResult<ModelAsset>[],expected=results.length){
  if(!taskId)return results.map(item=>{if(item.status==='rejected')throw item.reason;return item.value;});
  const outcomes:ModelOutcome[]=Array.from({length:Math.max(results.length,expected)},(_,index)=>{
    const item=results[index];return item?.status==='fulfilled'?{index,status:'success',result:item.value}:{index,status:'failed',code:String(item?.status==='rejected'&&typeof item.reason?.code==='string'?item.reason.code:'MODEL_RESULT_MISSING')};
  });
  await writeDiskJson(receiptFile(directory,taskId),{taskId,outcomes});
  const successful=outcomes.flatMap(item=>item.status==='success'?[item.result]:[]);
  if(!successful.length){const failed=results.find(item=>item.status==='rejected');if(failed?.status==='rejected')throw failed.reason;throw Error('MODEL_RESULT_MISSING');}
  return successful;
}
