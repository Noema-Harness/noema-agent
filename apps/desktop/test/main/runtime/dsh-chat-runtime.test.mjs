import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DshChatRuntime,
  renderChatTask,
  toHostMcpServer,
} from '../../../src/main/runtime/dsh-chat-runtime.ts';

const CAPABILITIES = {
  mcpTransports: ['stdio', 'http'],
  sessionResume: true,
  sessionList: true,
  permissionPrompts: true,
  structuredTools: true,
  configOptions: true,
  images: false,
};

function hostWith(
  {
    text = 'final answer',
    status = 'accepted',
    message,
    usage = null,
    capabilities = CAPABILITIES,
  } = {},
  calls = [],
) {
  const configOptions = [
    {
      id: 'model',
      name: 'Model',
      currentValue: 'plain',
      choices: [
        { value: 'plain', label: 'Plain' },
        { value: '["other","deepseek-flash"]', label: 'other route' },
        { value: '["gateway","deepseek-flash"]', label: 'flash' },
      ],
    },
  ];
  function handle(options) {
    return {
      id: options.sessionId,
      providerSessionId: options.providerSessionId ?? 'session-1',
      capabilities,
      options: configOptions,
      async setOption(configId, value) {
        calls.push({ mode: 'setOption', configId, value });
      },
      async cancel() {
        calls.push({ mode: 'cancel' });
      },
      async close() {
        calls.push({ mode: 'close' });
      },
      async prompt(task, onEvent) {
        calls.push({ mode: 'prompt', task });
        if (text) onEvent({ kind: 'text', text });
        return {
          status,
          stopReason: status === 'accepted' ? 'end_turn' : 'refusal',
          message,
          usage,
        };
      },
    };
  }
  return {
    id: 'fake',
    label: 'Fake host',
    capabilities,
    modelValue: (model) => JSON.stringify(['gateway', model]),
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

async function drain(runtime, options) {
  const chunks = [];
  for await (const chunk of runtime.streamChat(options)) chunks.push(chunk);
  return chunks;
}

test('assistant messages from a member are attributed to that member', () => {
  const task = renderChatTask([
    { role: 'user', content: 'hi' },
    {
      role: 'assistant',
      content: 'hello',
      agentId: 'agent-x',
      senderName: '阿明',
    },
  ]);
  assert.match(task, /阿明：\nhello/u);
  assert.doesNotMatch(task, /Noema：\nhello/u);
});

test('renders a bounded, role-labelled conversation for the host', () => {
  const task = renderChatTask([
    { role: 'system', content: 'stable instructions' },
    { role: 'user', content: 'hello' },
    { role: 'assistant', content: 'hi' },
  ]);
  assert.match(task, /系统：/u);
  assert.match(task, /用户：\nhello/u);
  assert.match(task, /Noema：\nhi/u);
});

test('chat runtime opens a host session and yields the streamed text', async () => {
  const calls = [];
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'final answer' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
  });
  const chunks = await drain(runtime, {
    messages: [{ role: 'user', content: 'hello' }],
  });
  assert.deepEqual(chunks, ['final answer']);
  assert.equal(calls[0].mode, 'open');
  assert.deepEqual(calls[0].mcpServers, []);
  assert.equal(calls[0].permissionMode, 'ask');
  const prompt = calls.find((call) => call.mode === 'prompt');
  assert.match(prompt.task, /hello/u);
  assert.equal(calls.at(-1).mode, 'close');
});

test('chat runtime resumes the host session and only sends the next user turn', async () => {
  const calls = [];
  const sessions = [];
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'answer' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
    onSessionId: (id) => sessions.push(id),
  });
  await drain(runtime, {
    messages: [
      { role: 'user', content: 'first question' },
      { role: 'assistant', content: 'first answer' },
      { role: 'user', content: 'second question' },
    ],
  });
  assert.deepEqual(sessions, ['session-1']);
  assert.equal(calls[0].mode, 'open');
  assert.match(calls[0].sessionId, /new/u);

  await drain(runtime, {
    messages: [
      { role: 'user', content: 'first question' },
      { role: 'assistant', content: 'first answer' },
      { role: 'user', content: 'second question' },
    ],
  });
  const resume = calls.find((call) => call.mode === 'resume');
  assert.equal(resume.providerSessionId, 'session-1');
  const prompts = calls.filter((call) => call.mode === 'prompt');
  assert.match(prompts[1].task, /second question/u);
  assert.doesNotMatch(prompts[1].task, /first question/u);

  runtime.resetSession();
  await drain(runtime, {
    messages: [
      { role: 'user', content: 'old polluted question' },
      { role: 'assistant', content: 'old polluted answer' },
      { role: 'user', content: 'clean question' },
    ],
  });
  const opens = calls.filter((call) => call.mode === 'open');
  assert.equal(opens.length, 2);
  const lastPrompt = calls.filter((call) => call.mode === 'prompt').at(-1);
  assert.match(lastPrompt.task, /clean question/u);
  assert.doesNotMatch(lastPrompt.task, /old polluted/u);
});

test('chat runtime hands the Noema tool session to the host as an http MCP server', async () => {
  const calls = [];
  const descriptor = {
    serverName: 'noema',
    url: 'http://127.0.0.1:1234/mcp',
    headers: { Authorization: 'Bearer token' },
  };
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'final answer' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
    toolSession: { descriptor },
  });
  await drain(runtime, { messages: [{ role: 'user', content: 'hello' }] });
  assert.deepEqual(calls[0].mcpServers, [
    {
      type: 'http',
      name: 'noema',
      url: 'http://127.0.0.1:1234/mcp',
      headers: { Authorization: 'Bearer token' },
    },
  ]);
});

test('chat runtime sets the model only when the host offers that value', async () => {
  const calls = [];
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'ok' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
  });
  await drain(runtime, { messages: [{ role: 'user', content: 'hello' }] });
  const applied = calls.filter((call) => call.mode === 'setOption');
  assert.deepEqual(applied, [
    {
      mode: 'setOption',
      configId: 'model',
      value: '["gateway","deepseek-flash"]',
    },
  ]);

  const otherCalls = [];
  const other = new DshChatRuntime({
    host: hostWith({ text: 'ok' }, otherCalls),
    workspacePath: 'C:\\workspace',
    model: 'no-such-model',
  });
  await drain(other, { messages: [{ role: 'user', content: 'hello' }] });
  assert.equal(
    otherCalls.filter((call) => call.mode === 'setOption').length,
    0,
  );
});

test('chat runtime resumes only when the binding belongs to the current host', async () => {
  const calls = [];
  const switches = [];
  const bindings = [];
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'answer' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
    sessionId: 'session-1',
    hostId: 'another-host',
    onHostSwitch: (info) => switches.push(info),
    onBinding: (binding) => bindings.push(binding),
  });
  await drain(runtime, {
    messages: [
      { role: 'user', content: 'earlier question' },
      { role: 'assistant', content: 'earlier answer' },
      { role: 'user', content: 'next question' },
    ],
    handoffEffects: () => '改过 src/a.ts（+3/−1）',
  });

  assert.equal(calls.filter((call) => call.mode === 'resume').length, 0);
  const open = calls.find((call) => call.mode === 'open');
  assert.ok(open, 'a mismatched binding must open a fresh session');
  const prompt = calls.find((call) => call.mode === 'prompt');
  assert.match(prompt.task, /你接手了一段已经在进行的对话/u);
  assert.match(prompt.task, /earlier question/u);
  assert.match(prompt.task, /用户：\nnext question/u);
  assert.deepEqual(switches, [
    { fromHostId: 'another-host', toHostId: 'fake', reason: 'host-changed' },
  ]);
  assert.deepEqual(bindings.at(-1), {
    hostId: 'fake',
    providerSessionId: 'session-1',
  });
});

test('chat runtime prefers the dialect value over an earlier matching choice', async () => {
  const calls = [];
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'ok' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
  });
  await drain(runtime, { messages: [{ role: 'user', content: 'hello' }] });
  assert.deepEqual(
    calls.filter((call) => call.mode === 'setOption'),
    [
      {
        mode: 'setOption',
        configId: 'model',
        value: '["gateway","deepseek-flash"]',
      },
    ],
  );
});

test('chat runtime fails closed when the host does not finish the turn', async () => {
  const runtime = new DshChatRuntime({
    host: hostWith({ status: 'refused', message: 'provider rejected' }),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
  });
  await assert.rejects(
    () => drain(runtime, { messages: [{ role: 'user', content: 'hello' }] }),
    /provider rejected/u,
  );
});

test('chat runtime refuses to start without a model', async () => {
  const runtime = new DshChatRuntime({
    host: hostWith(),
    workspacePath: 'C:\\workspace',
  });
  await assert.rejects(
    () => drain(runtime, { messages: [{ role: 'user', content: 'hello' }] }),
    /尚未选择模型/u,
  );
});

test('an MCP descriptor without a resolved URL is not handed to the host', () => {
  const runtime = new DshChatRuntime({
    host: hostWith(),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
    toolSession: { descriptor: { serverName: 'noema', url: null } },
  });
  assert.equal(runtime.toolSession.descriptor.url, null);
  assert.deepEqual(
    toHostMcpServer({ serverName: 'x', url: 'http://127.0.0.1:1/mcp' }),
    {
      type: 'http',
      name: 'x',
      url: 'http://127.0.0.1:1/mcp',
    },
  );
});

test('a host permission request reaches the caller handler', async () => {
  const calls = [];
  const runtime = new DshChatRuntime({
    host: hostWith({ text: 'ok' }, calls),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
  });
  const seen = [];
  await drain(runtime, {
    messages: [{ role: 'user', content: 'hello' }],
    onPermission: async (request) => {
      seen.push(request.title);
      return { optionId: 'allow-once' };
    },
  });
  const open = calls.find((call) => call.mode === 'open');
  assert.equal(typeof open.onPermission, 'function');
  const decision = await open.onPermission({
    requestId: 'session-1:call-1',
    sessionId: 'noema-chat-new',
    title: 'run npm test',
    options: [{ id: 'allow-once', label: '允许', kind: 'allow_once' }],
  });
  assert.deepEqual(seen, ['run npm test']);
  assert.deepEqual(decision, { optionId: 'allow-once' });
});

test('host-reported usage reaches the caller once per turn', async () => {
  const calls = [];
  const host = hostWith(
    { text: 'ok', usage: { inputTokens: 9, outputTokens: 4, totalTokens: 13 } },
    calls,
  );
  const runtime = new DshChatRuntime({
    host,
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
  });
  const usage = [];
  await drain(runtime, {
    messages: [{ role: 'user', content: 'hello' }],
    onUsage: (value) => usage.push(value),
  });
  assert.deepEqual(usage, [
    { inputTokens: 9, outputTokens: 4, totalTokens: 13 },
  ]);
});

test('switching to a host without an MCP channel is reported, not disguised', async () => {
  const calls = [];
  const switches = [];
  const runtime = new DshChatRuntime({
    host: hostWith(
      { text: 'answer', capabilities: { ...CAPABILITIES, mcpTransports: [] } },
      calls,
    ),
    workspacePath: 'C:\\workspace',
    model: 'deepseek-flash',
    sessionId: 'session-1',
    hostId: 'another-host',
    onHostSwitch: (info) => switches.push(info),
  });
  await drain(runtime, {
    messages: [{ role: 'user', content: 'continue' }],
  });
  assert.deepEqual(switches, [
    {
      fromHostId: 'another-host',
      toHostId: 'fake',
      reason: 'host-changed-without-tools',
    },
  ]);
});
