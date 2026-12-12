import type { CanvasDocument } from '../vendor/infinite-canvas/packages/shared/src/canvas/schema/canvas.js';
export type { CanvasDocument, CanvasNodeData, CanvasConnection } from '../vendor/infinite-canvas/packages/shared/src/canvas/schema/canvas.js';
export type Mode = 'live' | 'workspace' | 'document';
export type JsonObject = Record<string, unknown>;
export type Operation = { type: string; [key: string]: unknown };
export type Target = { mode: Mode; projectId?: string; clientId?: string; url?: string; workspace?: string; file?: string };
export type CanvasState = { document: CanvasDocument; revision: string; selectedNodeIds: string[]; viewport: { x: number; y: number; k: number } };
export type MutationOptions = { expectedRevision?: string; requestId?: string; dryRun?: boolean; signal?: AbortSignal; requestFingerprint?:string };
export type ChangeReceipt = { revision: string; previousRevision: string; requestId: string; replayed?: boolean; dryRun?: boolean; changes: JsonObject; saved: boolean };
/** The host owns authorization, transaction boundaries, durable save and task identity. */
export interface CanvasHost {
  readonly target: Target;
  read(signal?: AbortSignal): Promise<CanvasState>;
  apply(operations: Operation[], options?: MutationOptions): Promise<ChangeReceipt>;
  history(action: 'list' | 'undo' | 'redo', options?: MutationOptions): Promise<unknown>;
  flush?(options?:MutationOptions):Promise<{revision:string;saved:boolean}>;
  readResource?(collection:'images'|'media',key:string):Promise<{bytes:Uint8Array;mimeType:string}|null>;
  close(): Promise<void>;
}
export type CommandRequest = { command: string; input?: JsonObject; target: Target; options?: MutationOptions };
export type CommandResult = { schemaVersion: 'ic-canvas/1'; ok: boolean; command: string; mode: Mode; target: Target; requestId: string; data?: unknown; warnings: string[]; error?: { code: string; message: string; details?: unknown } };
