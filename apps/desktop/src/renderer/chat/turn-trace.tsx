import React, { useEffect, useRef, useState } from 'react';

export type LiveTraceEvent = {
  type: 'tool_call' | 'tool_result';
  name?: string | null;
  status?: string | null;
  stepId?: string | null;
  detail?: string | null;
  output?: string | null;
  diff?: string | null;
  /** 轨迹类别；缺省按工具处理。 */
  kind?: 'tool' | 'file' | 'plan' | null;
};

/** 把落库的轨迹还原成同一条渲染路径，刷新后不必重新配对。 */
export function eventsFromTraces(
  traces: readonly {
    id: string;
    kind: 'tool' | 'file' | 'plan' | 'notice';
    name: string;
    status: 'running' | 'completed' | 'failed';
    detail: string | null;
    diff?: string | null;
  }[],
): LiveTraceEvent[] {
  const events: LiveTraceEvent[] = [];
  for (const trace of traces) {
    if (trace.kind === 'notice') continue;
    events.push({
      type: 'tool_call',
      name: trace.name,
      status: 'running',
      stepId: trace.id,
      detail: trace.detail,
      diff: trace.diff ?? null,
      kind: trace.kind,
    });
    events.push({
      type: 'tool_result',
      name: trace.name,
      status: trace.status,
      stepId: trace.id,
      kind: trace.kind,
    });
  }
  return events;
}

type TraceRow = {
  id: string;
  label: string;
  detail: string | null;
  output: string | null;
  diff: string | null;
  status: 'running' | 'completed' | 'failed';
  kind: 'tool' | 'file' | 'plan';
};

function label(name: string | null | undefined) {
  if (!name) return '工具';
  if (name.includes('start_work_ticket')) return '交给执行者';
  if (name === 'pwsh' || name.includes('command')) return '运行命令';
  if (name === 'read_file' || name === 'read') return '读取文件';
  if (name === 'write_file' || name === 'write') return '写入文件';
  if (name === 'list_files' || name === 'ls') return '列目录';
  if (name === 'edit' || name === 'edit_file') return '编辑文件';
  if (name === 'search_text' || name === 'search' || name === 'search_files')
    return '搜索代码';
  return name;
}

function rowsOf(events: LiveTraceEvent[]) {
  const rows: TraceRow[] = [];
  for (const [index, event] of events.entries()) {
    const kind = event.kind ?? 'tool';
    if (event.type === 'tool_call') {
      rows.push({
        id: event.stepId ?? `step-${index}`,
        label:
          kind === 'file'
            ? '文件改动'
            : kind === 'plan'
              ? '计划'
              : label(event.name),
        detail: event.detail ?? (kind === 'file' ? (event.name ?? null) : null),
        output: event.output ?? null,
        diff: event.diff ?? null,
        status: 'running',
        kind,
      });
      continue;
    }
    if (event.type !== 'tool_result') continue;
    const row = event.stepId
      ? rows.find((candidate) => candidate.id === event.stepId)
      : rows.find((candidate) => candidate.status === 'running');
    if (!row) {
      // 只有结果、没有调用的事件（例如文件改动）也要显示，不能静默丢掉。
      rows.push({
        id: event.stepId ?? `step-${index}`,
        label:
          kind === 'file'
            ? '文件改动'
            : kind === 'plan'
              ? '计划'
              : label(event.name),
        detail: event.detail ?? (kind === 'file' ? (event.name ?? null) : null),
        output: event.output ?? null,
        diff: event.diff ?? null,
        status: event.status === 'failed' ? 'failed' : 'completed',
        kind,
      });
      continue;
    }
    row.status = event.status === 'failed' ? 'failed' : 'completed';
    if (!row.output && event.output) row.output = event.output;
    if (!row.diff && event.diff) row.diff = event.diff;
  }
  return rows;
}

function durationText(durationMs: number | null | undefined) {
  if (!Number.isFinite(durationMs ?? NaN) || (durationMs ?? 0) < 1000) {
    return null;
  }
  const seconds = Math.max(1, Math.round((durationMs as number) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`;
}

export function TurnTrace({
  events,
  done,
  durationMs,
}: {
  events: LiveTraceEvent[];
  done?: boolean;
  durationMs?: number | null;
}) {
  const [open, setOpen] = useState(() => !done);
  const [expanded, setExpanded] = useState<string | null>(null);
  const touched = useRef(false);
  useEffect(() => {
    if (!done || touched.current) return;
    setOpen(false);
  }, [done]);
  const rows = rowsOf(events);
  if (!rows.length) return null;
  const duration = durationText(durationMs);
  const summary = [
    done ? '已完成' : '正在执行',
    duration ? `用时 ${duration}` : null,
    `${rows.length} 步`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section className={`turn-trace${done ? ' is-done' : ''}`}>
      <button
        type="button"
        className="turn-trace-head"
        aria-expanded={open}
        onClick={() => {
          touched.current = true;
          setOpen((value) => !value);
        }}
      >
        <span className="turn-trace-live" aria-hidden="true" />
        <span>{summary}</span>
        <span className="turn-trace-chevron" aria-hidden="true">
          {open ? '−' : '+'}
        </span>
      </button>
      <div className={`turn-trace-body${open ? ' is-open' : ''}`}>
        <div className="turn-trace-list">
          {rows.map((row) => {
            const isOpen = expanded === row.id;
            return (
              <div
                className={`turn-trace-step is-${row.status} is-kind-${row.kind}${isOpen ? ' is-open' : ''}`}
                key={row.id}
              >
                <button
                  type="button"
                  className="turn-trace-row"
                  aria-expanded={row.output || row.diff ? isOpen : undefined}
                  onClick={() => {
                    if (row.output || row.diff)
                      setExpanded(isOpen ? null : row.id);
                  }}
                >
                  <span className="turn-trace-mark" aria-hidden="true" />
                  <span className="turn-trace-label">{row.label}</span>
                  {row.detail ? (
                    <code className="turn-trace-detail">{row.detail}</code>
                  ) : null}
                  <span className="turn-trace-state">
                    {row.status === 'running'
                      ? '运行中'
                      : row.status === 'failed'
                        ? '失败'
                        : '完成'}
                  </span>
                </button>
                {isOpen && row.diff ? (
                  <pre className="turn-trace-output turn-trace-diff">
                    {row.diff.split('\n').map((line, index) => (
                      <span
                        className={`turn-trace-diff-line ${line.startsWith('+') ? 'is-add' : line.startsWith('-') ? 'is-remove' : ''}`}
                        key={`${row.id}-diff-${index}`}
                      >
                        {line}
                        {'\n'}
                      </span>
                    ))}
                  </pre>
                ) : isOpen && row.output ? (
                  <pre className="turn-trace-output">{row.output}</pre>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
