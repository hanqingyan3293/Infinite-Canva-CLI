const randomUUID=()=>globalThis.crypto.randomUUID();
import { canvasDocumentSchema, type CanvasDocument, type CanvasNodeData } from '../../vendor/infinite-canvas/packages/shared/src/canvas/schema/canvas.js';
import { applyOps, type CanvasDocumentOp } from '../../vendor/infinite-canvas/packages/shared/src/canvas/ops/apply.js';
import { buildCanvasToolRequest } from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/operations.js';
import { compactCanvasState, readCanvasNodes } from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/tools.js';
import type { CanvasSnapshot } from '../../vendor/infinite-canvas/packages/shared/src/canvas/tools/types.js';
import type { CanvasState, Operation, JsonObject } from '../contracts.js';
import { invariant } from './errors.js';
import { digest } from './hash.js';
export function validateDocument(value: unknown): CanvasDocument {
  const checked = canvasDocumentSchema.safeParse(value);
  invariant(checked.success, 'DOCUMENT_INVALID', '不是有效的 Infinite Canvas v1 文档', checked.success ? undefined : checked.error.issues);
  const document = value as CanvasDocument;
  invariant(document.id && document.nodes.length <= 5000 && document.connections.length <= 10000, 'DOCUMENT_INVALID', '项目 ID、节点或连线数量无效');
  applyOps(document, []);
  return document;
}
export function newDocument(title: string, id = 'canvas_' + randomUUID().replaceAll('-', '')): CanvasDocument {
  const now = new Date().toISOString();
  return { schemaVersion: 1, id, title, createdAt: now, updatedAt: now, nodes: [], connections: [] };
}
export function stateOf(document: CanvasDocument): CanvasState {
  const extra = document as JsonObject;
  const viewport = extra.viewport as CanvasState['viewport'] | undefined;
  return { document, revision: digest(document), selectedNodeIds: Array.isArray(extra.selectedNodeIds) ? extra.selectedNodeIds as string[] : [], viewport: viewport ?? { x: 0, y: 0, k: 1 } };
}
export function selectDocument(document:CanvasDocument,ids:string[]):CanvasDocument{
  const selected=new Set(ids);invariant(selected.size>0&&[...selected].every(id=>document.nodes.some(n=>n.id===id)),'NODE_NOT_FOUND','选定节点不存在或列表为空');
  for(const node of document.nodes)if(node.metadata?.groupId&&selected.has(node.metadata.groupId))selected.add(node.id);
  const nodes=document.nodes.filter(n=>selected.has(n.id)).map(n=>n.metadata?.groupId&&!selected.has(n.metadata.groupId)?{...n,metadata:{...n.metadata,groupId:undefined}}:n);
  return validateDocument({...document,nodes,connections:document.connections.filter(e=>selected.has(e.fromNodeId)&&selected.has(e.toNodeId))});
}
export function snapshot(state: CanvasState): CanvasSnapshot { return { projectId: state.document.id, title: state.document.title, nodes: state.document.nodes, connections: state.document.connections, selectedNodeIds: state.selectedNodeIds, viewport: state.viewport }; }
export function inspectState(state: CanvasState, input: JsonObject = {}) {const offset=Number(input.offset??0);invariant(Number.isInteger(offset)&&offset>=0,'INPUT_INVALID','offset 必须为非负整数');const result=compactCanvasState(snapshot(state),{...input,offset});const connectionOffset=Number(input.connectionOffset??0);invariant(Number.isInteger(connectionOffset)&&connectionOffset>=0,'INPUT_INVALID','connectionOffset 必须为非负整数');return {...result,...('connections'in result?{connectionCount:result.connections!.length,connections:result.connections!.slice(connectionOffset,connectionOffset+500),...(result.connections!.length>connectionOffset+500?{connectionsTruncated:true,nextConnectionOffset:connectionOffset+500}:{})}:{}),selectedNodeIds:result.selectedNodeIds.slice(0,200),selectedNodeCount:result.selectedNodeIds.length,revision:state.revision}; }
export function nodeDetails(state: CanvasState, ids: string[]) {invariant(ids.length>0&&ids.length<=50,'INPUT_INVALID','一次读取 1 到 50 个节点'); return { ...readCanvasNodes(snapshot(state), ids), revision: state.revision }; }
export function changes(before: CanvasDocument, after: CanvasDocument): JsonObject {
  const a = new Map(before.nodes.map(n => [n.id, n])); const b = new Map(after.nodes.map(n => [n.id, n]));
  const beforeEdges=new Set(before.connections.map(e=>e.id)),afterEdges=new Set(after.connections.map(e=>e.id));
  return {
    createdNodeIds: after.nodes.filter(n => !a.has(n.id)).map(n => n.id),
    changedNodeIds: after.nodes.filter(n => a.has(n.id) && digest(a.get(n.id)) !== digest(n)).map(n => n.id),
    deletedNodeIds: before.nodes.filter(n => !b.has(n.id)).map(n => n.id),
    addedConnections: after.connections.filter(e => !beforeEdges.has(e.id)),
    deletedConnectionIds: before.connections.filter(e => !afterEdges.has(e.id)).map(e => e.id),
    ...(before.title === after.title ? {} : { title: { before: before.title, after: after.title } }),
    ...(digest(before.viewport) === digest(after.viewport) ? {} : { viewport: after.viewport }),
    ...(digest(before.selectedNodeIds) === digest(after.selectedNodeIds) ? {} : { selectedNodeIds: after.selectedNodeIds }),
  };
}
/** Normalize friendly operations, then delegate graph semantics to upstream applyOps. */
export function editDocument(input: CanvasDocument, operations: Operation[]): CanvasDocument {
  invariant(Array.isArray(operations) && operations.length <= 200, 'INPUT_INVALID', '一次最多 200 个操作');
  let document = structuredClone(input);
  for (const operation of operations) {
    invariant(operation && typeof operation.type === 'string', 'INPUT_INVALID', '操作需要 type');
    const op = structuredClone(operation);
    if (op.type === 'set_viewport') {
      const v = op.viewport as CanvasState['viewport']; invariant(v && [v.x, v.y, v.k].every(Number.isFinite) && v.k > 0, 'INPUT_INVALID', '视口无效');
      document = { ...document, viewport: v }; continue;
    }
    if (op.type === 'select_nodes') {
      const ids = op.ids as string[]; invariant(Array.isArray(ids) && ids.every(id => document.nodes.some(n => n.id === id)), 'NODE_NOT_FOUND', '选区包含不存在的节点');
      document = { ...document, selectedNodeIds: [...new Set(ids)] }; continue;
    }
    if (op.type === 'rename_project') { invariant(typeof op.title === 'string' && op.title.trim(), 'INPUT_INVALID', '标题不能为空'); document = { ...document, title: op.title as string }; continue; }
    invariant(op.type !== 'run_generation', 'GENERATION_REQUIRES_TASK', '生成须使用 generate run；编辑事务不隐式提交推理');
    let normalized: CanvasDocumentOp;
    let rawNode: CanvasNodeData | undefined;
    if (op.type === 'add_node') {
      rawNode = (op.node ?? { id: op.id ?? 'node_' + randomUUID().replaceAll('-', ''), type: op.nodeType ?? 'text', title: op.title ?? '', position: op.position ?? { x: op.x ?? 0, y: op.y ?? 0 }, width: op.width ?? 340, height: op.height ?? 240, metadata: op.metadata ?? {} }) as CanvasNodeData;
      normalized = { type: 'add_node', node: rawNode };
    } else if (op.type === 'connect_nodes') normalized = { type: 'connect_nodes', connection: (op.connection ?? { id: op.id ?? 'edge_' + randomUUID().replaceAll('-', ''), fromNodeId: op.fromNodeId, toNodeId: op.toNodeId }) as { id: string; fromNodeId: string; toNodeId: string } };
    else if (op.type === 'delete_node' || op.type === 'delete_connections') normalized = { ...op, ids: op.ids ?? (op.id ? [op.id] : []) } as CanvasDocumentOp;
    else if (op.type === 'group_nodes') normalized = { ...op, id: op.id ?? 'group_' + randomUUID().replaceAll('-', ''), title: op.title ?? '分组' } as CanvasDocumentOp;
    else {
      invariant(['update_node','move_nodes','ungroup_nodes','set_group_members','replace_graph'].includes(op.type), 'INPUT_INVALID', '未知编辑操作：' + op.type);
      normalized = op as CanvasDocumentOp;
    }
    const before = new Map(document.nodes.map(n => [n.id, n]));
    document = applyOps(document, [normalized]);
    // Upstream schemas strip top-level extension fields on newly parsed nodes. Preserve them at the boundary.
    document = { ...document, nodes: document.nodes.map(n => ({ ...(before.get(n.id) ?? (rawNode?.id === n.id ? rawNode : {})), ...n })) };
  }
  return validateDocument({ ...document, updatedAt: new Date().toISOString() });
}
export function flowOperations(state: CanvasState, input: JsonObject,requestId?:string): Operation[] {
  invariant(!input.autoRun, 'INPUT_INVALID', '创建流程与提交生成分开进行');
  let sequence=0;const request = buildCanvasToolRequest('canvas_create_generation_flow', input, snapshot(state),requestId?()=>digest([requestId,sequence++]).slice(0,32):randomUUID);
  return request.input.ops as Operation[];
}
