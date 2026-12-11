import type { BrowserWindow } from 'electron';
import { createAgentRuntimePair } from '../agents/agent-runtime-core.ts';
import { RootAgent } from '../agents/root-agent.mjs';
import { firstHost } from '../host/catalog.ts';
import { createHostWorkAdapter } from '../host/work.ts';
import { CHANNELS } from '../ipc/root-ipc.mjs';
import type { RootStore } from '../storage/root-store.mjs';
import type { ProviderRuntime } from './provider-runtime';

const MODEL_EVENTS = new Set([
  'models-updated',
  'model-selected',
  'provider-configured',
  'web-search-configured',
]);

export interface AgentRuntimeOptions {
  rootStore: RootStore;
  providerRuntime: ProviderRuntime;
  userDataPath: string;
  getMainWindow: () => BrowserWindow | null;
  recordDiagnosticEvent: (event: Record<string, unknown>) => void;
  /** 宿主自己列出的模型；界面用它代替 Noema 网关的模型列表。 */
  listHostModels?: () => Promise<readonly { value: string; label: string }[]>;
}

export interface AgentRuntime {
  dshProjectExecutor: ReturnType<typeof createHostWorkAdapter> | null;
  rootAgent: RootAgent;
  agentRuntimes: Awaited<ReturnType<typeof createAgentRuntimePair>>;
}

export async function createAgentRuntime(
  options: AgentRuntimeOptions,
): Promise<AgentRuntime> {
  const {
    rootStore,
    providerRuntime,
    userDataPath,
    getMainWindow,
    recordDiagnosticEvent,
  } = options;
  const {
    provider,
    providerSecretStore,
    modelUsageStore,
    webSearchSecretStore,
  } = providerRuntime;

  let dshProjectExecutor: ReturnType<typeof createHostWorkAdapter> | null =
    null;
  try {
    const rawBaseUrl = providerSecretStore.getBaseUrl() ?? null;
    const baseUrl =
      providerSecretStore.isConfigured() &&
      typeof rawBaseUrl === 'string' &&
      rawBaseUrl
        ? rawBaseUrl.endsWith('/v1')
          ? rawBaseUrl
          : `${rawBaseUrl.replace(/\/+$/u, '')}/v1`
        : null;
    // 宿主管模型：即使 Noema 没配网关，后台 agent 也能用宿主自己的 provider 跑。
    const host = firstHost({ userDataPath });
    if (await host.probe()) {
      const executionPermission =
        rootStore.getExecutionPermissions().externalFiles ?? 'ask';
      dshProjectExecutor = createHostWorkAdapter({
        host,
        providerBaseUrl: baseUrl,
        // 没配网关时必须返回 null，而不是空串：null 才表示"走宿主自己的 provider"。
        getApiKey: () =>
          providerSecretStore.isConfigured()
            ? (providerSecretStore.get() ?? null)
            : null,
        getPermissionMode: () =>
          (rootStore.getExecutionPermissions().externalFiles ?? 'ask') as
            | 'read-only'
            | 'ask'
            | 'allow',
      });
      recordDiagnosticEvent({
        module: 'host',
        operation: 'runtime.startup',
        status: 'ready',
        details: { phase: 'startup', host: host.id },
      });
      recordDiagnosticEvent({
        module: 'host',
        operation: 'runtime.permission',
        status: 'ready',
        details: { capability: executionPermission },
      });
    }
  } catch (error) {
    const code =
      typeof (error as { code?: unknown })?.code === 'string'
        ? (error as { code: string }).code
        : 'dsh_runtime_unavailable';
    recordDiagnosticEvent({
      module: 'host',
      operation: 'runtime.startup',
      status: 'unavailable',
      errorCode: code,
      details: { phase: 'startup' },
    });
  }

  const chatBackend = {
    kind: 'native' as const,
    streamChat: (options: Parameters<typeof provider.streamChat>[0]) =>
      provider.streamChat(options),
  };
  const agentRuntimes = await createAgentRuntimePair({
    userDataPath,
    noemaRuntime: chatBackend,
    executorRuntime: chatBackend,
  });
  const recordRootTurnEvent = (payload: Record<string, unknown>) => {
    const coreType =
      payload.type === 'turn-started'
        ? 'turn.started'
        : payload.type === 'turn-completed'
          ? 'turn.completed'
          : payload.type === 'turn-failed'
            ? 'turn.failed'
            : null;
    if (!coreType) return;
    void agentRuntimes.noema
      .appendEvent({
        type: coreType,
        payload: {
          turnId: payload.turnId,
          attempt: payload.attempt,
          ...(typeof payload.model === 'string'
            ? { model: payload.model }
            : {}),
          ...(typeof payload.code === 'string' ? { code: payload.code } : {}),
        },
      })
      .catch(() => {
        recordDiagnosticEvent({
          module: 'agent.runtime',
          operation: 'event.append',
          status: 'failed',
          details: { agentId: 'noema', eventType: coreType },
        });
      });
  };

  const rootAgent = new RootAgent({
    store: rootStore,
    provider,
    recordDiagnosticEvent,
    secretStore: providerSecretStore,
    webSearchSecretStore,
    listHostModels: options.listHostModels,
    recordExternalUsage: (record) => modelUsageStore.recordExternal(record),
    allowRootActions: false,
    allowHistorySearch: false,
    recoverInterruptedTurns: false,
    emit: (payload) => {
      const eventPayload = payload as {
        type?: unknown;
        model?: unknown;
      };
      if (typeof eventPayload?.type !== 'string') return;
      recordRootTurnEvent(eventPayload as Record<string, unknown>);
      if (!MODEL_EVENTS.has(eventPayload.type)) return;
      const mainWindow = getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send(CHANNELS.modelStateEvent, {
          type: eventPayload.type,
          ...(eventPayload.type === 'model-selected' &&
          typeof eventPayload.model === 'string'
            ? { model: eventPayload.model }
            : {}),
        });
    },
  });

  return { dshProjectExecutor, rootAgent, agentRuntimes };
}
