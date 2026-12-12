import { useEffect } from 'react';
import type { ReactNode } from 'react';

type ButtonProps = {
  children: ReactNode;
  variant?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
  onClick?: () => void;
};

export function Button({
  children,
  variant = 'default',
  disabled,
  onClick,
}: ButtonProps) {
  return (
    <button
      type="button"
      className="n-button"
      data-variant={variant}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

type FieldProps = {
  label: string;
  children: ReactNode;
};

export function Field({ label, children }: FieldProps) {
  return (
    <div className="n-field">
      <label>{label}</label>
      {children}
    </div>
  );
}

type SelectProps = {
  value: string;
  options: Array<{ value: string; label: string; group?: string }>;
  onChange: (value: string) => void;
  ariaLabel: string;
};

export function Select({ value, options, onChange, ariaLabel }: SelectProps) {
  const groups = Array.from(
    new Set(options.map((option) => option.group ?? '')),
  );
  return (
    <select
      className="n-select"
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {groups.map((group) => (
        <optgroup key={group || 'default'} label={group || '其他'}>
          {options
            .filter((option) => (option.group ?? '') === group)
            .map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

type ListRowProps = {
  title: string;
  meta?: string;
  avatar?: boolean;
  onClick?: () => void;
};

export function Avatar({ name, size }: { name: string; size?: number }) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return (
    <span
      className="n-avatar"
      style={{
        background: `hsl(${hash} 26% 90%)`,
        color: `hsl(${hash} 32% 30%)`,
        ...(size ? { width: size, height: size, flexBasis: size } : {}),
      }}
      aria-hidden="true"
    >
      {name.trim().slice(0, 1) || '?'}
    </span>
  );
}

function avatarStyle(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return {
    background: `hsl(${hash} 26% 90%)`,
    color: `hsl(${hash} 32% 30%)`,
  };
}

export function ListRow({ title, meta, avatar = true, onClick }: ListRowProps) {
  return (
    <button type="button" className="n-list-row" onClick={onClick}>
      {avatar ? <Avatar name={title} /> : null}
      <span className="n-list-body">
        <span className="n-list-title">{title}</span>
        {meta ? <span className="n-list-meta">{meta}</span> : null}
      </span>
    </button>
  );
}

type TraceRowProps = {
  title: string;
  status: 'running' | 'completed' | 'failed';
  detail?: string;
};

export function TraceRow({ title, status, detail }: TraceRowProps) {
  return (
    <div className="n-trace" data-status={status}>
      <strong>{title}</strong>
      <small>
        {status === 'running'
          ? '进行中'
          : status === 'failed'
            ? '失败'
            : '完成'}
      </small>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}

type ApprovalCardProps = {
  title: string;
  options: Array<{ id: string; label: string; kind: string }>;
  onAnswer: (id: string) => void;
};

export function ApprovalCard({ title, options, onAnswer }: ApprovalCardProps) {
  return (
    <section className="n-approval">
      <strong>{title}</strong>
      <div className="n-approval-actions">
        {options.map((option) => (
          <Button
            key={option.id}
            variant={option.kind.startsWith('reject') ? 'danger' : 'default'}
            onClick={() => onAnswer(option.id)}
          >
            {option.label}
          </Button>
        ))}
      </div>
    </section>
  );
}

export function EmptyState({ text }: { text: string }) {
  return <div className="n-state">{text}</div>;
}

export function LoadingState({ text = '加载中…' }: { text?: string }) {
  return <div className="n-state">{text}</div>;
}

export function ErrorState({
  text,
  action,
}: {
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="n-state" role="alert">
      {text}
      {action ? <div>{action}</div> : null}
    </div>
  );
}

export function Dialog({
  title,
  children,
  footer,
  onClose,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <div className="n-dialog-backdrop">
      <div className="n-dialog" role="dialog" aria-label={title}>
        <header className="n-dialog-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="n-dialog-close"
            aria-label="关闭"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        {children}
        <div className="n-dialog-actions">
          <Button onClick={onClose}>取消</Button>
          {footer}
        </div>
      </div>
    </div>
  );
}

type NavItemProps = {
  children: ReactNode;
  icon?: ReactNode;
  active?: boolean;
  onClick?: () => void;
};

type IconName = 'chat' | 'team' | 'market' | 'settings' | 'plus' | 'search';

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    chat: <path d="M4.5 5.5h15v9.5h-9l-6 4.5z" />,
    team: (
      <>
        <circle cx="9" cy="9" r="2.6" />
        <path d="M4.5 18c.6-3 2.3-4.6 4.5-4.6s3.9 1.6 4.5 4.6" />
        <circle cx="16" cy="8" r="2" />
        <path d="M14.5 13.6c2.2-.2 3.8 1.2 4.4 4.4" />
      </>
    ),
    market: (
      <>
        <path d="M5 8h14l-1 11H6z" />
        <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
      </>
    ),
    settings: (
      <>
        <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="8" cy="17" r="2" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    search: (
      <>
        <circle cx="11" cy="11" r="5.5" />
        <path d="m15.5 15.5 4 4" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function NavItem({ children, icon, active, onClick }: NavItemProps) {
  return (
    <button
      type="button"
      className="n-nav-item"
      data-active={active}
      onClick={onClick}
    >
      {icon ? <span className="n-nav-icon">{icon}</span> : null}
      {children}
    </button>
  );
}

type TextareaProps = {
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onKeyDown?: (event: {
    key: string;
    shiftKey: boolean;
    preventDefault: () => void;
  }) => void;
};

export function Textarea({
  value,
  placeholder,
  onChange,
  onKeyDown,
}: TextareaProps) {
  return (
    <textarea
      className="n-textarea"
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

type TextInputProps = {
  value: string;
  placeholder?: string;
  type?: 'text' | 'password' | 'url';
  onChange: (value: string) => void;
};

export function TextInput({
  value,
  placeholder,
  type = 'text',
  onChange,
}: TextInputProps) {
  return (
    <input
      className="n-input"
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
