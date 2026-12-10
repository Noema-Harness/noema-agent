import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createAcpHost,
  negotiateCapabilities,
  readUsage,
  turnFrom,
} from '../../../src/main/host/acp/host.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const fakeAgent = path.resolve(
  here,
  '../../../test-support/fake-acp-agent.mjs',
);

function fakeDialect(overrides = {}) {
  return {
    id: 'fake',
    label: 'Fake ACP',
    command: () => [process.execPath, fakeAgent],
    available: async () => true,
    fallbackCapabilities: {
      mcpTransports: ['stdio'],
      sessionResume: false,
      sessionList: false,
      permissionPrompts: true,
      structuredTools: true,
      configOptions: false,
      images: false,
    },
    ...overrides,
  };
}

function workspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'noema-host-'));
}

test('an ACP host opens a session, streams text and settles the turn from the agent', async () => {
  const root = workspace();
  const host = createAcpHost(fakeDialect());
  const seen = [];
  const session = await host.open({
    workspace: root,
    sessionId: 'noema-session-1',
    onPermission: async (request) => {
      seen.push(request.title);
      return { optionId: 'allow' };
    },
  });
  try {
    assert.equal(session.id, 'noema-session-1');
    assert.equal(session.providerSessionId, 'fake-session');
    assert.equal(session.capabilities.sessionResume, true);
    assert.deepEqual(session.capabilities.mcpTransports, ['stdio', 'http']);

    const events = [];
    const turn = await session.prompt('do it', (event) => events.push(event));
    assert.equal(turn.status, 'accepted');
    assert.equal(turn.stopReason, 'end_turn');
    assert.deepEqual(seen, ['run tests']);
    const text = events
      .filter((event) => event.kind === 'text')
      .map((event) => event.text)
      .join('');
    assert.equal(text, 'hello allow');
    const file = events.find((event) => event.kind === 'file');
    assert.deepEqual(file, {
      kind: 'file',
      toolCallId: 'call-2',
      path: '/tmp/fake.txt',
      oldText: null,
      newText: 'hello',
    });
    const tools = events.filter((event) => event.kind === 'tool');
    assert.equal(tools.at(-1).toolKind, 'edit');
    assert.equal(tools.at(-1).status, 'completed');
  } finally {
    await session.close();
    fs.rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

test('a permission request without a handler fails closed instead of approving', async () => {
  const root = workspace();
  const host = createAcpHost(fakeDialect());
  const session = await host.open({
    workspace: root,
    sessionId: 'noema-session-2',
  });
  try {
    const events = [];
    const turn = await session.prompt('do it', (event) => events.push(event));
    assert.equal(turn.status, 'accepted');
    const text = events
      .filter((event) => event.kind === 'text')
      .map((event) => event.text)
      .join('');
    assert.equal(text, 'hello cancelled');
  } finally {
    await session.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('capabilities come from the agent, with the dialect as the floor', () => {
  const base = fakeDialect().fallbackCapabilities;
  assert.equal(negotiateCapabilities(base, null), base);

  const negotiated = negotiateCapabilities(base, {
    loadSession: false,
    sessionCapabilities: { list: {}, resume: {} },
    mcpCapabilities: { http: true },
    promptCapabilities: { image: true },
  });
  assert.equal(negotiated.sessionResume, true);
  assert.equal(negotiated.sessionList, true);
  assert.equal(negotiated.images, true);
  assert.deepEqual(negotiated.mcpTransports, ['stdio', 'http']);
});

test("turn status only trusts the agent's stop reason", () => {
  assert.equal(turnFrom('end_turn').status, 'accepted');
  assert.equal(turnFrom('refusal').status, 'refused');
  assert.equal(turnFrom('cancelled').status, 'interrupted');
  assert.equal(turnFrom('max_turn_requests').status, 'unknown');
});

test('a session reports the host config options and updates them after a set', async () => {
  const root = workspace();
  const host = createAcpHost(fakeDialect());
  const session = await host.open({
    workspace: root,
    sessionId: 'noema-session-5',
  });
  try {
    const model = session.options.find((option) => option.id === 'model');
    assert.ok(model, 'model option should be advertised');
    assert.deepEqual(
      model.choices.map((choice) => choice.value),
      ['plain', '["gateway","deepseek-flash"]'],
    );
    await session.setOption('model', '["gateway","deepseek-flash"]');
    const updated = session.options.find((option) => option.id === 'model');
    assert.equal(updated.currentValue, '["gateway","deepseek-flash"]');
  } finally {
    await session.close();
    fs.rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

test('a session can set host options, resume by id and list what the host kept', async () => {
  const root = workspace();
  const host = createAcpHost(fakeDialect());
  try {
    const options = { workspace: root, sessionId: 'noema-session-3' };
    const session = await host.open(options);
    await session.setOption('model', 'some-model');
    await session.close();

    const resumed = await host.resume(
      { ...options, sessionId: 'noema-session-4' },
      'fake-session',
    );
    assert.equal(resumed.providerSessionId, 'fake-session');
    assert.equal(resumed.id, 'noema-session-4');
    await resumed.close();

    const listed = await host.listSessions(options);
    assert.deepEqual(
      listed.map((record) => record.id),
      ['fake-session'],
    );
    assert.equal(listed[0].cwd, root);
  } finally {
    fs.rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
  }
});

test('a host-reported usage rides along with the turn, and bad usage is dropped', async () => {
  const host = createAcpHost(fakeDialect());
  const session = await host.open({
    workspace: workspace(),
    sessionId: 'noema-chat-new',
  });
  const turn = await session.prompt('do it', () => {});
  await session.close();
  assert.equal(turn.status, 'accepted');
  assert.deepEqual(turn.usage, {
    inputTokens: 120,
    outputTokens: 30,
    totalTokens: 150,
    thoughtTokens: 7,
    cachedReadTokens: null,
    cachedWriteTokens: null,
  });
  assert.equal(readUsage(null), null);
  assert.equal(readUsage({ inputTokens: 'many', outputTokens: 3 }), null);
  assert.equal(
    readUsage({ inputTokens: 5, outputTokens: 4, totalTokens: -1 })
      ?.totalTokens,
    9,
  );
});
