/**
 * 时间线里的执行审批：宿主想做一个需要确认的动作时出现。
 * 未回答前是按钮组；回答后只留一行结果，历史仍能从轨迹里读到。
 */
export type ChatApprovalState = {
  approvalId: string;
  title: string;
  options: Array<{ id: string; label: string; kind: string }>;
  resolved: { label: string | null; timedOut: boolean } | null;
};

export function ChatApproval({
  approval,
  onAnswer,
}: {
  approval: ChatApprovalState;
  onAnswer: (approvalId: string, optionId: string | null) => void;
}) {
  if (approval.resolved) {
    const text = approval.resolved.timedOut
      ? '未在时限内确认，已按拒绝处理'
      : approval.resolved.label
        ? `已选择：${approval.resolved.label}`
        : '已拒绝';
    return (
      <div className="chat-approval is-resolved">
        <span className="chat-approval-title">{approval.title}</span>
        <span className="chat-approval-result">{text}</span>
      </div>
    );
  }
  const rejectOption = approval.options.find((option) =>
    option.kind.startsWith('reject'),
  );
  return (
    <section className="chat-approval" aria-label="执行审批">
      <span className="chat-approval-title">{approval.title}</span>
      <div className="chat-approval-actions">
        {approval.options.map((option) => (
          <button
            type="button"
            key={option.id}
            className={
              option.kind.startsWith('reject') ? 'is-deny' : 'is-allow'
            }
            title={
              option.kind === 'allow_always'
                ? '允许，并在本次会话里不再询问同类请求'
                : option.kind === 'reject_always'
                  ? '拒绝，并在本次会话里不再询问同类请求'
                  : option.kind === 'allow_once'
                    ? '只允许这一次'
                    : '只拒绝这一次'
            }
            onClick={() => onAnswer(approval.approvalId, option.id)}
          >
            {option.label}
            <small className="chat-approval-kind">
              {option.kind === 'allow_always'
                ? '本次会话'
                : option.kind === 'reject_always'
                  ? '本次会话'
                  : '仅本次'}
            </small>
          </button>
        ))}
        {rejectOption ? null : (
          <button
            type="button"
            className="is-deny"
            onClick={() => onAnswer(approval.approvalId, null)}
          >
            拒绝
          </button>
        )}
      </div>
    </section>
  );
}
