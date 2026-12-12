import {cloneNodeForCopy} from '../../vendor/infinite-canvas/packages/workbench/src/lib/canvas/node-copy.js';
import type {CanvasNodeData} from '../contracts.js';
/** Detach runtime bindings when content becomes another node or project. */
export function copyNode(node:CanvasNodeData):CanvasNodeData{
  const next=cloneNodeForCopy(structuredClone(node));
  if(next.metadata){next.metadata={...next.metadata};delete next.metadata.icCanvasTaskIds;delete next.metadata.icCanvasResultOutcomes;}
  return next;
}
