/**
 * 工单执行走宿主端口：把 `WorkRuntime.startTask` 的契约实现成 `host.open/resume + prompt`。
 *
 * 这里不解析宿主的私有日志，也不生成启动补丁——补丁由方言在启动时注入（`launchPatch`）。
 * 事件仍是 `WorkRuntimeEvent`（工具调用/结果、状态、会话），因为那是 core 与后端之间的
 * 既有契约；宿主自己的结构化事件只在这一层被翻译一次。
 */
import { randomUUID } from 'node:crypto';

import { HostRuntimeError } from './errors.ts';
import type {
  HostAdapter,
  HostEvent,
  HostSession,
  HostTurn,
  HostUsage,
} from './port.ts';
import { HOST_ENGINE } from '../runtime/work-runtime.ts';
import type { WorkRuntimeEvent } from '../runtime/work-runtime.ts';

const MAX_TASK_LENGTH = 40_000;
const MAX_FINAL_TEXT_LENGTH = 100_000;
const MAX_TOOL_CALLS = 40;
const MAX_REPEAT_TOOL_CALLS = 3;
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

type ToolCategory = 'write' | 'edit' | 'command' | 'read' | 'search' | 'other';

type WorkEvent = { type: string; taskId?: string; [key: string]: unknown };

export type WorkAdapterInput = Readonly<{
  workspacePath: string;
  task: string;
  model: string;
  taskId?: string;
  usageInteractionId?: string;
  sessionId?: string | null;
  onEvent?: (event: WorkRuntimeEvent) => void;
  timeoutMs?: number;
  mcpServers?: readonly {
    serverName: string;
    url: string;
    headers?: Record<string, string>;
  }[];
  profile?: string;
}>;

/** 宿主工具名/分类 → core 认的工具类别。 */
export function toolCategoryOf(title: string, toolKind: string): ToolCategory {
  const kind = toolKind.toLowerCase();
  if (kind === 'execute') return 'command';
  if (kind === 'edit') return 'edit';
  if (kind === 'write') return 'write';
  if (kind === 'read') return 'read';
  if (kind === 'search') return 'search';
  if (kind === 'delete' || kind === 'move') return 'write';
  const name = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/gu, '');
  if (
    ['write', 'write_file', 'file_write', 'writefile', 'create_file'].includes(
      name,
    )
  )
    return 'write';
  if (['edit', 'edit_file', 'file_edit', 'patch', 'apply_patch'].includes(name))
    return 'edit';
  if (/(read|open|list|stat|inspect|fetch)/u.test(name)) return 'read';
  if (/(search|grep|find|glob|query)/u.test(name)) return 'search';
  if (/(shell|terminal|command|exec|pwsh|bash)/u.test(name)) return 'command';
  return 'other';
}

function mcpDescriptor(server: {
  serverName: string;
  url: string;
  headers?: Record<string, string>;
}) {
  return {
    type: 'http' as const,
    name: server.serverName,
    url: server.url,
    ...(server.headers ? { headers: server.headers } : {}),
  };
}

/** 失败原因 → 旧消费者认识的 code（限流、拒绝、超限、进程失败）。 */
export function classifyFailure(
  turn: HostTurn,
  stderrTail: string,
): {
  errorCode: string;
  errorMessage: string;
  retryAfterSeconds: number | null;
} {
  const message = (turn.message ?? '').trim();
  const haystack = `${message}\n${stderrTail}`;
  if (turn.stopReason === 'max_tokens') {
    return {
      errorCode: 'dsh_max_tokens',
      errorMessage:
        '模型在单步中耗尽输出上限，未产生工具调用。可从检查点继续，或把任务拆小。',
      retryAfterSeconds: null,
    };
  }
  const retryMatch = /Soonest reset\s*~\s*(\d{1,3})s/iu.exec(haystack);
  const retryAfterSeconds = retryMatch
    ? Math.max(1, Math.min(120, Number(retryMatch[1])))
    : null;
  if (/\bRATE_LIMIT\b|限流|稍后再试/iu.test(haystack)) {
    return {
      errorCode: 'dsh_rate_limited',
      errorMessage: retryAfterSeconds
        ? `宿主模型池限流；最早约 ${retryAfterSeconds} 秒后可续做。`
        : '宿主模型池仍在限流，但没有可安全采用的短时冷却窗口。',
      retryAfterSeconds,
    };
  }
  const rejected =
    /\bHTTP[_ ](4\d{2})\b|\bINVALID_REQUEST:\s*(4\d{2})\b/iu.exec(haystack);
  const rejectedStatus = rejected?.[1] ?? rejected?.[2] ?? null;
  if (rejectedStatus && rejectedStatus !== '408' && rejectedStatus !== '429') {
    return {
      errorCode: 'dsh_provider_rejected',
      errorMessage: `模型服务拒绝请求（HTTP ${rejectedStatus}）；不会自动重试，以免重复消耗额度。`,
      retryAfterSeconds: null,
    };
  }
  return {
    errorCode: 'dsh_process_failed',
    errorMessage:
      message.slice(-1_000) ||
      stderrTail.slice(-1_000) ||
      '宿主没有完成这项任务。',
    retryAfterSeconds: null,
  };
}

export function createHostWorkAdapter(options: {
  host: HostAdapter;
  providerBaseUrl?: string | null;
  getApiKey?: () => string | null;
  getPermissionMode?: () => 'read-only' | 'ask' | 'allow';
  profile?: string;
}) {
  const { host } = options;
  const defaultProfile = options.profile ?? 'executor';
  let baseUrlOverride = options.providerBaseUrl ?? null;

  function normalizeBaseUrl(): string {
    const raw = (baseUrlOverride ?? '').trim();
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      throw new HostRuntimeError(
        'model_provider_base_url_invalid',
        '模型服务地址无效，不能启动后台 agent。',
      );
    }
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      !raw.endsWith('/v1')
    ) {
      throw new HostRuntimeError(
        'model_provider_base_url_invalid',
        '模型服务地址无效，不能启动后台 agent。',
      );
    }
    return raw;
  }

  return {
    /** 数据库与既有决策仍按旧名字记录执行器；改名需要一次迁移。 */
    executionEngine: HOST_ENGINE,

    /** 设置模型网关时同步到下一次派发的补丁（root-agent 在重新配置后直接写这个字段）。 */
    get providerBaseUrl(): string {
      return baseUrlOverride ?? '';
    },
    set providerBaseUrl(value: string) {
      baseUrlOverride = value;
    },

    async startTask(input: WorkAdapterInput) {
      if (
        typeof input.task !== 'string' ||
        !input.task.trim() ||
        input.task.length > MAX_TASK_LENGTH
      ) {
        throw new TypeError(`task must be 1-${MAX_TASK_LENGTH} characters`);
      }
      if (
        typeof input.workspacePath !== 'string' ||
        !input.workspacePath.trim()
      ) {
        throw new TypeError('workspacePath is required');
      }
      if (
        input.sessionId !== null &&
        input.sessionId !== undefined &&
        !SESSION_ID_PATTERN.test(input.sessionId)
      ) {
        throw new HostRuntimeError(
          'dsh_invalid_session_id',
          '会话标识格式不合法。',
        );
      }
      const model = input.model;
      if (typeof model !== 'string' || !model.trim()) {
        throw new HostRuntimeError(
          'model_provider_credentials_missing',
          '尚未选择模型，不能启动后台 agent。',
        );
      }
      const apiKey = options.getApiKey?.() ?? null;
      // 宿主自己配好模型时，Noema 不塞网关：不传 config、不传 NOEMA_MODEL_API_KEY，
      // 让宿主用它自己的 provider 选路。
      const viaNoemaGateway = Boolean(apiKey);
      const baseUrl = viaNoemaGateway ? normalizeBaseUrl() : null;
      const taskId = input.taskId ?? randomUUID();
      const emit = (event: WorkEvent) => {
        try {
          input.onEvent?.({ ...event, taskId } as unknown as WorkRuntimeEvent);
        } catch {
          // 观测回调不能中断执行。
        }
      };
      const profile = input.profile ?? defaultProfile;
      const permissionMode: 'read-only' | 'ask' | 'allow' =
        profile === 'executor'
          ? (options.getPermissionMode?.() ?? 'ask')
          : 'read-only';

      const openOptions = {
        workspace: input.workspacePath,
        sessionId: `work-${taskId}`,
        permissionMode,
        ...(viaNoemaGateway
          ? {
              config: { model, baseURL: baseUrl as string },
              env: { NOEMA_MODEL_API_KEY: apiKey as string },
            }
          : {}),
        mcpServers: (input.mcpServers ?? []).map(mcpDescriptor),
      };

      const sessionPromise: Promise<HostSession> = (
        input.sessionId && host.resume
          ? host.resume(openOptions, input.sessionId)
          : host.open(openOptions)
      ).catch((error: unknown) => {
        if (error instanceof HostRuntimeError) throw error;
        throw new HostRuntimeError(
          'dsh_start_failed',
          error instanceof Error ? error.message : String(error),
        );
      });

      let session: HostSession | null = null;
      let stopped = false;
      let timedOut = false;
      let turnUsage: HostUsage | null = null;
      let finalText = '';
      let toolCallCount = 0;
      let mutation: 'none' | 'unknown' | 'mutation_succeeded' = 'none';
      let loopError: HostRuntimeError | null = null;
      const steps = new Map<
        string,
        { stepId: string; category: ToolCategory; hasSideEffect: boolean }
      >();
      const appliedCalls = new Set<string>();
      const repeats = new Map<string, number>();

      const onPortEvent = (event: HostEvent) => {
        switch (event.kind) {
          case 'text':
            finalText = (finalText + event.text).slice(-MAX_FINAL_TEXT_LENGTH);
            return;
          case 'file':
            appliedCalls.add(event.toolCallId);
            mutation = 'mutation_succeeded';
            return;
          case 'tool': {
            const started =
              event.status === 'pending' || event.status === 'in_progress';
            const step = steps.get(event.toolCallId);
            if (started) {
              if (step) return;
              toolCallCount += 1;
              const category = toolCategoryOf(event.title, event.toolKind);
              const hasSideEffect =
                category === 'write' ||
                category === 'edit' ||
                category === 'command';
              const created = { stepId: randomUUID(), category, hasSideEffect };
              steps.set(event.toolCallId, created);
              if (category === 'command')
                mutation = mutation === 'none' ? 'unknown' : mutation;
              emit({
                type: 'tool-call',
                count: toolCallCount,
                tool: event.title,
                stepId: created.stepId,
                externalCallId: event.toolCallId,
                category,
                hasSideEffect,
                arguments: undefined,
              });
              const repeatKey = `${category}:${event.title}`;
              const repeatCount = (repeats.get(repeatKey) ?? 0) + 1;
              repeats.set(repeatKey, repeatCount);
              if (
                toolCallCount > MAX_TOOL_CALLS ||
                repeatCount >= MAX_REPEAT_TOOL_CALLS
              ) {
                loopError = new HostRuntimeError(
                  'dsh_tool_loop',
                  '工具调用超过安全上限；已停止这次执行。',
                );
                void session?.cancel();
              }
              return;
            }
            if (!step) return;
            emit({
              type: 'tool-result',
              stepId: step.stepId,
              externalCallId: event.toolCallId,
              tool: event.title,
              status: event.status === 'failed' ? 'failed' : 'succeeded',
              effectStatus: appliedCalls.has(event.toolCallId)
                ? 'applied'
                : 'unknown',
              resultContent: '',
              category: step.category,
              hasSideEffect: step.hasSideEffect,
            });
            return;
          }
          case 'plan':
            emit({ type: 'status', phase: 'plan' });
            return;
          default:
            return;
        }
      };

      const started = sessionPromise.then((opened) => {
        emit({ type: 'session', sessionId: opened.providerSessionId });
        return { sessionId: opened.providerSessionId };
      });

      const done = (async () => {
        const opened = await sessionPromise;
        session = opened;
        // 补丁只把路由挂上去；当前值仍是宿主默认。把模型选中到 Noema 的路由上。
        // 走宿主自己的 provider 时，模型名就是宿主列出的原值。
        const preferred = viaNoemaGateway
          ? (host.modelValue?.(model) ?? null)
          : (opened.options
              .find((option) => option.id === 'model')
              ?.choices.find((choice) => choice.value === model)?.value ??
            null);
        if (opened.capabilities.configOptions && preferred) {
          const advertises = opened.options.some(
            (option) =>
              option.id === 'model' &&
              option.choices.some((choice) => choice.value === preferred),
          );
          if (advertises) await opened.setOption('model', preferred);
        }
        emit({ type: 'process.started' });
        emit({ type: 'status', phase: 'turn_start' });
        const timer = setTimeout(() => {
          timedOut = true;
          void opened.cancel();
        }, input.timeoutMs ?? DEFAULT_TIMEOUT_MS);
        timer.unref?.();
        let turn: HostTurn;
        try {
          turn = await opened.prompt(input.task, onPortEvent, {
            signal: undefined,
          });
          turnUsage = turn.usage ?? null;
        } finally {
          clearTimeout(timer);
          await opened.close();
        }
        emit({ type: 'final', status: turn.status });
        emit({ type: 'process.exited', status: turn.status });

        const sessionId = opened.providerSessionId;
        if (stopped) {
          return {
            status: 'interrupted',
            sessionId,
            result: finalText,
            toolCallCount,
            workspaceMutationStatus: mutation,
            task: input.task,
          };
        }
        const loop = loopError as HostRuntimeError | null;
        if (loop) {
          return {
            status: 'failed',
            sessionId,
            result: finalText,
            toolCallCount,
            workspaceMutationStatus: mutation,
            errorCode: loop.code,
            errorMessage: loop.message,
            task: input.task,
          };
        }
        if (timedOut) {
          return {
            status: 'failed',
            sessionId,
            result: finalText,
            toolCallCount,
            workspaceMutationStatus: mutation,
            errorCode: 'dsh_task_timeout',
            errorMessage: '任务超时；已停止这次执行。',
            task: input.task,
          };
        }
        if (
          turn.status === 'accepted' &&
          turn.stopReason !== 'max_tokens' &&
          finalText.trim()
        ) {
          return {
            status: 'completed',
            sessionId,
            result: finalText,
            toolCallCount,
            workspaceMutationStatus: mutation,
            task: input.task,
          };
        }
        const failure = classifyFailure(turn, '');
        return {
          status: 'failed',
          sessionId,
          result: finalText,
          toolCallCount,
          workspaceMutationStatus: mutation,
          errorCode: failure.errorCode,
          errorMessage: failure.errorMessage,
          ...(failure.retryAfterSeconds === null
            ? {}
            : { retryAfterSeconds: failure.retryAfterSeconds }),
          task: input.task,
        };
      })();

      return {
        started,
        // 用量在回合结束后才有，所以在 resolve 时读，不要在返回 handle 时读。
        done: done.then((outcome) =>
          turnUsage ? { ...outcome, usage: turnUsage } : outcome,
        ),
        stop() {
          stopped = true;
          void session?.cancel();
          return true;
        },
      };
    },
  };
}
