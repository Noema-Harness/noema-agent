/**
 * 假的 ACP agent：只实现握手、开会话、一轮提问 + 一次权限请求。
 * 用来证明"任何说 ACP 的东西都能挂上来"，测试里不依赖装没装真宿主。
 */
import {
  AgentApp,
  PROTOCOL_VERSION,
  ndJsonStream,
} from '@agentclientprotocol/sdk';
import { Readable, Writable } from 'node:stream';

const app = new AgentApp({
  agentInfo: { name: 'fake-agent', version: '1.0.0' },
})
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: {
      loadSession: true,
      sessionCapabilities: { list: {}, resume: {} },
      mcpCapabilities: { http: true },
      promptCapabilities: { image: false },
    },
  }))
  .onRequest('session/new', () => ({
    sessionId: 'fake-session',
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: 'plain',
        options: [
          { value: 'plain', name: 'Plain' },
          {
            group: 'gateway',
            name: 'Gateway',
            options: [{ value: '["gateway","deepseek-flash"]', name: 'flash' }],
          },
        ],
      },
    ],
  }))
  .onRequest('session/resume', () => ({}))
  .onRequest('session/list', () => ({
    sessions: [{ sessionId: 'fake-session', cwd: process.cwd() }],
  }))
  .onRequest('session/set_config_option', ({ params }) => ({
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: String(params.value),
        options: [
          { value: 'plain', name: 'Plain' },
          { value: '["gateway","deepseek-flash"]', name: 'flash' },
        ],
      },
    ],
  }))
  .onRequest('session/prompt', async ({ params, client }) => {
    await client.notify('session/update', {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'hello ' },
      },
    });
    const permission = await client.request('session/request_permission', {
      sessionId: params.sessionId,
      toolCall: {
        toolCallId: 'call-1',
        title: 'run tests',
        kind: 'execute',
        status: 'pending',
      },
      options: [
        { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
        { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
      ],
    });
    const chosen =
      permission.outcome.outcome === 'selected'
        ? permission.outcome.optionId
        : 'cancelled';
    await client.notify('session/update', {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'tool_call',
        toolCallId: 'call-2',
        title: 'write file',
        kind: 'edit',
        status: 'completed',
        content: [
          {
            type: 'diff',
            path: '/tmp/fake.txt',
            oldText: null,
            newText: 'hello',
          },
        ],
      },
    });
    await client.notify('session/update', {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: chosen },
      },
    });
    return {
      stopReason: 'end_turn',
      usage: {
        inputTokens: 120,
        outputTokens: 30,
        totalTokens: 150,
        thoughtTokens: 7,
      },
    };
  })
  .onRequest('session/close', () => ({}));

app.connect(
  ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)),
);
