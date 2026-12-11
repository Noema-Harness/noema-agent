/**
 * ACP（Agent Client Protocol）宿主：一份实现，所有说 ACP 的应用共用。
 *
 * 方言只提供三件事：怎么启动、注入什么环境、宿主没自报能力时用什么底牌。
 * 协议、握手、会话、权限、取消、关闭、恢复、配置项都在这里，不落到产品代码。
 */
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import {
  ClientApp,
  ndJsonStream,
  PROTOCOL_VERSION,
} from '@agentclientprotocol/sdk';
import type {
  AgentCapabilities,
  ClientNotificationContext,
  ClientRequestContext,
  McpServer,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionNotification,
  SessionUpdate,
  StopReason,
} from '@agentclientprotocol/sdk';

import { decidePermission } from '../permission-policy.ts';
import type {
  HostAdapter,
  HostCapabilities,
  HostConfigOption,
  HostEvent,
  HostOpenOptions,
  HostPermissionRequest,
  HostSession,
  HostSessionRecord,
  HostTurn,
  HostTurnStatus,
  HostUsage,
} from '../port.ts';
import { SessionQueue } from './queue.ts';

export type AcpDialect = Readonly<{
  id: string;
  label: string;
  /** 完整的启动命令；第一个元素是可执行文件 */
  command(
    env: Readonly<Record<string, string | undefined>>,
    context: { patchPath: string | null },
  ): readonly string[];
  /** 启动前的覆盖补丁（YAML）；不需要就返回 null。 */
  launchPatch?(config: Readonly<Record<string, string>>): string | null;
  /** 按端口选项给出的启动环境（宿主自己的权限档等）。 */
  launchEnv?(options: HostOpenOptions): Record<string, string>;
  /** 我方模型名在这个宿主里的取值（例如 `["provider","model"]`）。 */
  modelValue?(model: string): string | null;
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

function mapUpdates(update: SessionUpdate): HostEvent[] {
  switch (update.sessionUpdate) {
    case 'agent_message_chunk': {
      const text = textOf(update);
      return text ? [{ kind: 'text', text }] : [];
    }
    case 'agent_thought_chunk': {
      const text = textOf(update);
      return text ? [{ kind: 'thought', text }] : [];
    }
    case 'tool_call':
    case 'tool_call_update': {
      const events: HostEvent[] = [
        {
          kind: 'tool',
          toolCallId: update.toolCallId,
          title: update.title ?? update.toolCallId,
          status: update.status ?? 'pending',
          toolKind: update.kind ?? 'other',
          ...(update.locations?.length
            ? {
                locations: update.locations
                  .map((location) => location.path)
                  .filter((path): path is string => typeof path === 'string'),
              }
            : {}),
        },
      ];
      for (const item of update.content ?? []) {
        if (item.type !== 'diff') continue;
        events.push({
          kind: 'file',
          toolCallId: update.toolCallId,
          path: item.path,
          oldText: item.oldText ?? null,
          newText: item.newText,
        });
      }
      return events;
    }
    case 'plan':
      return [
        {
          kind: 'plan',
          entries: update.entries.map((entry) => ({
            content: entry.content,
            status: entry.status,
          })),
        },
      ];
    default:
      return [];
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

/**
 * ACP 的 usage 是实验字段：只有完整、非负的输入/输出计数才算数，
 * 其余情况返回 null——宁可不记，也不编一个数字。
 */
export function readUsage(raw: unknown): HostUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  const read = (value: unknown): number | null => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return null;
    }
    return Math.round(value);
  };
  const inputTokens = read(source.inputTokens);
  const outputTokens = read(source.outputTokens);
  if (inputTokens === null || outputTokens === null) return null;
  const totalTokens = read(source.totalTokens) ?? inputTokens + outputTokens;
  return {
    inputTokens,
    outputTokens,
    totalTokens,
    thoughtTokens: read(source.thoughtTokens),
    cachedReadTokens: read(source.cachedReadTokens),
    cachedWriteTokens: read(source.cachedWriteTokens),
  };
}

/** 宿主自报的配置项 → 端口形状；只有列出来的值才能设。 */
export function flattenConfigOptions(
  options: readonly SessionConfigOption[] | null | undefined,
): readonly HostConfigOption[] {
  return (options ?? []).map((option) => {
    if (option.type === 'boolean') {
      return {
        id: option.id,
        name: option.name,
        currentValue: option.currentValue,
        choices: [],
      };
    }
    const choices = option.options.flatMap((entry) =>
      'group' in entry
        ? entry.options.map((choice) => ({
            value: choice.value,
            label: choice.name,
            group: entry.name,
          }))
        : [{ value: entry.value, label: entry.name }],
    );
    return {
      id: option.id,
      name: option.name,
      currentValue: option.currentValue,
      choices,
    };
  });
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

type Connection = {
  agent: ReturnType<ClientApp['connect']>['agent'];
  capabilities: HostCapabilities;
  mcpServers: McpServer[];
  queue(sessionId: string): SessionQueue<SessionUpdate>;
  stderrTail(): string;
  close(): Promise<void>;
};

export function createAcpHost(dialect: AcpDialect): HostAdapter {
  async function connect(options: HostOpenOptions): Promise<Connection> {
    const env: Record<string, string | undefined> = {
      ...process.env,
      ...dialect.extraEnv?.(process.env),
      ...dialect.launchEnv?.(options),
      ...options.env,
    };
    // 宿主是普通子进程：不能继承"把 Electron 当 Node 跑"的标记，
    // 也不能继承 Noema 自己所在工具会话的 DSH_* 环境（那会让 dsh 以为
    // 自己还在某个受限 shell 里跑，连自己的 profile 都读不了）。
    delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) {
      if (key.startsWith('DSH_')) delete env[key];
    }
    // 宿主需要的覆盖补丁先落临时文件，由方言决定放在启动命令的哪个位置。
    let patchPath: string | null = null;
    if (dialect.launchPatch && options.config) {
      const patch = dialect.launchPatch(options.config);
      if (patch) {
        patchPath = path.join(os.tmpdir(), `noema-host-${randomUUID()}.yml`);
        fs.writeFileSync(patchPath, patch, { encoding: 'utf8', flag: 'wx' });
      }
    }
    const child = spawnCommand(dialect.command(env, { patchPath }), {
      cwd: options.workspace,
      env,
    });

    const stderr: string[] = [];
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr.push(chunk);
      if (stderr.length > 50) stderr.shift();
    });

    /** session/update 按会话分道：一个宿主进程可以同时服务多个会话。 */
    const lanes = new Map<string, SessionQueue<SessionUpdate>>();

    const app = new ClientApp({ name: 'noema-acp-client' })
      .onRequest(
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
      )
      .onNotification(
        'session/update',
        ({ params }: ClientNotificationContext<SessionNotification>) => {
          lanes.get(params.sessionId)?.push(params.update);
        },
      );

    const stream = ndJsonStream(
      Writable.toWeb(child.stdin) as unknown as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
    );
    const connection = app.connect(stream);

    let initialized;
    try {
      initialized = await connection.agent.request('initialize', {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {},
        clientInfo: { name: 'Noema', version: '0.7.6' },
      });
    } catch (error) {
      const tail = stderr.join('').trim();
      try {
        connection.close();
        if (child.exitCode === null && child.signalCode === null) child.kill();
      } catch {
        // 起的进程已经没了：不用再收一次。
      }
      throw new Error(
        `${(error as Error).message}${tail ? ` — ${tail.slice(-600)}` : ''}`,
      );
    }
    const capabilities = negotiateCapabilities(
      dialect.fallbackCapabilities,
      initialized.agentCapabilities,
    );
    const exited =
      child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve()
        : new Promise<void>((resolve) => child.once('exit', () => resolve()));

    let closed = false;
    return {
      agent: connection.agent,
      capabilities,
      mcpServers: capabilities.mcpTransports.length
        ? ((options.mcpServers ?? []) as McpServer[])
        : [],
      queue(sessionId: string) {
        let lane = lanes.get(sessionId);
        if (!lane) {
          lane = new SessionQueue<SessionUpdate>();
          lanes.set(sessionId, lane);
        }
        return lane;
      },
      stderrTail() {
        return stderr.join('').trim();
      },
      async close() {
        if (!closed) {
          closed = true;
          connection.close();
          if (child.exitCode === null && child.signalCode === null)
            child.kill();
        }
        await exited;
        if (patchPath) {
          try {
            fs.rmSync(patchPath, { force: true });
          } catch {
            // 临时补丁删不掉不影响会话结束。
          }
        }
      },
    };
  }

  function sessionHandle(
    options: HostOpenOptions,
    link: Connection,
    providerSessionId: string,
    initialOptions: readonly SessionConfigOption[] | null | undefined = [],
    initialModes:
      | {
          currentModeId: string;
          availableModes: readonly {
            id: string;
            name: string;
            description?: string | null;
          }[];
        }
      | null
      | undefined = null,
  ): HostSession {
    let currentModes = initialModes
      ? {
          currentModeId: initialModes.currentModeId,
          available: initialModes.availableModes.map((mode) => ({
            id: mode.id,
            name: mode.name,
            ...(mode.description ? { description: mode.description } : {}),
          })),
        }
      : null;
    const queue = link.queue(providerSessionId);
    let currentOptions = flattenConfigOptions(initialOptions);

    const prompt = async (
      text: string,
      onEvent: (event: HostEvent) => void,
    ): Promise<HostTurn> => {
      let finished = false;
      const drain = (async () => {
        for (let count = 0; count < MAX_TURN_UPDATES; count += 1) {
          const update = queue.take();
          if (update) {
            for (const event of mapUpdates(update)) onEvent(event);
            continue;
          }
          if (finished) return;
          await queue.wait();
        }
      })();
      try {
        const response = await link.agent.request('session/prompt', {
          sessionId: providerSessionId,
          prompt: [{ type: 'text', text }],
        });
        const usage = readUsage((response as { usage?: unknown }).usage);
        return { ...turnFrom(response.stopReason), usage };
      } catch (error) {
        const detail = link.stderrTail();
        return {
          status: 'failed',
          message: `${error instanceof Error ? error.message : String(error)}${detail ? `\n${detail}` : ''}`,
        };
      } finally {
        finished = true;
        queue.notify();
        await drain;
      }
    };

    return {
      id: options.sessionId,
      capabilities: link.capabilities,
      providerSessionId,
      get options() {
        return currentOptions;
      },
      get modes() {
        return currentModes ?? undefined;
      },
      async setMode(modeId) {
        if (!currentModes) throw new Error('宿主没有提供可切换的模式');
        await link.agent.request('session/set_mode', {
          sessionId: providerSessionId,
          modeId,
        });
        currentModes = { ...currentModes, currentModeId: modeId };
      },
      prompt,
      async setOption(configId, value) {
        const response = (await link.agent.request(
          'session/set_config_option',
          {
            sessionId: providerSessionId,
            configId,
            value,
          },
        )) as { configOptions?: SessionConfigOption[] | null };
        currentOptions = flattenConfigOptions(response.configOptions);
      },
      async cancel() {
        try {
          await link.agent.notify('session/cancel', {
            sessionId: providerSessionId,
          });
        } catch {
          // 会话已经结束时取消是 no-op。
        }
      },
      async close() {
        try {
          await link.agent.request('session/close', {
            sessionId: providerSessionId,
          });
        } catch {
          // 宿主不支持 close 或进程已经走了：直接收连接。
        }
        await link.close();
      },
    };
  }

  return {
    id: dialect.id,
    label: dialect.label,
    capabilities: dialect.fallbackCapabilities,
    ...(dialect.modelValue ? { modelValue: dialect.modelValue } : {}),

    async probe() {
      if (dialect.available) return dialect.available();
      const [binary] = dialect.command(process.env, { patchPath: null });
      return executableExists(binary);
    },

    async catalog(options: HostOpenOptions) {
      const link = await connect(options);
      try {
        const created = await link.agent.request('session/new', {
          cwd: options.workspace,
          mcpServers: link.mcpServers,
        });
        const configOptions = flattenConfigOptions(created.configOptions);
        const selector = configOptions.find((option) => option.id === 'model');
        return {
          models: (selector?.choices ?? []).map((choice) => ({
            value: choice.value,
            label: choice.label,
            ...(choice.group ? { group: choice.group } : {}),
          })),
          options: configOptions,
          ...(created.modes
            ? {
                modes: {
                  currentModeId: created.modes.currentModeId,
                  available: created.modes.availableModes.map((mode) => ({
                    id: mode.id,
                    name: mode.name,
                    ...(mode.description
                      ? { description: mode.description }
                      : {}),
                  })),
                },
              }
            : {}),
        };
      } catch (error) {
        const tail = link.stderrTail();
        throw new Error(
          `${(error as Error).message}${tail ? ` — ${tail.slice(-400)}` : ''}`,
        );
      } finally {
        await link.close();
      }
    },

    async open(options: HostOpenOptions): Promise<HostSession> {
      const link = await connect(options);
      try {
        const created = await link.agent.request('session/new', {
          cwd: options.workspace,
          mcpServers: link.mcpServers,
        });
        return sessionHandle(
          options,
          link,
          created.sessionId,
          created.configOptions,
          created.modes,
        );
      } catch (error) {
        await link.close();
        throw error;
      }
    },

    async resume(
      options: HostOpenOptions,
      providerSessionId: string,
    ): Promise<HostSession> {
      const link = await connect(options);
      if (!link.capabilities.sessionResume) {
        await link.close();
        throw new Error(`${dialect.label} 不支持恢复会话`);
      }
      try {
        const resumed = await link.agent.request('session/resume', {
          sessionId: providerSessionId,
          cwd: options.workspace,
          mcpServers: link.mcpServers,
        });
        return sessionHandle(
          options,
          link,
          providerSessionId,
          resumed.configOptions,
          resumed.modes,
        );
      } catch (error) {
        await link.close();
        throw error;
      }
    },

    async listSessions(
      options: HostOpenOptions,
    ): Promise<readonly HostSessionRecord[]> {
      const link = await connect(options);
      try {
        const listed = await link.agent.request('session/list', {
          cwd: options.workspace,
        });
        return listed.sessions.map((session) => ({
          id: session.sessionId,
          cwd: session.cwd,
          title: session.title ?? null,
          updatedAt: session.updatedAt ?? null,
        }));
      } finally {
        await link.close();
      }
    },
  };
}
