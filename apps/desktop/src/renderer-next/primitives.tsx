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
  onClick?: () => void;
};

export function ListRow({ title, meta, onClick }: ListRowProps) {
  return (
    <button type="button" className="n-list-row" onClick={onClick}>
      <span>{title}</span>
      {meta ? <small>{meta}</small> : null}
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
      <small>{status}</small>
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
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="n-dialog-backdrop">
      <div className="n-dialog" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
        <Button onClick={onClose}>关闭</Button>
      </div>
    </div>
  );
}

type NavItemProps = {
  children: ReactNode;
  active?: boolean;
  onClick?: () => void;
};

export function NavItem({ children, active, onClick }: NavItemProps) {
  return (
    <button
      type="button"
      className="n-nav-item"
      data-active={active}
      onClick={onClick}
    >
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
