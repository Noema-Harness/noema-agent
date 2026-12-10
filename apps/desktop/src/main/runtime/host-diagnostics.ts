/**
 * 把端口事件翻译成诊断记录。
 *
 * 宿主换了，诊断字段不能跟着换：产品关心的是"这一步是什么类型、成没成、花了多久"，
 * 不是宿主自己的事件名。工具分类用宿主报的 `toolKind`（ACP 的 read/edit/execute/…），
 * 不再靠工具名字符串猜。
 */

export type HostDiagnosticRecord = Readonly<{
  module: string;
  operation: string;
  status: string;
  details: Record<string, unknown>;
}>;

const TOOL_CATEGORY: Record<string, string> = {
  read: 'read',
  edit: 'write',
  delete: 'delete',
  move: 'move',
  execute: 'command',
  search: 'search',
  fetch: 'fetch',
  think: 'think',
  switch_mode: 'mode',
  other: 'other',
};

export function toolCategoryOf(toolKind: string): string {
  return TOOL_CATEGORY[toolKind] ?? 'other';
}

export function diagnosticForTool({
  toolCallId,
  title,
  status,
  toolKind,
}: {
  toolCallId: string;
  title: string;
  status: string;
  toolKind: string;
}): HostDiagnosticRecord {
  const finished = status === 'completed' || status === 'failed';
  return {
    module: 'host',
    operation: finished ? 'host.tool.completed' : 'host.tool.started',
    status: status === 'failed' ? 'failed' : finished ? 'completed' : 'started',
    details: {
      toolCallId: toolCallId.slice(0, 120),
      toolCategory: toolCategoryOf(toolKind),
      title: title.slice(0, 200),
    },
  };
}

/** 文件改动也要在诊断里留痕：路径保留，内容不进诊断。 */
export function diagnosticForFile({
  toolCallId,
  path,
  oldText,
  newText,
}: {
  toolCallId: string;
  path: string;
  oldText: string | null;
  newText: string;
}): HostDiagnosticRecord {
  return {
    module: 'host',
    operation: 'host.file.changed',
    status: 'observed',
    details: {
      toolCallId: toolCallId.slice(0, 120),
      path: path.slice(0, 400),
      changeKind: oldText === null ? 'created' : 'modified',
    },
  };
}

/** 回合结算：只有 accepted 算完成；其余状态按真实含义落库。 */
export function diagnosticForTurn(turn: {
  status: string;
  stopReason?: string;
  message?: string;
}): HostDiagnosticRecord {
  const status =
    turn.status === 'accepted'
      ? 'completed'
      : turn.status === 'interrupted'
        ? 'waiting'
        : 'failed';
  return {
    module: 'host',
    operation:
      turn.status === 'accepted' ? 'host.turn.completed' : 'host.turn.failed',
    status,
    details: {
      ...(turn.stopReason
        ? { stopReason: String(turn.stopReason).slice(0, 40) }
        : {}),
      ...(turn.message ? { message: String(turn.message).slice(0, 400) } : {}),
    },
  };
}
