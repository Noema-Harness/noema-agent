/**
 * 权限决定：把 Noema 已有的三档设置翻译成宿主的一次权限请求回答。
 *
 * - read-only：一律拒绝（挑宿主的 reject 选项）；宿主只给 allow 选项时回 cancelled。
 * - allow：挑宿主的 allow 选项（常允许优先）；没有 allow 选项时回 cancelled。
 * - ask：交给人；没有处理器就是拒绝，绝不默认放行。
 */
import type { HostPermissionDecision, HostPermissionRequest } from './port.ts';

export type HostPermissionMode = 'read-only' | 'ask' | 'allow';

function pick(
  request: HostPermissionRequest,
  prefix: 'allow' | 'reject',
): string | null {
  const preferred = request.options.find(
    (option) => option.kind === `${prefix}_always`,
  );
  const fallback = request.options.find(
    (option) => option.kind === `${prefix}_once`,
  );
  return preferred?.id ?? fallback?.id ?? null;
}

export async function decidePermission(
  mode: HostPermissionMode,
  request: HostPermissionRequest,
  ask?: (request: HostPermissionRequest) => Promise<HostPermissionDecision>,
): Promise<HostPermissionDecision> {
  if (mode === 'allow') return { optionId: pick(request, 'allow') };
  if (mode === 'read-only') return { optionId: pick(request, 'reject') };
  if (!ask) return { optionId: null };
  return ask(request);
}
