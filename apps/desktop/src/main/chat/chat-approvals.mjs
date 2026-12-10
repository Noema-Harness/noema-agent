/**
 * 执行审批队列：把宿主的权限请求变成"等人回答"的一条记录。
 *
 * 三条规则（和宿主一致）：
 * - 请求先记录为 running，答案回来再记录完成/拒绝；
 * - 超时按拒绝处理，不默认放行；
 * - 关停时把等待中的请求一律按拒绝解决，回合不会挂着。
 *
 * 这里不碰存储和界面细节，只通过注入的 `record` / `emit` 交给调用方。
 */

const DEFAULT_TIMEOUT_MS = 120_000;

export function createApprovalQueue({
  record,
  emit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const pending = new Map();

  return {
    get size() {
      return pending.size;
    },

    /** 请求审批；resolve 的内容是宿主选项 id（null = 拒绝）。 */
    async request({ messageId, roomId, request }) {
      const approvalId = `${messageId}:${request.requestId}`;
      const options = (request.options ?? []).map((option) => ({
        id: option.id,
        label: option.label,
        kind: option.kind,
      }));
      const key = `approval:${request.requestId}`;
      // 先把等待登记好，再记录与推送：界面点击可能比推送回得还快。
      const answer = new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (!pending.has(approvalId)) return;
          pending.delete(approvalId);
          resolve({ optionId: null, timedOut: true });
        }, timeoutMs);
        timer.unref?.();
        pending.set(approvalId, {
          settle: (optionId) => {
            clearTimeout(timer);
            resolve({ optionId, timedOut: false });
          },
        });
      });
      record({
        messageId,
        key,
        kind: 'approval',
        name: request.title,
        status: 'running',
        detail: options.map((option) => option.label).join(' / '),
      });
      emit({
        type: 'chat-approval',
        approvalId,
        roomId,
        messageId,
        title: request.title,
        options,
      });

      const settled = await answer;

      const chosen =
        options.find((option) => option.id === settled.optionId) ?? null;
      record({
        messageId,
        key,
        kind: 'approval',
        name: request.title,
        status: chosen ? 'completed' : 'failed',
        detail: chosen
          ? chosen.label
          : settled.timedOut
            ? '超时未确认；按拒绝处理'
            : '已拒绝',
      });
      emit({
        type: 'chat-approval-resolved',
        approvalId,
        roomId,
        messageId,
        optionId: chosen?.id ?? null,
        label: chosen?.label ?? null,
        timedOut: Boolean(settled.timedOut),
      });
      return { optionId: chosen?.id ?? null };
    },

    /** 用户回答；找不到等待中的请求就返回 false。 */
    respond(approvalId, optionId = null) {
      const target = pending.get(String(approvalId ?? ''));
      if (!target) return false;
      pending.delete(String(approvalId));
      target.settle(optionId ?? null);
      return true;
    },

    /** 关停：一律按拒绝。 */
    settleAll() {
      for (const [approvalId, target] of [...pending]) {
        pending.delete(approvalId);
        target.settle(null);
      }
    },
  };
}
