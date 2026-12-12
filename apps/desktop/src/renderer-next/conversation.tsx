import { useEffect, useMemo, useState } from 'react';
import type { NoemaSocialRoomState } from '../shared/contracts/noema-bridge';
import {
  ApprovalCard,
  Avatar,
  Button,
  EmptyState,
  Field,
  Select,
  Textarea,
  TraceRow,
} from './primitives';

type Approval = {
  approvalId: string;
  roomId: string;
  title: string;
  options: Array<{ id: string; label: string; kind: string }>;
};

type Props = {
  roomId: string;
  provider: {
    models?: Array<{ name: string; label: string; group?: string }>;
    selectedModel?: string | null;
    hostModes?: {
      currentModeId: string;
      available: Array<{ id: string; name: string }>;
    } | null;
    hostOptions?: Array<{
      id: string;
      name: string;
      currentValue: string | boolean | null;
      choices: Array<{ value: string; label: string }>;
    }>;
  } | null;
  approvals: Approval[];
  onApproval: (approvalId: string, optionId: string | null) => void;
  onProviderChange: () => void;
};

export function Conversation({
  roomId,
  provider,
  approvals,
  onApproval,
}: Props) {
  const [room, setRoom] = useState<NoemaSocialRoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const next = await window.noema.getSocialRoom(roomId, { limit: 80 });
        if (!cancelled) {
          setRoom(next);
          setError(null);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    };
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [roomId]);

  useEffect(() => {
    const off = window.noema.onSocialEvent((event) => {
      if (!('roomId' in event) || event.roomId !== roomId) return;
      if (event.type === 'chat-message-delta') {
        setRoom((current) => {
          if (!current) return current;
          const messages = current.messages.map((message) =>
            message.id === event.messageId
              ? { ...message, content: message.content + event.delta }
              : message,
          );
          return { ...current, messages };
        });
      }
      if (
        event.type === 'chat-turn-completed' ||
        event.type === 'chat-turn-interrupted' ||
        event.type === 'chat-turn-failed' ||
        event.type === 'chat-state-updated'
      ) {
        void window.noema
          .getSocialRoom(roomId, { limit: 80 })
          .then(setRoom)
          .catch(() => {});
      }
    });
    return off;
  }, [roomId]);

  const agentById = useMemo(() => {
    const map = new Map<string, string>();
    for (const member of room?.members ?? []) map.set(member.id, member.name);
    return map;
  }, [room]);

  const targetAgentId =
    roomId === 'room-noema'
      ? 'noema'
      : (room?.members.find((member) => member.kind === 'specialist')?.id ??
        'noema');

  const send = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await window.noema.sendSocialMessage({
        roomId,
        agentId: targetAgentId ?? 'noema',
        text: draft.trim(),
      });
      setDraft('');
      const next = await window.noema.getSocialRoom(roomId, { limit: 80 });
      setRoom(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="n-conversation">
      <header className="n-conversation-header">
        <Avatar name={room?.room.title ?? roomId} size={30} />
        <strong>{room?.room.title ?? roomId}</strong>
        {room?.room.closedAt ? <small>已关闭</small> : null}
      </header>

      {error ? <EmptyState text={error} /> : null}

      <div className="n-messages">
        {(room?.messages ?? []).map((message) => {
          const author =
            message.role === 'user'
              ? '你'
              : message.agentId === 'noema'
                ? 'Noema'
                : (agentById.get(message.agentId ?? '') ?? '成员');
          return (
            <article
              key={message.id}
              className="n-message"
              data-role={message.role}
            >
              <header>
                {message.role === 'user' ? null : (
                  <Avatar name={author} size={22} />
                )}
                <strong>{author}</strong>
                {message.noticeKind ? (
                  <small>{message.noticeKind}</small>
                ) : null}
              </header>
              <div className="n-message-body">{message.content}</div>
              {(message.traces ?? []).map((trace) => (
                <TraceRow
                  key={trace.id}
                  title={trace.name}
                  status={trace.status}
                  detail={trace.detail ?? undefined}
                />
              ))}
            </article>
          );
        })}
        {room && room.messages.length === 0 ? (
          <EmptyState text="还没有消息。直接说你要什么。" />
        ) : null}
      </div>

      {approvals.map((approval) => (
        <ApprovalCard
          key={approval.approvalId}
          title={approval.title}
          options={approval.options}
          onAnswer={(optionId) => onApproval(approval.approvalId, optionId)}
        />
      ))}

      <footer className="n-composer">
        {provider ? (
          <div className="n-control-strip">
            <Field label="模型">
              <Select
                ariaLabel="模型"
                value={provider.selectedModel ?? ''}
                options={(provider.models ?? []).map((model) => ({
                  value: model.name,
                  label: model.label,
                  group: model.group,
                }))}
                onChange={(value) => {
                  void window.noema.selectModel(value);
                }}
              />
            </Field>
            {provider.hostModes && provider.hostModes.available.length > 1 ? (
              <Field label="模式">
                <Select
                  ariaLabel="执行器模式"
                  value={provider.hostModes.currentModeId}
                  options={provider.hostModes.available.map((mode) => ({
                    value: mode.id,
                    label: mode.name,
                  }))}
                  onChange={(value) => {
                    void window.noema.selectHostMode(value);
                  }}
                />
              </Field>
            ) : null}
            {(provider.hostOptions ?? [])
              .filter((option) => option.id !== 'model')
              .map((option) => {
                const current =
                  typeof option.currentValue === 'string'
                    ? option.currentValue
                    : String(option.currentValue ?? '');
                const choices =
                  option.choices.length > 0
                    ? option.choices
                    : [
                        { value: '', label: '默认' },
                        { value: 'true', label: '开' },
                        { value: 'false', label: '关' },
                      ];
                return (
                  <Field key={option.id} label={option.name}>
                    <Select
                      ariaLabel={option.name}
                      value={current}
                      options={choices.map((choice) => ({
                        value: choice.value,
                        label: choice.label,
                      }))}
                      onChange={(value) => {
                        void window.noema.selectHostOption(option.id, value);
                      }}
                    />
                  </Field>
                );
              })}
          </div>
        ) : null}

        <Textarea
          value={draft}
          placeholder="说说你正在想的事…"
          onChange={setDraft}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="n-composer-actions">
          <small>Enter 发送 · Shift + Enter 换行</small>
          <Button
            variant="primary"
            disabled={sending || !draft.trim()}
            onClick={() => void send()}
          >
            {sending ? '发送中…' : '发送'}
          </Button>
        </div>
      </footer>
    </div>
  );
}
