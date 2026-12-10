/**
 * ACP（Agent Client Protocol）宿主：一份实现，所有说 ACP 的应用共用。
 *
 * 方言只提供三件事：怎么启动、注入什么环境、宿主没自报能力时用什么底牌。
 * 协议、握手、会话、权限、取消、关闭都在这里，不落到产品代码。
 */
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import {
  ClientApp,
  ndJsonStream,
  PROTOCOL_VERSION,
} from '@agentclientprotocol/sdk';
import type {
  AgentCapabilities,
  ClientRequestContext,
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionUpdate,
  StopReason,
} from '@agentclientprotocol/sdk';

import type {
  HostAdapter,
  HostCapabilities,
  HostEvent,
  HostOpenOptions,
  HostPermissionRequest,
  HostSession,
  HostTurn,
  HostTurnStatus,
} from '../port.ts';
import { decidePermission } from '../permission-policy.ts';

export type AcpDialect = Readonly<{
  id: string;
  label: string;
  /** 完整的启动命令；第一个元素是可执行文件 */
  command(env: Readonly<Record<string, string | undefined>>): readonly string[];
  /** 注入给宿主的额外环境变量 */
  extraEnv?(
    env: Readonly<Record<string, string | undefined>>,
  ): Record<string, string>;
  /** 本机可用性；不给就检查可执行文件是否存在 */
  available?(): Promise<boolean>;
  /** 宿主没在 initialize 里自报能力时的底牌 */
  fallbackCapabilities: HostCapabilities;
}>;

const MAX_TURN_UPDATES = 100_000;

function executableExists(binary: string): boolean {
  const tool = process.platform === 'win32' ? 'where.exe' : 'which';
  const result = spawnSync(tool, [binary], { stdio: 'ignore' });
  return result.status === 0;
}

/**
 * Windows 上这类入口常是 .cmd 包装，Node 不能直接把它当可执行文件拉起。
 * 统一走 cmd.exe，参数逐个传递，不做字符串拼接。
 */
function spawnCommand(
  command: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): ChildProcessWithoutNullStreams {
  const [binary, ...args] = command;
  const launchOptions = {
    cwd: options.cwd,
    env: options.env,
    stdio: 'pipe' as const,
    windowsHide: true,
  };
  if (process.platform === 'win32' && /\.(?:cmd|bat)$/iu.test(binary)) {
    const shell = process.env.ComSpec ?? 'cmd.exe';
    return spawn(shell, ['/d', '/s', '/c', binary, ...args], launchOptions);
  }
  return spawn(binary, args, launchOptions);
}

/** 能力协商：宿主自报的优先，没报的用方言底牌。 */
export function negotiateCapabilities(
  base: HostCapabilities,
  agent: AgentCapabilities | null | undefined,
): HostCapabilities {
  if (!agent) return base;
  const transports: ('stdio' | 'http')[] = ['stdio'];
  if (agent.mcpCapabilities?.http || agent.mcpCapabilities?.sse)
    transports.push('http');
  return {
    mcpTransports: transports,
    sessionResume: Boolean(
      agent.loadSession || agent.sessionCapabilities?.resume,
    ),
    sessionList: Boolean(agent.sessionCapabilities?.list) || base.sessionList,
    permissionPrompts: base.permissionPrompts,
    structuredTools: base.structuredTools,
    configOptions: base.configOptions,
    images: Boolean(agent.promptCapabilities?.image) || base.images,
  };
}

function textOf(update: SessionUpdate): string | null {
  if (!('content' in update) || !update.content) return null;
  const block = update.content;
  return 'text' in block && typeof block.text === 'string' ? block.text : null;
}

function mapUpdate(update: SessionUpdate): HostEvent | null {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const text = textOf(update);
      return text ? { kind: 'text', text } : null;
    }
    case 'agent_thought_chunk': {
      const text = textOf(update);
      return text ? { kind: 'thought', text } : null;
    }
    case 'tool_call':
      return {
        kind: 'tool',
        toolCallId: update.toolCallId,
        title: update.title ?? update.toolCallId,
        status: update.status ?? 'pending',
      };
    case 'tool_call_update':
      return {
        kind: 'tool',
        toolCallId: update.toolCallId,
        title: update.title ?? update.toolCallId,
        status: update.status ?? 'pending',
      };
    case 'plan':
      return {
        kind: 'plan',
        entries: update.entries.map((entry) => ({
          content: entry.content,
          status: entry.status,
        })),
      };
    default:
      return null;
  }
}

/** 回合状态只认宿主自己的停止原因；进程退出、spawn 成功都不算完成。 */
export function turnFrom(stopReason: StopReason): HostTurn {
  const status: HostTurnStatus =
    stopReason === 'end_turn' || stopReason === 'max_tokens'
      ? 'accepted'
      : stopReason === 'refusal'
        ? 'refused'
        : stopReason === 'cancelled'
          ? 'interrupted'
          : 'unknown';
  return { status, stopReason };
}

function permissionRequest(
  params: RequestPermissionRequest,
  noemaSessionId: string,
): HostPermissionRequest {
  return {
    requestId: `${params.sessionId}:${params.toolCall.toolCallId}`,
    sessionId: noemaSessionId,
    title: params.toolCall.title ?? params.toolCall.toolCallId,
    options: params.options.map((option) => ({
      id: option.optionId,
      label: option.name,
      kind: option.kind,
    })),
  };
}

export function createAcpHost(dialect: AcpDialect): HostAdapter {
  return {
    id: dialect.id,
    label: dialect.label,
    capabilities: dialect.fallbackCapabilities,

    async probe() {
      if (dialect.available) return dialect.available();
      const [binary] = dialect.command(process.env);
      return executableExists(binary);
    },

    async open(options: HostOpenOptions): Promise<HostSession> {
      const env: Record<string, string | undefined> = {
        ...process.env,
        ...dialect.extraEnv?.(process.env),
        ...options.env,
      };
      const child = spawnCommand(dialect.command(env), {
        cwd: options.workspace,
        env,
      });

      const stderr: string[] = [];
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        stderr.push(chunk);
        if (stderr.length > 50) stderr.shift();
      });

      const app = new ClientApp({ name: 'noema-acp-client' }).onRequest(
        'session/request_permission',
        async ({
          params,
        }: ClientRequestContext<RequestPermissionRequest>): Promise<RequestPermissionResponse> => {
          const decision = await decidePermission(
            options.permissionMode ?? 'ask',
            permissionRequest(params, options.sessionId),
            options.onPermission,
          );
          return decision.optionId
            ? { outcome: { outcome: 'selected', optionId: decision.optionId } }
            : { outcome: { outcome: 'cancelled' } };
        },
      );

      const stream = ndJsonStream(
        Writable.toWeb(child.stdin) as unknown as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
      );
      const connection = app.connect(stream);

      const initialized = await connection.agent.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {},
        clientInfo: { name: 'Noema', version: '0.7.6' },
      });
      const capabilities = negotiateCapabilities(
        dialect.fallbackCapabilities,
        initialized.agentCapabilities,
      );
      const mcpServers: McpServer[] = capabilities.mcpTransports.length
        ? ((options.mcpServers ?? []) as McpServer[])
        : [];

      const session = await connection.agent
        .buildSession({ cwd: options.workspace, mcpServers })
        .start();

      let closed = false;
      const exited =
        child.exitCode !== null || child.signalCode !== null
          ? Promise.resolve()
          : new Promise<void>((resolve) => child.once('exit', () => resolve()));
      const close = async () => {
        if (!closed) {
          closed = true;
          session.dispose();
          try {
            await connection.agent.request('session/close', {
              sessionId: session.sessionId,
            });
          } catch {
            // 宿主不支持 close，或进程已经走了：下面的清理足够。
          }
          connection.close();
          if (child.exitCode === null && child.signalCode === null)
            child.kill();
        }
        // 等子进程真的退出，别让调用方拿着"已关闭"的会话去删它的工作目录。
        await exited;
      };

      child.on('exit', () => {
        if (!closed) {
          closed = true;
          session.dispose();
        }
      });

      return {
        id: options.sessionId,
        capabilities,
        providerSessionId: session.sessionId,
        async prompt(text, onEvent, promptOptions) {
          try {
            const response = await session.prompt(
              text,
              promptOptions?.signal
                ? { cancellationSignal: promptOptions.signal }
                : undefined,
            );
            for (let count = 0; count < MAX_TURN_UPDATES; count += 1) {
              const message = await session.nextUpdate();
              if (message.kind === 'stop') break;
              const event = mapUpdate(message.update);
              if (event) onEvent(event);
            }
            return turnFrom(response.stopReason);
          } catch (error) {
            const detail = stderr.join('').trim();
            return {
              status: 'failed',
              message: `${error instanceof Error ? error.message : String(error)}${detail ? `\n${detail}` : ''}`,
            };
          }
        },
        async cancel() {
          try {
            await connection.agent.notify('session/cancel', {
              sessionId: session.sessionId,
            });
          } catch {
            // 会话已经结束时取消是 no-op。
          }
        },
        close,
      };
    },
  };
}
