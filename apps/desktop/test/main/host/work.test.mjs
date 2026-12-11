import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyFailure,
  createHostWorkAdapter,
  toolCategoryOf,
} from '../../../src/main/host/work.ts';

const CAPABILITIES = {
  mcpTransports: ['stdio', 'http'],
  sessionResume: true,
  sessionList: true,
  permissionPrompts: true,
  structuredTools: true,
  configOptions: true,
  images: false,
};

/** 一个假宿主：按剧本发端口事件，返回给定的回合结果。 */
function hostWith(script = {}, calls = []) {
  const events = script.events ?? [];
  function handle(options) {
    return {
      id: options.sessionId,
      providerSessionId: options.providerSessionId ?? 'provider-session-1',
      capabilities: CAPABILITIES,
      options: [],
      async setOption() {},
      async cancel() {
        calls.push({ mode: 'cancel' });
      },
      async close() {
        calls.push({ mode: 'close' });
      },
      async prompt(task, onEvent) {
        calls.push({ mode: 'prompt', task });
        for (const event of events) onEvent(event);
        return script.turn ?? { status: 'accepted', stopReason: 'end_turn' };
      },
    };
  }
  return {
    id: 'fake',
    label: 'Fake host',
    capabilities: CAPABILITIES,
    async probe() {
      return true;
    },
    async open(options) {
      calls.push({ mode: 'open', ...options });
      return handle(options);
    },
    async resume(options, providerSessionId) {
      calls.push({ mode: 'resume', ...options, providerSessionId });
      return handle({ ...options, providerSessionId });
    },
  };
}

function adapterWith(script = {}, calls = []) {
  const host = hostWith(script, calls);
  return {
    adapter: createHostWorkAdapter({
      host,
      providerBaseUrl: 'https://api.deepseek.com/v1',
      getApiKey: () => 'sk-test',
      getPermissionMode: () => 'ask',
    }),
    calls,
  };
}

test('a work task opens a host session, streams text and completes', async () => {
  const { adapter, calls } = adapterWith({
    events: [
      { kind: 'text', text: 'done: ' },
      { kind: 'text', text: 'all good' },
    ],
  });
  const seen = [];
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'fix the build',
    model: 'deepseek-v4-flash',
    onEvent: (event) => seen.push(event),
  });
  const started = await handle.started;
  assert.equal(started.sessionId, 'provider-session-1');
  const done = await handle.done;
  assert.equal(done.status, 'completed');
  assert.equal(done.result, 'done: all good');
  assert.equal(done.workspaceMutationStatus, 'none');

  const open = calls.find((call) => call.mode === 'open');
  assert.deepEqual(open.config, {
    model: 'deepseek-v4-flash',
    baseURL: 'https://api.deepseek.com/v1',
  });
  assert.equal(open.env.NOEMA_MODEL_API_KEY, 'sk-test');
  assert.equal(open.permissionMode, 'ask');
  assert.ok(seen.some((event) => event.type === 'session'));
  assert.ok(
    seen.some((event) => event.type === 'final' && event.status === 'accepted'),
  );
});

test('a read-only profile never inherits the executor permission', async () => {
  const { adapter, calls } = adapterWith();
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'inspect',
    model: 'm',
    profile: 'noema',
  });
  await handle.started;
  await handle.done;
  assert.equal(
    calls.find((call) => call.mode === 'open').permissionMode,
    'read-only',
  );
});

test('tool calls become tool-call/tool-result events and file events mark the mutation', async () => {
  const { adapter } = adapterWith({
    events: [
      {
        kind: 'tool',
        toolCallId: 'call-1',
        title: 'write_file',
        status: 'pending',
        toolKind: 'edit',
      },
      {
        kind: 'file',
        toolCallId: 'call-1',
        path: 'C:\\workspace\\a.txt',
        oldText: null,
        newText: 'hi',
      },
      {
        kind: 'tool',
        toolCallId: 'call-1',
        title: 'write_file',
        status: 'completed',
        toolKind: 'edit',
      },
    ],
  });
  const seen = [];
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'write a file',
    model: 'm',
    onEvent: (event) => seen.push(event),
  });
  const done = await handle.done;
  const call = seen.find((event) => event.type === 'tool-call');
  assert.equal(call.category, 'edit');
  assert.equal(call.hasSideEffect, true);
  assert.equal(call.count, 1);
  const result = seen.find((event) => event.type === 'tool-result');
  assert.equal(result.status, 'succeeded');
  assert.equal(result.effectStatus, 'applied');
  assert.equal(done.workspaceMutationStatus, 'mutation_succeeded');
});

test('a repeated tool call stops the task as a tool loop', async () => {
  const repeated = Array.from({ length: 3 }, (_, index) => ({
    kind: 'tool',
    toolCallId: `call-${index}`,
    title: 'read_file',
    status: 'pending',
    toolKind: 'read',
  }));
  const { adapter } = adapterWith({ events: repeated });
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'loop',
    model: 'm',
  });
  const done = await handle.done;
  assert.equal(done.status, 'failed');
  assert.equal(done.errorCode, 'dsh_tool_loop');
});

test('an interrupted task reports interrupted without an error code', async () => {
  const { adapter, calls } = adapterWith({
    turn: { status: 'interrupted', stopReason: 'cancelled' },
  });
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'stop me',
    model: 'm',
  });
  await handle.started;
  handle.stop();
  const done = await handle.done;
  assert.equal(done.status, 'interrupted');
  assert.equal(done.errorCode, undefined);
  assert.ok(calls.some((call) => call.mode === 'cancel'));
});

test('a refused turn keeps the failure code the workers branch on', async () => {
  const { adapter } = adapterWith({
    turn: {
      status: 'refused',
      stopReason: 'refusal',
      message: 'Error: HTTP 401 from provider',
    },
  });
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'x',
    model: 'm',
  });
  const done = await handle.done;
  assert.equal(done.status, 'failed');
  assert.equal(done.errorCode, 'dsh_provider_rejected');
});

test('work tasks run on the host provider when Noema has no gateway', async () => {
  const calls = [];
  const adapter = createHostWorkAdapter({
    host: hostWith({ events: [{ kind: 'text', text: 'ok' }] }, calls),
    providerBaseUrl: 'https://api.deepseek.com/v1',
    getApiKey: () => null,
  });
  const events = [];
  const handle = await adapter.startTask({
    workspacePath: 'C:\\w',
    task: 'x',
    model: '["host-route","model-a"]',
    onEvent: (event) => events.push(event),
  });
  const done = await handle.done;
  assert.equal(done.status, 'completed');
  const open = calls.find((call) => call.mode === 'open');
  assert.ok(open);
  // 没配 Noema 网关时，不往宿主塞 config/env：宿主用它自己已经可用的 provider。
  assert.equal(open.config, undefined);
  assert.equal(open.env, undefined);
});

test('failure classification maps rate limits and stop reasons', () => {
  assert.equal(
    classifyFailure({ status: 'failed', stopReason: 'max_tokens' }, '')
      .errorCode,
    'dsh_max_tokens',
  );
  const limited = classifyFailure(
    { status: 'failed', message: 'RATE_LIMIT Soonest reset ~ 42s' },
    '',
  );
  assert.equal(limited.errorCode, 'dsh_rate_limited');
  assert.equal(limited.retryAfterSeconds, 42);
  assert.equal(
    classifyFailure({ status: 'failed', message: 'boom' }, '').errorCode,
    'dsh_process_failed',
  );
});

test('tool titles map to categories when the host reports no kind', () => {
  assert.equal(toolCategoryOf('write_file', 'other'), 'write');
  assert.equal(toolCategoryOf('apply_patch', 'other'), 'edit');
  assert.equal(toolCategoryOf('pwsh', 'other'), 'command');
  assert.equal(toolCategoryOf('grep', 'other'), 'search');
  assert.equal(toolCategoryOf('whatever', 'other'), 'other');
});

test('a host-reported usage rides out with the work outcome', async () => {
  const usage = { inputTokens: 7, outputTokens: 3, totalTokens: 10 };
  const host = hostWith({
    events: [{ kind: 'text', text: 'done' }],
    turn: { status: 'accepted', stopReason: 'end_turn', usage },
  });
  const adapter = createHostWorkAdapter({
    host,
    providerBaseUrl: 'http://127.0.0.1:11434/v1',
    getApiKey: () => 'test-key',
  });
  const handle = await adapter.startTask({
    workspacePath: 'C:\\workspace',
    task: 'do work',
    model: 'test-model',
  });
  const outcome = await handle.done;
  assert.equal(outcome.status, 'completed');
  assert.deepEqual(outcome.usage, usage);
});
