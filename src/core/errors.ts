export class CanvasError extends Error {
  constructor(readonly code: string, message: string, readonly details?: unknown) { super(message); this.name = 'CanvasError'; }
}
export function invariant(condition: unknown, code: string, message: string, details?: unknown): asserts condition {
  if (!condition) throw new CanvasError(code, message, details);
}
export function errorInfo(value: unknown) {
  if (value instanceof CanvasError) return { code: value.code, message: value.message, ...(value.details === undefined ? {} : { details: value.details }) };
  if(value instanceof SyntaxError)return {code:'INPUT_INVALID',message:'JSON 输入格式无效，请使用 UTF-8 JSON 文件或检查引号。'};
  if (value instanceof Error && value.name === 'AbortError') return { code: 'CANCELLED', message: '操作已停止；已提交的生成须另查任务状态。' };
  const error = (value??{}) as { code?: string; message?: string; name?:string; issues?:unknown };
  if(error.name==='ZodError')return {code:'INPUT_INVALID',message:'输入不符合数据合同。',details:error.issues};
  if(error.code?.startsWith('commander.'))return {code:'INPUT_INVALID',message:error.message??'命令参数无效。'};
  return { code: error.code ?? (/^[A-Z][A-Z0-9_]+$/.test(error.message ?? '') ? error.message! : 'OPERATION_FAILED'), message: error.message ?? String(value) };
}
export function exitCode(code: string): number {
  if (code === 'CANCELLED') return 130;
  if (/CONFLICT|STALE|CHANGED|LOCKED/.test(code)) return 4;
  if (/TIMEOUT/.test(code)) return 7;
  if (/PARTIAL/.test(code)) return 6;
  if (/INPUT|ARGUMENT|INVALID|UNKNOWN_COMMAND/.test(code)) return 2;
  if (/CONNECT|CONFIG|TARGET|NOT_FOUND|DISCONNECTED/.test(code)) return 3;
  return 5;
}
