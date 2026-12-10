import { createSocialTestStore } from '../../../test-support/social-team.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import Database from 'better-sqlite3';
import { RootStore } from '../../../src/main/storage/root-store.mjs';
import { SocialWorkService } from '../../../src/main/work/social-work-service.mjs';
import { SocialChatService } from '../../../src/main/chat/social-chat-service.mjs';
import { SocialProjectStore } from '../../../src/main/projects/social-project-store.mjs';
import { NoemaProjectExecutor } from '../../../src/main/host/native/executor.mjs';
import { captureWorkspaceIdentity } from '../../../src/main/platform/workspace-identity.ts';
import { DiagnosticsEventStore } from '../../../src/main/storage/diagnostics-event-store.mjs';

function makeStore(options = {}) {
  const db = new Database(':memory:');
  new RootStore(db);
  return { db, store: createSocialTestStore(db, options) };
}

function createWorkService(options) {
  return new SocialWorkService({
    getSelectedModel: () => 'test-model',
    ...options,
  });
}

function addCompletedMessage(store, { roomId, agentId, text }) {
  const turn = store.beginTurn({
    roomId,
    agentId,
    text,
    model: 'test-model',
  });
  store.appendAssistantDelta(turn.assistantMessageId, `答复：${text}`);
  store.completeReply(turn.assistantMessageId);
}

function makeAdapter({
  onStart = () => {},
  result = '任务结果。',
  status = 'completed',
} = {}) {
  return {
    async startTask(input) {
      onStart(input);
      input.onEvent({ type: 'status', phase: 'turn_start' });
      const stepId = `${input.taskId}-step-1`;
      input.onEvent({
        type: 'tool-call',
        count: 1,
        tool: 'write',
        stepId,
        externalCallId: 'call-write',
        category: 'write',
        hasSideEffect: true,
      });
      input.onEvent({
        type: 'tool-result',
        stepId,
        externalCallId: 'call-write',
        status: 'completed',
        effectStatus: 'applied',
      });
      return {
        started: Promise.resolve({ sessionId: 'session-room-task' }),
        done: Promise.resolve({
          status,
          sessionId: 'session-room-task',
          result,
          toolCallCount: 1,
          errorCode: status === 'failed' ? 'dsh_process_failed' : null,
          errorMessage: status === 'failed' ? 'synthetic failure' : null,
        }),
        stop: () => true,
      };
    },
  };
}

test('file boundary diagnostics keep only a finite reason code', async () => {
  const workspace = mkdtempSync(
    path.join(tmpdir(), 'noema-file-scan-diagnostics-'),
  );
  const { db, store } = makeStore();
  const diagnostics = new DiagnosticsEventStore(db);
  const service = createWorkService({
    store,
    adapter: {
      async startTask(input) {
        input.onEvent({
          type: 'tool-result',
          stepId: 'workspace-scan-step',
          externalCallId: 'workspace-scan-call',
          status: 'error',
          effectStatus: 'not_applied',
          reasonCode: 'workspace_hard_link_detected',
          filePath: 'C:\\private\\workspace\\linked.txt',
          content: 'PRIVATE_FILE_CONTENT_SENTINEL',
          hash: 'PRIVATE_CONTENT_HASH_SENTINEL',
          arguments: 'PRIVATE_TOOL_ARGUMENT_SENTINEL',
        });
        return {
          started: Promise.resolve({ sessionId: 'file-scan-session' }),
          done: Promise.resolve({
            status: 'completed',
            sessionId: 'file-scan-session',
            result: '工具因边界检查拒绝。',
            toolCallCount: 0,
          }),
          stop: () => true,
        };
      },
    },
    recordDiagnosticEvent: (event) =>
      diagnostics.record({ applicationExecutionId: 'test-app', ...event }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const started = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '检查工作区边界。',
    });
    await service.waitForTask(started.taskId);
    const [event] = diagnostics
      .query({ taskId: started.taskId })
      .filter((entry) => entry.operation === 'tool.result');
    assert.ok(
      event,
      JSON.stringify(diagnostics.query({ taskId: started.taskId })),
    );
    assert.equal(event.details.reasonCode, 'workspace_hard_link_detected');
    assert.equal(event.details.effectStatus, 'not_applied');
    const serialized = JSON.stringify(event);
    assert.doesNotMatch(serialized, /PRIVATE_FILE_CONTENT_SENTINEL/u);
    assert.doesNotMatch(serialized, /PRIVATE_CONTENT_HASH_SENTINEL/u);
    assert.doesNotMatch(serialized, /PRIVATE_TOOL_ARGUMENT_SENTINEL/u);
    assert.doesNotMatch(serialized, /C:\\\\private/u);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('project work publishes persisted model and authorization phase snapshots in event order', async () => {
  const workspace = mkdtempSync(
    path.join(tmpdir(), 'noema-progress-snapshots-'),
  );
  const { db, store } = makeStore();
  const diagnostics = new DiagnosticsEventStore(db);
  const snapshots = [];
  const service = createWorkService({
    store,
    adapter: {
      async startTask(input) {
        input.onEvent({ type: 'session', sessionId: 'progress-session' });
        input.onEvent({ type: 'status', phase: 'model_request' });
        input.onEvent({ type: 'status', phase: 'awaiting_authorization' });
        input.onEvent({
          type: 'tool-call',
          stepId: 'progress-step',
          externalCallId: 'progress-call',
          tool: 'run_command',
          category: 'command',
          hasSideEffect: true,
        });
        input.onEvent({
          type: 'tool-result',
          stepId: 'progress-step',
          externalCallId: 'progress-call',
          status: 'completed',
          effectStatus: 'applied',
        });
        return {
          started: Promise.resolve({ sessionId: 'progress-session' }),
          done: Promise.resolve({
            status: 'completed',
            sessionId: 'progress-session',
            result: '任务完成。',
            toolCallCount: 1,
          }),
          stop: () => true,
        };
      },
    },
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
    recordDiagnosticEvent: (event) =>
      diagnostics.record({ applicationExecutionId: 'test-app', ...event }),
    emit: (event) => {
      if (event.type === 'project-work-updated') snapshots.push(event.task);
    },
  });
  try {
    const started = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '展示真实的执行阶段。',
    });
    const completed = await service.waitForTask(started.taskId);
    const phases = snapshots.map((task) => task.phase);
    assert.ok(phases.indexOf('model_request') >= 0);
    assert.ok(
      phases.indexOf('awaiting_authorization') >
        phases.indexOf('model_request'),
    );
    assert.ok(
      phases.indexOf('tool_call') > phases.indexOf('awaiting_authorization'),
    );
    assert.equal(completed.status, 'completed');
    assert.equal(
      store
        .getRoomSnapshot('room-engineering-partner')
        .workTasks.find((task) => task.id === started.taskId).phase,
      completed.phase,
    );
    const phaseEvents = diagnostics
      .query({ taskId: started.taskId })
      .filter((event) => event.operation === 'task.phase');
    assert.ok(
      phaseEvents.some((event) => event.details.phase === 'model_request'),
    );
    assert.ok(
      phaseEvents.some(
        (event) => event.details.phase === 'awaiting_authorization',
      ),
    );
    assert.doesNotMatch(JSON.stringify(phaseEvents), /workspace|command|path/u);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('task file review restores exact originals and leaves concurrent edits untouched', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'noema-file-review-'));
  const target = path.join(workspace, 'result.txt');
  const createdTarget = path.join(workspace, 'created.txt');
  writeFileSync(target, 'before');
  const { db, store } = makeStore();
  const diagnostics = new DiagnosticsEventStore(db);
  let providerCall = 0;
  const provider = {
    async *streamChat({ onToolCalls }) {
      providerCall += 1;
      if (providerCall === 1) {
        onToolCalls([
          {
            id: 'write-existing',
            type: 'function',
            function: {
              name: 'write_file',
              arguments: JSON.stringify({
                path: 'result.txt',
                content: 'after',
              }),
            },
          },
          {
            id: 'write-created',
            type: 'function',
            function: {
              name: 'write_file',
              arguments: JSON.stringify({
                path: 'created.txt',
                content: 'created by Noema',
              }),
            },
          },
        ]);
        return;
      }
      yield '文件处理完成。';
    },
  };
  const service = createWorkService({
    store,
    adapter: new NoemaProjectExecutor({ provider }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
    recordDiagnosticEvent: (event) =>
      diagnostics.record({
        applicationExecutionId: 'file-review-test',
        ...event,
      }),
  });
  try {
    const started = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '写入文件。',
    });
    const completed = await service.waitForTask(started.taskId);
    assert.equal(completed.fileChanges.length, 2);
    const existingChange = completed.fileChanges.find(
      (change) => change.relativePath === 'result.txt',
    );
    const createdChange = completed.fileChanges.find(
      (change) => change.relativePath === 'created.txt',
    );
    assert.equal(existingChange.state, 'applied');
    assert.equal(createdChange.state, 'applied');
    assert.equal(readFileSync(target, 'utf8'), 'after');
    assert.equal(readFileSync(createdTarget, 'utf8'), 'created by Noema');
    const diagnosticText = JSON.stringify(
      diagnostics.query({ taskId: started.taskId }),
    );
    assert.doesNotMatch(
      diagnosticText,
      /result\.txt|created\.txt|external change|created by Noema|before|after/u,
    );
    assert.doesNotMatch(diagnosticText, /[a-f0-9]{64}/u);

    const realBoundaryScanner = service.workspaceFileBoundaryScanner;
    service.workspaceFileBoundaryScanner = async () => ({
      ok: false,
      code: 'workspace_identity_changed',
    });
    await assert.rejects(
      service.reviewFileChange({
        taskId: started.taskId,
        changeId: existingChange.id,
        action: 'revert',
      }),
      /工作区身份或文件边界检查/u,
    );
    assert.equal(readFileSync(target, 'utf8'), 'after');
    service.workspaceFileBoundaryScanner = realBoundaryScanner;

    const reverted = await service.reviewFileChange({
      taskId: started.taskId,
      changeId: existingChange.id,
      action: 'revert',
    });
    assert.equal(readFileSync(target, 'utf8'), 'before');
    assert.equal(
      reverted.fileChanges.find((change) => change.id === existingChange.id)
        .state,
      'reverted',
    );
    writeFileSync(createdTarget, 'external change');
    await assert.rejects(
      service.reviewFileChange({
        taskId: started.taskId,
        changeId: createdChange.id,
        action: 'revert',
      }),
      /拒绝撤回/u,
    );
    assert.equal(readFileSync(createdTarget, 'utf8'), 'external change');
    assert.equal(
      store
        .getSocialWorkTask(started.taskId)
        .fileChanges.find((change) => change.id === createdChange.id).state,
      'conflict',
    );
    const keptConflict = await service.reviewFileChange({
      taskId: started.taskId,
      changeId: createdChange.id,
      action: 'keep',
    });
    assert.equal(readFileSync(createdTarget, 'utf8'), 'external change');
    assert.equal(
      keptConflict.fileChanges.find((change) => change.id === createdChange.id)
        .state,
      'kept',
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('new-model execution cannot start until a provider model is selected', async () => {
  const { db, store } = makeStore();
  const service = new SocialWorkService({
    store,
    adapter: makeAdapter(),
    secretStore: { isConfigured: () => true },
    getSelectedModel: () => null,
    chooseWorkspace: async () => tmpdir(),
  });
  try {
    assert.deepEqual(service.getReadiness(), {
      available: false,
      reasonCode: 'model_unselected',
      reason: '请先在设置中选择一个当前可用的模型。',
    });
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('project-work readiness returns stable codes for every unavailable owner', async () => {
  const { db, store } = makeStore();
  let adapter = makeAdapter();
  let configured = true;
  let model = 'test-model';
  const service = new SocialWorkService({
    store,
    adapter,
    secretStore: { isConfigured: () => configured },
    getSelectedModel: () => model,
    chooseWorkspace: async () => null,
  });
  try {
    assert.deepEqual(service.getReadiness(), {
      available: true,
      reasonCode: null,
      reason: null,
    });
    model = null;
    assert.equal(service.getReadiness().reasonCode, 'model_unselected');
    configured = false;
    assert.equal(service.getReadiness().reasonCode, 'provider_unconfigured');
    adapter = null;
    service.adapter = adapter;
    assert.equal(service.getReadiness().reasonCode, 'executor_unavailable');
    await service.shutdown();
    assert.equal(service.getReadiness().reasonCode, 'app_shutting_down');
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('a project paused while its workspace picker is open cannot start file work', async () => {
  const { db, store } = makeStore();
  let paused = false;
  const launches = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter({ onStart: (input) => launches.push(input) }),
    secretStore: { isConfigured: () => true },
    assertWorkAllowed: () => {
      if (paused) throw new Error('项目等待用户评审');
    },
    chooseWorkspace: async () => {
      paused = true;
      return tmpdir();
    },
  });
  try {
    await assert.rejects(
      service.startTask({
        roomId: 'room-engineering-partner',
        agentId: 'engineering-partner',
        prompt: '修改说明。',
      }),
      /等待用户评审/,
    );
    assert.equal(launches.length, 0);
    assert.equal(store.listRoomWorkTasks('room-engineering-partner').length, 0);
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('an ordinary specialist message reaches the real work lifecycle without a separate execution mode', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-natural-work-'));
  const { db, store } = makeStore();
  const launches = [];
  const work = createWorkService({
    store,
    adapter: makeAdapter({ onStart: (input) => launches.push(input) }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => directory,
  });
  const chat = new SocialChatService({
    store,
    provider: {
      async *streamChat(input) {
        input.onToolCalls([
          {
            id: 'call-work',
            function: {
              name: 'start_project_work',
              arguments: JSON.stringify({
                agent_id: 'engineering-partner',
                task: '检查项目依赖并报告问题。',
              }),
            },
          },
        ]);
        yield* [];
      },
    },
    secretStore: { isConfigured: () => true },
    getSelectedModel: () => 'test-model',
    getRootState: async () => ({
      connected: true,
      selectedModel: 'test-model',
    }),
    getProjectWorkReadiness: () => work.getReadiness(),
    startProjectWork: (input, signal) => work.startTask({ ...input, signal }),
  });
  try {
    const sent = chat.sendMessage({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      text: '帮我检查这个项目的依赖。',
    });
    await new Promise((resolve) => setImmediate(resolve));
    await chat.active.get('room-engineering-partner')?.done;
    const [task] = store.listRoomWorkTasks('room-engineering-partner');
    assert.ok(task);
    await work.waitForTask(task.id);
    assert.equal(task.agentId, 'engineering-partner');
    assert.equal(task.taskPrompt, '检查项目依赖并报告问题。');
    assert.equal(store.getSocialMessage(task.sourceMessageId).role, 'user');
    assert.equal(task.caseReuseRequested, false);
    assert.equal(launches.length, 1);
    assert.equal(store.getSocialMessage(sent.messageId).status, 'complete');
  } finally {
    await chat.shutdown();
    await work.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('stopping a conversation while choosing its workspace prevents a late file task from starting', async () => {
  const { db, store } = makeStore();
  const controller = new AbortController();
  let releasePicker;
  const launches = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter({ onStart: (input) => launches.push(input) }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: () =>
      new Promise((resolve) => {
        releasePicker = resolve;
      }),
  });
  try {
    const pending = service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '检查项目依赖。',
      signal: controller.signal,
    });
    controller.abort();
    releasePicker(tmpdir());
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(launches.length, 0);
    assert.equal(store.listRoomWorkTasks('room-engineering-partner').length, 0);
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('social work keeps the stable friend and only includes the issuing room context', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-social-work-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const seen = [];
  const events = [];
  const diagnosticEvents = [];
  addCompletedMessage(store, {
    roomId: 'room-engineering-partner',
    agentId: 'engineering-partner',
    text: '只在私聊里的背景：私有标记-松果',
  });
  addCompletedMessage(store, {
    roomId: 'room-engineering-collaboration',
    agentId: 'noema',
    text: '群聊任务背景：群标记-海盐',
  });
  const service = createWorkService({
    store,
    adapter: makeAdapter({
      onStart(input) {
        seen.push(input);
        writeFileSync(
          path.join(input.workspacePath, 'result.txt'),
          'handoff-proof',
        );
      },
    }),
    secretStore: { isConfigured: () => true },
    getSelectedModel: () => 'free-router',
    chooseWorkspace: async () => workspace,
    emit: (event) => events.push(event),
    recordDiagnosticEvent: (event) => {
      diagnosticEvents.push(event);
      throw new Error('diagnostic sink unavailable');
    },
  });

  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-collaboration',
      agentId: 'engineering-partner',
      prompt: '在项目里创建结果文件。',
      verificationChecks: [
        { kind: 'file_contains', path: 'result.txt', text: 'handoff-proof' },
      ],
    });
    assert.equal(accepted.accepted, true);
    await new Promise((resolve) => setImmediate(resolve));

    const task = store.getSocialWorkTask(accepted.taskId);
    assert.equal(task.status, 'completed');
    assert.deepEqual(
      diagnosticEvents.map(({ operation, status }) => ({ operation, status })),
      [
        { operation: 'workspace.identity.captured', status: 'complete' },
        { operation: 'task.created', status: 'starting' },
        { operation: 'task.phase', status: 'observed' },
        { operation: 'tool.call', status: 'started' },
        { operation: 'tool.result', status: 'completed' },
        { operation: 'task.finished', status: 'completed' },
      ],
    );
    assert.ok(
      diagnosticEvents.every(
        (event) =>
          event.executionId === accepted.taskId &&
          event.taskId === accepted.taskId,
      ),
    );
    assert.equal(diagnosticEvents[3].toolCallId, 'call-write');
    assert.equal(diagnosticEvents[4].toolCallId, 'call-write');
    assert.equal(task.agentId, 'engineering-partner');
    assert.equal(task.roomId, 'room-engineering-collaboration');
    assert.equal(task.executionEngine, 'noema');
    assert.equal(task.runtimeSessionId, 'session-room-task');
    assert.equal(task.verificationStatus, 'verified');
    assert.equal(task.resultText, '任务结果。');
    assert.deepEqual(task.toolActionCategories, ['write']);
    assert.deepEqual(
      task.executionSteps.map(({ category, status, effectStatus }) => ({
        category,
        status,
        effectStatus,
      })),
      [{ category: 'write', status: 'succeeded', effectStatus: 'applied' }],
    );
    assert.match(seen[0].task, /群标记-海盐/);
    assert.match(seen[0].task, /面向用户的最终说明使用简体中文/);
    assert.doesNotMatch(seen[0].task, /私有标记-松果/);
    assert.equal(seen[0].model, 'free-router');
    assert.equal(task.model, 'free-router');
    assert.equal(seen[0].sessionId, null);
    assert.equal(
      events.some((event) => event.type === 'project-work-updated'),
      true,
    );
    const continuingContext = store.getContext(
      'room-engineering-collaboration',
    );
    assert.equal(
      continuingContext.some((message) =>
        message.content.includes('任务结果。'),
      ),
      true,
    );
    assert.equal(
      continuingContext.some((message) =>
        message.content.includes('私有标记-松果'),
      ),
      false,
    );
    const room = store.getRoomSnapshot('room-engineering-collaboration');
    assert.equal(room.workTasks.length, 1);
    assert.equal(room.workTasks[0].runtimeSessionId, 'session-room-task');
    assert.equal(
      room.workTasks[0].workspacePath,
      realpathSync.native(workspace),
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('DSH project execution uses the currently selected provider model', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-dsh-route-contract-'),
  );
  const { db, store } = makeStore();
  const adapter = Object.assign(makeAdapter(), { executionEngine: 'host' });
  const service = createWorkService({
    store,
    adapter,
    secretStore: { isConfigured: () => true },
    getSelectedModel: () => 'free-router',
    chooseWorkspace: async () => directory,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '使用现有 DSH 兼容路由。',
    });
    const task = await service.waitForTask(accepted.taskId);
    assert.equal(task.status, 'completed');
    assert.equal(task.model, 'free-router');
    assert.equal(task.executionEngine, 'host');
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Noema internal dispatch stores project work in the source room with a capable executor', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-internal-work-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const authorizationPrompts = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter(),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async ({ prompt }) => {
      authorizationPrompts.push(prompt);
      return workspace;
    },
  });

  try {
    const source = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '请检查并修复项目配置。',
      model: 'test-model',
    });
    const accepted = await service.startTaskFromNoema({
      roomId: 'room-noema',
      agentId: 'engineering-partner',
      prompt: '检查并修复项目配置。',
      sourceMessageId: source.userMessageId,
    });
    assert.equal(accepted.accepted, true);
    await new Promise((resolve) => setImmediate(resolve));

    const task = store.getSocialWorkTask(accepted.taskId);
    assert.equal(task.roomId, 'room-noema');
    assert.equal(task.agentId, 'engineering-partner');
    assert.equal(task.sourceMessageId, source.userMessageId);
    assert.deepEqual(authorizationPrompts, ['检查并修复项目配置。']);
    const noemaRoom = store.getRoomSnapshot('room-noema');
    assert.equal(noemaRoom.workTasks.length, 1);
    assert.equal(noemaRoom.workTasks[0].sourceMessageId, source.userMessageId);
    await assert.rejects(
      service.startTask({
        roomId: 'room-noema',
        agentId: 'engineering-partner',
        prompt: '尝试绕过 Noema 内部路由。',
      }),
      /不在当前聊天空间/u,
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Noema dispatches approved work from main chat or the project group into the member project session', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-group-work-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const alternateWorkspace = path.join(directory, 'alternate-workspace');
  mkdirSync(alternateWorkspace);
  const { db, store } = makeStore();
  const projectStore = new SocialProjectStore({ db, socialChatStore: store });
  let launchCount = 0;
  let selectedWorkspace = workspace;
  let rebindDecision = 'cancel';
  let rebindCount = 0;
  const service = createWorkService({
    store,
    projectStore,
    adapter: makeAdapter({ onStart: () => launchCount++ }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => selectedWorkspace,
    confirmWorkspaceRebind: async () => {
      rebindCount++;
      return rebindDecision;
    },
  });

  try {
    const origin = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '建立一个需要实现的项目。',
      model: 'test-model',
    });
    const researcher = store.createAgent({
      name: '价格研究员',
      headline: '价格来源研究',
      description: '核对官方来源与计价口径。',
    }).members[0].id;
    const project = projectStore.formProjectTeam({
      title: '价格追踪应用',
      brief: '实现可核验的价格追踪能力。',
      originRoomId: 'room-noema',
      sourceMessageId: origin.userMessageId,
      members: [
        {
          agentId: 'engineering-partner',
          task: '实现价格数据存储与变更检测。',
        },
        { agentId: researcher, task: '核对价格来源与计价口径。' },
      ],
    }).project;
    store.appendAssistantDelta(origin.assistantMessageId, '项目已创建。');
    assert.equal(store.completeReply(origin.assistantMessageId), true);
    const mainRequest = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '请继续价格追踪项目，开始 w3 的实际实现。',
      model: 'test-model',
    });
    const accepted = await service.startTaskFromNoema({
      roomId: 'room-noema',
      projectId: project.id,
      agentId: 'engineering-partner',
      prompt: '实现价格快照与变化检测。',
      sourceMessageId: mainRequest.userMessageId,
    });
    assert.equal(accepted.accepted, true);
    const task = store.getSocialWorkTask(accepted.taskId);
    const session = projectStore.getProjectSession(
      project.id,
      'engineering-partner',
    );
    assert.equal(task.roomId, session.room.room.id);
    assert.equal(task.agentId, 'engineering-partner');
    assert.equal(task.sourceMessageId, mainRequest.userMessageId);
    assert.equal(task.status, 'running');
    assert.equal(
      task.workspaceIdentity.canonicalPath,
      realpathSync.native(workspace),
    );
    assert.equal(
      projectStore.getWorkspaceBinding(project.id).identity.fileIndex,
      task.workspaceIdentity.fileIndex,
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(launchCount, 1);
    await service.waitForTask(accepted.taskId);
    assert.equal(store.getSocialWorkTask(accepted.taskId).status, 'completed');
    store.appendAssistantDelta(mainRequest.assistantMessageId, '已接收。');
    store.completeReply(mainRequest.assistantMessageId);

    const groupRequest = store.beginTurn({
      roomId: project.groupRoomId,
      agentId: 'noema',
      text: '@Noema 请继续执行 w3。',
      model: 'test-model',
    });
    const groupAccepted = await service.startTaskFromNoema({
      roomId: project.groupRoomId,
      projectId: project.id,
      agentId: 'engineering-partner',
      prompt: '继续核验价格快照与变化检测。',
      sourceMessageId: groupRequest.userMessageId,
    });
    assert.equal(groupAccepted.accepted, true);
    assert.equal(
      store.getSocialWorkTask(groupAccepted.taskId).roomId,
      session.room.room.id,
    );
    await service.waitForTask(groupAccepted.taskId);
    store.appendAssistantDelta(groupRequest.assistantMessageId, '已接收。');
    store.completeReply(groupRequest.assistantMessageId);
    assert.equal(rebindCount, 0);

    selectedWorkspace = alternateWorkspace;
    const canceledRequest = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '我先取消更换项目目录。',
      model: 'test-model',
    });
    const canceled = await service.startTaskFromNoema({
      roomId: 'room-noema',
      projectId: project.id,
      agentId: 'engineering-partner',
      prompt: '检查新工作区。',
      sourceMessageId: canceledRequest.userMessageId,
    });
    assert.equal(canceled.accepted, false);
    assert.equal(store.listRoomWorkTasks(session.room.room.id).length, 2);
    assert.equal(
      projectStore.getWorkspaceBinding(project.id).workspacePath,
      realpathSync.native(workspace),
    );
    store.appendAssistantDelta(canceledRequest.assistantMessageId, '已取消。');
    store.completeReply(canceledRequest.assistantMessageId);

    rebindDecision = 'rebind';
    const acceptedRebindRequest = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '确认将项目更换到新目录。',
      model: 'test-model',
    });
    const rebound = await service.startTaskFromNoema({
      roomId: 'room-noema',
      projectId: project.id,
      agentId: 'engineering-partner',
      prompt: '检查新工作区。',
      sourceMessageId: acceptedRebindRequest.userMessageId,
    });
    assert.equal(rebound.accepted, true);
    assert.equal(rebindCount, 2);
    assert.equal(
      projectStore.getWorkspaceBinding(project.id).workspacePath,
      realpathSync.native(alternateWorkspace),
    );
    await service.waitForTask(rebound.taskId);

    const noProjectMember = store.createAgent({
      name: '非项目工程师',
      headline: '执行',
      description: '不属于当前项目。',
      projectWork: true,
    }).members[0].id;
    await assert.rejects(
      service.startTaskFromNoema({
        roomId: project.groupRoomId,
        projectId: project.id,
        agentId: noProjectMember,
        prompt: '越权加入任务。',
        sourceMessageId: groupRequest.userMessageId,
      }),
      /活跃成员/u,
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('Noema project dispatch requires an explicit active capable executor before asking for a workspace', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-internal-worker-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const authorizationPrompts = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter(),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => {
      authorizationPrompts.push('opened');
      return workspace;
    },
  });

  try {
    const source = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '请修改项目。',
      model: 'test-model',
    });
    await assert.rejects(
      service.startTaskFromNoema({
        roomId: 'room-noema',
        prompt: '修改项目。',
        sourceMessageId: source.userMessageId,
      }),
      /必须明确选择一位/u,
    );

    store.setAgentProjectWork('engineering-partner', false);
    await assert.rejects(
      service.startTaskFromNoema({
        roomId: 'room-noema',
        agentId: 'engineering-partner',
        prompt: '修改项目。',
        sourceMessageId: source.userMessageId,
      }),
      /没有项目工作能力/u,
    );

    store.setAgentProjectWork('engineering-partner', true);
    store.setAgentArchived('engineering-partner', true);
    await assert.rejects(
      service.startTaskFromNoema({
        roomId: 'room-noema',
        agentId: 'engineering-partner',
        prompt: '修改项目。',
        sourceMessageId: source.userMessageId,
      }),
      /已归档/u,
    );
    assert.deepEqual(authorizationPrompts, []);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a workspace admits only one active project execution across chats', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-workspace-lock-'));
  const { db, store } = makeStore();
  let finishExecution;
  const pendingExecution = new Promise((resolve) => {
    finishExecution = resolve;
  });
  const launches = [];
  const service = createWorkService({
    store,
    adapter: {
      async startTask(input) {
        launches.push(input);
        return {
          started: Promise.resolve({ sessionId: 'workspace-lock-session' }),
          done: pendingExecution,
          stop: () => true,
        };
      },
    },
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => directory,
  });

  try {
    const first = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '第一项工作。',
    });
    await new Promise((resolve) => setImmediate(resolve));
    await assert.rejects(
      service.startTask({
        roomId: 'room-engineering-collaboration',
        agentId: 'engineering-partner',
        prompt: '同时启动的第二项工作。',
      }),
      /项目已有一项工作在运行/u,
    );
    assert.equal(launches.length, 1);
    assert.equal(store.getSocialWorkTask(first.taskId).status, 'running');
  } finally {
    finishExecution({
      status: 'interrupted',
      errorCode: 'worker_interrupted',
      errorMessage: '测试结束。',
      sessionId: 'workspace-lock-session',
      result: '',
      toolCallCount: 0,
    });
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('project tasks include only active coding adjustments and persist the exact input snapshot', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-social-adjustments-'),
  );
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const seen = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter({ onStart: (input) => seen.push(input) }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });

  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '创建一个结果文件。',
      verificationChecks: [],
    });
    assert.equal(accepted.accepted, true);
    await service.runs.get(accepted.taskId)?.completion;

    const task = store.getSocialWorkTask(accepted.taskId);
    assert.deepEqual(task.interactionAdjustmentIds, []);
    assert.deepEqual(task.interactionAdjustmentSnapshots, []);
    assert.doesNotMatch(seen[0].task, /互动约定/);
    assert.doesNotMatch(seen[0].task, /先回应当下/);
    assert.doesNotMatch(seen[0].task, /不得发送/);
    assert.doesNotMatch(seen[0].task, /引用标记/);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a cross-room task receives only one bounded, redacted, verified case when explicitly enabled', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-social-case-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const seen = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter({
      result: '完成。历史输出里出现过 sk-abcdefghijklmnop123456。',
      onStart(input) {
        seen.push(input);
        const name = input.task.includes('room B') ? 'second.txt' : 'first.txt';
        writeFileSync(path.join(input.workspacePath, name), 'verified');
      },
    }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });

  try {
    const first = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: 'room A：生成可核验的项目结果。',
      verificationChecks: [{ kind: 'file_exists', path: 'first.txt' }],
    });
    await service.waitForTask(first.taskId);
    const source = store.getSocialWorkTask(first.taskId);
    assert.equal(source.status, 'completed');
    assert.equal(source.verificationStatus, 'verified');
    assert.equal(source.caseEligible, true);

    const second = await service.startTask({
      roomId: 'room-engineering-collaboration',
      agentId: 'engineering-partner',
      prompt: 'room B：延续同一个项目的相关工作。',
      verificationChecks: [{ kind: 'file_exists', path: 'second.txt' }],
      reuseCase: true,
    });
    assert.equal(second.accepted, true);
    const secondTask = store.getSocialWorkTask(second.taskId);
    assert.equal(secondTask.caseReuseRequested, true);
    assert.equal(secondTask.caseSnapshot?.taskId, first.taskId);
    assert.equal(secondTask.caseSnapshot?.roomId, 'room-engineering-partner');
    assert.match(seen[1].task, /room A：生成可核验的项目结果/u);
    assert.match(seen[1].task, /历史输出里出现过 \[已隐藏疑似凭据\]/u);
    assert.doesNotMatch(seen[1].task, /sk-abcdefghijklmnop123456/u);
    assert.doesNotMatch(seen[1].task, /只在私聊里的背景|原房间原文/u);

    await service.waitForTask(second.taskId);
    const room = store.getRoomSnapshot('room-engineering-collaboration');
    assert.equal(room.workTasks[0].caseSnapshot?.taskId, first.taskId);
    assert.equal(room.workTasks[0].caseReuseRequested, true);
    assert.equal(room.workTasks[0].runtimeSessionId, 'session-room-task');

    await service.setCaseEligible(first.taskId, false);
    assert.equal(store.getSocialWorkTask(first.taskId).caseEligible, false);
    assert.equal(
      store.getSocialWorkTask(second.taskId).caseSnapshot?.taskId,
      first.taskId,
    );
    const third = await service.startTask({
      roomId: 'room-engineering-collaboration',
      agentId: 'engineering-partner',
      prompt: 'room B：不应继续引用已撤回案例。',
      verificationChecks: [{ kind: 'file_exists', path: 'second.txt' }],
      reuseCase: true,
    });
    assert.equal(store.getSocialWorkTask(third.taskId).caseSnapshot, null);
    await service.waitForTask(third.taskId);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a verified case transfer can propose, trial, and revoke one bounded practice', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-social-practice-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const seen = [];
  const proposalRequests = [];
  const practiceConfirmations = [];
  let practiceDecision = 'trial';
  let launchCount = 0;
  const service = createWorkService({
    store,
    adapter: makeAdapter({
      onStart(input) {
        launchCount += 1;
        seen.push(input);
        const resultName = `result-${launchCount}.txt`;
        writeFileSync(
          path.join(input.workspacePath, resultName),
          'practice-proof',
        );
      },
    }),
    secretStore: { isConfigured: () => true },
    confirmPracticeCandidate: async (input) => {
      practiceConfirmations.push(input);
      return practiceDecision;
    },
    practiceProvider: {
      async *streamChat(input) {
        proposalRequests.push(input);
        input.onToolCalls([
          {
            id: 'practice-proposal-1',
            type: 'function',
            function: {
              name: 'propose_practice',
              arguments: JSON.stringify({
                trigger: '新增文件且用户给出精确内容验收条件。',
                action: '按相对路径写入后，再独立读取并核对指定标记。',
                limits: '仅适用于明确路径和文本条件的单文件任务。',
              }),
            },
          },
        ]);
        yield '';
      },
    },
    chooseWorkspace: async () => workspace,
  });
  const checksFor = (name) => [
    { kind: 'file_contains', path: name, text: 'practice-proof' },
  ];
  const waitForPracticeStatus = async (taskId, expected) => {
    for (let index = 0; index < 50; index += 1) {
      const task = store.getSocialWorkTask(taskId);
      if (task.practiceCandidateStatus === expected) return task;
      await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(`practice candidate did not reach ${expected}`);
  };

  try {
    const first = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: 'room A：新增第一份验收文件。',
      verificationChecks: checksFor('result-1.txt'),
    });
    await service.waitForTask(first.taskId);
    assert.equal(
      store.getSocialWorkTask(first.taskId).verificationStatus,
      'verified',
    );

    const second = await service.startTask({
      roomId: 'room-engineering-collaboration',
      agentId: 'engineering-partner',
      prompt: 'room B：参考同项目经验，新增第二份验收文件。',
      verificationChecks: checksFor('result-2.txt'),
      reuseCase: true,
    });
    await service.waitForTask(second.taskId);
    const candidateSource = await waitForPracticeStatus(
      second.taskId,
      'available',
    );
    assert.equal(candidateSource.caseSnapshot?.taskId, first.taskId);
    assert.equal(candidateSource.practiceCandidate?.basisTaskId, first.taskId);
    assert.equal(
      candidateSource.practiceCandidate?.trigger,
      '新增文件且用户给出精确内容验收条件。',
    );
    assert.equal(proposalRequests.length, 1);
    assert.equal(proposalRequests[0].model, 'test-model');
    assert.equal(proposalRequests[0].maxTokens, 512);
    const proposalInput = proposalRequests[0].messages
      .map((message) => message.content)
      .join('\n');
    assert.match(proposalInput, /room A：新增第一份验收文件/u);
    assert.match(proposalInput, /room B：参考同项目经验/u);

    const thirdRoom = store.createGroup({
      title: '实践试用群',
      agentIds: ['noema', 'engineering-partner'],
    });
    practiceDecision = 'case';
    const caseOnly = await service.startTask({
      roomId: thirdRoom.room.id,
      agentId: 'engineering-partner',
      prompt: 'room C：只参考原案例，不采用候选做法。',
      verificationChecks: checksFor('result-3.txt'),
      reuseCase: true,
    });
    const caseOnlyTask = store.getSocialWorkTask(caseOnly.taskId);
    assert.equal(caseOnlyTask.practiceSnapshot, null);
    assert.equal(caseOnlyTask.caseSnapshot?.taskId, second.taskId);
    assert.equal(
      store.getSocialWorkTask(second.taskId).practiceCandidateStatus,
      'available',
    );
    await service.waitForTask(caseOnly.taskId);

    practiceDecision = 'cancel';
    const taskCountBeforeCancel = store.listRoomWorkTasks(
      thirdRoom.room.id,
    ).length;
    const launchesBeforeCancel = launchCount;
    const canceled = await service.startTask({
      roomId: thirdRoom.room.id,
      agentId: 'engineering-partner',
      prompt: 'room C：取消候选审阅后不应启动任务。',
      verificationChecks: checksFor('result-canceled.txt'),
      reuseCase: true,
    });
    assert.equal(canceled.accepted, false);
    assert.equal(launchCount, launchesBeforeCancel);
    assert.equal(
      store.listRoomWorkTasks(thirdRoom.room.id).length,
      taskCountBeforeCancel,
    );

    practiceDecision = 'trial';
    const third = await service.startTask({
      roomId: thirdRoom.room.id,
      agentId: 'engineering-partner',
      prompt: 'room C：在同一项目中新增第四份验收文件。',
      verificationChecks: checksFor('result-4.txt'),
      reuseCase: true,
    });
    const trialStart = store.getSocialWorkTask(third.taskId);
    assert.equal(trialStart.practiceSnapshot?.sourceTaskId, second.taskId);
    assert.equal(trialStart.practiceSnapshot?.basisTaskId, first.taskId);
    assert.equal(trialStart.caseSnapshot, null);
    const projectedTrial = store
      .getRoomSnapshot(thirdRoom.room.id)
      .workTasks.find((task) => task.id === third.taskId);
    assert.equal(projectedTrial?.practiceSnapshot?.sourceTaskId, second.taskId);
    assert.equal(projectedTrial?.practiceSnapshot?.basisTaskId, first.taskId);
    assert.match(seen[3].task, /候选做法（一次试用）/u);
    assert.match(seen[3].task, /新增文件且用户给出精确内容验收条件/u);
    assert.equal(practiceConfirmations.length, 3);
    assert.equal(
      practiceConfirmations[0].candidate.action,
      '按相对路径写入后，再独立读取并核对指定标记。',
    );
    assert.equal(
      practiceConfirmations[1].taskPrompt,
      'room C：取消候选审阅后不应启动任务。',
    );
    await service.waitForTask(third.taskId);
    const trialed = store.getSocialWorkTask(second.taskId);
    assert.equal(trialed.practiceCandidateStatus, 'trialed');
    assert.equal(trialed.practiceTrialTaskId, third.taskId);
    assert.equal(trialed.practiceTrialVerificationStatus, 'verified');

    const revoked = service.revokePracticeCandidate(second.taskId);
    assert.equal(revoked.practiceCandidateStatus, 'revoked');
    const fourth = await service.startTask({
      roomId: 'room-engineering-collaboration',
      agentId: 'engineering-partner',
      prompt: 'room B：候选撤回后，再新增一份验收文件。',
      verificationChecks: checksFor('result-5.txt'),
      reuseCase: true,
    });
    assert.equal(store.getSocialWorkTask(fourth.taskId).practiceSnapshot, null);
    assert.doesNotMatch(seen[4].task, /候选做法（一次试用）/u);
    await service.waitForTask(fourth.taskId);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('canceling the workspace picker starts no DSH task and writes no task record', async () => {
  const { db, store } = makeStore();
  const eventStore = new DiagnosticsEventStore(db);
  let launches = 0;
  const applicationExecutionId = 'entry-cancel-test';
  const service = createWorkService({
    store,
    adapter: makeAdapter({ onStart: () => launches++ }),
    secretStore: { isConfigured: () => true },
    recordDiagnosticEvent: (event) =>
      eventStore.record({
        applicationExecutionId,
        parentExecutionId:
          event.operation === 'workspace.selection'
            ? applicationExecutionId
            : null,
        ...event,
      }),
    chooseWorkspace: async () => null,
  });
  try {
    const source = store.beginTurn({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '执行并随后取消目录选择的私密委托。',
      model: 'test-model',
    });
    const result = await service.startTaskFromNoema({
      roomId: 'room-noema',
      agentId: 'engineering-partner',
      prompt: '不要开始，因为用户取消了文件夹选择。',
      sourceMessageId: source.userMessageId,
    });
    assert.deepEqual(result, {
      accepted: false,
      reason: '已取消选择项目文件夹。',
    });
    assert.equal(launches, 0);
    assert.equal(store.listRoomWorkTasks('room-noema').length, 0);
    const trace = eventStore.query({ executionId: applicationExecutionId });
    assert.equal(trace.length, 1);
    assert.equal(trace[0].turnId, source.turnId);
    assert.equal(trace[0].module, 'social.work');
    assert.equal(trace[0].operation, 'workspace.selection');
    assert.equal(trace[0].status, 'canceled');
    assert.equal(trace[0].taskId, null);
    assert.deepEqual(trace[0].details, { reasonCode: 'user_cancelled' });
    assert.doesNotMatch(JSON.stringify(trace), /私密委托|不要开始/u);
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('a failed DSH run is never upgraded by a passing file check', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-social-work-failed-'),
  );
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const service = createWorkService({
    store,
    adapter: makeAdapter({
      status: 'failed',
      onStart(input) {
        writeFileSync(path.join(input.workspacePath, 'result.txt'), 'partial');
      },
    }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '做一个可能会部分完成的工作。',
      verificationChecks: [{ kind: 'file_exists', path: 'result.txt' }],
    });
    await new Promise((resolve) => setImmediate(resolve));
    const task = store.getSocialWorkTask(accepted.taskId);
    assert.equal(task.status, 'failed');
    assert.equal(task.errorCode, 'dsh_process_failed');
    assert.equal(task.verificationStatus, 'verified');
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a DSH final without Noema file checks is not labeled independently verified', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-social-work-unverified-'),
  );
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const service = createWorkService({
    store,
    adapter: makeAdapter({ result: '已完成，但没有机器核验条件。' }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '执行一个无法用文件条件自动核验的项目任务。',
    });
    await new Promise((resolve) => setImmediate(resolve));
    const task = store.getSocialWorkTask(accepted.taskId);
    assert.equal(task.status, 'completed');
    assert.equal(task.verificationStatus, 'not_planned');
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('stopping project work records interruption without claiming rollback', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-social-work-stop-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  let finishRun;
  const service = createWorkService({
    store,
    adapter: {
      async startTask() {
        return {
          started: Promise.resolve({ sessionId: 'session-stopped-work' }),
          done: new Promise((resolve) => {
            finishRun = resolve;
          }),
          stop() {
            finishRun({
              status: 'interrupted',
              sessionId: 'session-stopped-work',
              result: '尚未完成的部分结果。',
              toolCallCount: 1,
              errorCode: 'worker_interrupted',
              errorMessage: 'stopped',
            });
            return true;
          },
        };
      },
    },
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '启动后等待停止。',
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(service.stopTask(accepted.taskId), true);
    await new Promise((resolve) => setImmediate(resolve));
    const task = store.getSocialWorkTask(accepted.taskId);
    assert.equal(task.status, 'interrupted');
    assert.equal(task.runtimeSessionId, 'session-stopped-work');
    assert.equal(task.resultText, '尚未完成的部分结果。');
    assert.equal(
      task.errorMessage,
      '任务已停止；停止前已产生的项目文件修改不会自动回滚。',
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('host shutdown records its reason while manual stop stays distinct', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-social-work-exit-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  let finishRun;
  const service = createWorkService({
    store,
    adapter: {
      async startTask() {
        return {
          started: Promise.resolve({ sessionId: 'session-system-shutdown' }),
          done: new Promise((resolve) => {
            finishRun = resolve;
          }),
          stop() {
            finishRun({
              status: 'interrupted',
              sessionId: 'session-system-shutdown',
              result: '已保存的部分结果。',
              toolCallCount: 1,
              errorCode: 'worker_interrupted',
              errorMessage: 'stopped',
            });
            return true;
          },
        };
      },
    },
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '在系统关机时结束当前任务。',
    });
    await new Promise((resolve) => setImmediate(resolve));
    await service.shutdown('system_shutdown');
    const task = store.getSocialWorkTask(accepted.taskId);
    assert.equal(task.status, 'interrupted');
    assert.equal(task.errorCode, 'system_shutdown');
    assert.match(task.errorMessage, /系统正在关机/u);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a restarted Noema task resumes from durable model-boundary messages', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-explicit-resume-'));
  const workspace = captureWorkspaceIdentity(directory);
  const { db, store } = makeStore();
  const diagnostics = new DiagnosticsEventStore(db);
  try {
    store.createSocialWorkTask({
      id: 'resume-project-task',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: workspace.identity.canonicalPath,
      workspaceKey: workspace.workspaceKey,
      workspaceIdentity: workspace.identity,
      taskPrompt: '继续原有项目任务。',
      model: 'test-model',
      executionEngine: 'noema',
    });
    store.setSocialWorkTaskSession(
      'resume-project-task',
      'noema-resume-project-task',
    );
    store.startSocialWorkExecutionStep('resume-project-task', {
      id: 'completed-write',
      externalCallId: 'write-once',
      arguments: JSON.stringify({
        path: 'result.txt',
        content: 'written once',
      }),
      toolName: 'write_file',
      category: 'write',
      hasSideEffect: true,
    });
    store.finishSocialWorkExecutionStep(
      'resume-project-task',
      'completed-write',
      {
        status: 'succeeded',
        effectStatus: 'applied',
        resultContent: JSON.stringify({ result: '已写入 result.txt。' }),
      },
    );
    store.saveSocialWorkRuntimeCheckpoint('resume-project-task', {
      messages: [
        { role: 'system', content: 'system prompt' },
        { role: 'user', content: '完整执行请求和上下文' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'write-once',
              type: 'function',
              function: {
                name: 'write_file',
                arguments: JSON.stringify({
                  path: 'result.txt',
                  content: 'written once',
                }),
              },
            },
          ],
        },
        {
          role: 'tool',
          tool_call_id: 'write-once',
          content: JSON.stringify({ result: '已写入 result.txt。' }),
        },
      ],
      round: 1,
      toolCallCount: 1,
      phase: 'ready_for_model',
    });
    new store.constructor(db);

    let receivedMessages;
    const provider = {
      async *streamChat({ messages }) {
        receivedMessages = messages;
        yield '已检查已有结果，任务继续完成。';
      },
    };
    const service = createWorkService({
      store,
      adapter: new NoemaProjectExecutor({ provider }),
      secretStore: { isConfigured: () => true },
      chooseWorkspace: async () => directory,
      recordDiagnosticEvent: (event) =>
        diagnostics.record({ applicationExecutionId: 'test-app', ...event }),
    });
    try {
      const resumed = await service.resumeTask('resume-project-task');
      assert.equal(resumed.accepted, true);
      const task = await service.waitForTask('resume-project-task');
      assert.equal(task.status, 'completed');
      assert.equal(task.toolCallCount, 1);
      assert.equal(task.resultText, '已检查已有结果，任务继续完成。');
      assert.deepEqual(receivedMessages.at(-1), {
        role: 'tool',
        tool_call_id: 'write-once',
        content: JSON.stringify({ result: '已写入 result.txt。' }),
      });
      const events = diagnostics.query({ taskId: 'resume-project-task' });
      const resumedEvent = events.find(
        (event) => event.operation === 'task.resumed',
      );
      const finished = events.find(
        (event) => event.operation === 'task.finished',
      );
      assert.ok(resumedEvent);
      assert.notEqual(resumedEvent.executionId, 'resume-project-task');
      assert.equal(resumedEvent.taskId, 'resume-project-task');
      assert.equal(resumedEvent.parentExecutionId, 'resume-project-task');
      assert.equal(resumedEvent.details.phase, 'ready_for_model');
      assert.equal(resumedEvent.details.recoveryReason, 'process_crash');
      assert.equal(finished.executionId, resumedEvent.executionId);
      assert.equal(finished.taskId, 'resume-project-task');
      assert.doesNotMatch(
        JSON.stringify(events),
        /完整执行请求和上下文|system prompt|written once/u,
      );
    } finally {
      await service.shutdown();
    }
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('separate process restarts preserve one task across distinct resume segments', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-multi-process-resume-'),
  );
  const workspacePath = path.join(directory, 'workspace');
  const databasePath = path.join(directory, 'noema.sqlite3');
  mkdirSync(workspacePath);
  const workspace = captureWorkspaceIdentity(workspacePath);
  const taskId = 'multi-reopen-resume-task';
  let db = new Database(databasePath);
  new RootStore(db);
  let store = createSocialTestStore(db);
  const source = store.beginTurn({
    roomId: 'room-engineering-partner',
    agentId: 'engineering-partner',
    text: '用于关联恢复请求身份的源消息。',
    model: 'test-model',
  });
  store.createSocialWorkTask({
    id: taskId,
    roomId: 'room-engineering-partner',
    agentId: 'engineering-partner',
    workspacePath: workspace.identity.canonicalPath,
    workspaceKey: workspace.workspaceKey,
    workspaceIdentity: workspace.identity,
    taskPrompt: '继续同一条长期任务，不重放已完成工具。',
    sourceMessageId: source.userMessageId,
    model: 'test-model',
    executionEngine: 'noema',
  });
  store.setSocialWorkTaskSession(taskId, 'multi-reopen-session');
  store.startSocialWorkExecutionStep(taskId, {
    id: 'multi-reopen-read-step',
    externalCallId: 'multi-reopen-read',
    toolName: 'list_files',
    category: 'read',
    hasSideEffect: false,
  });
  store.finishSocialWorkExecutionStep(taskId, 'multi-reopen-read-step', {
    status: 'succeeded',
    effectStatus: 'none',
    resultContent: JSON.stringify({ files: ['existing.txt'] }),
  });
  store.saveSocialWorkRuntimeCheckpoint(taskId, {
    messages: [
      { role: 'system', content: 'internal-system-marker' },
      { role: 'user', content: 'private-task-instruction-marker' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'multi-reopen-read',
            type: 'function',
            function: {
              name: 'list_files',
              arguments: JSON.stringify({ path: '.' }),
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'multi-reopen-read',
        content: JSON.stringify({ files: ['existing.txt'] }),
      },
    ],
    round: 1,
    toolCallCount: 1,
    phase: 'failed',
    resumePhase: 'ready_for_model',
  });
  store.finishSocialWorkTask(taskId, {
    status: 'failed',
    errorCode: 'provider_unavailable',
    errorMessage: '模型服务暂不可用。',
    toolCallCount: 1,
  });
  db.close();

  try {
    const childScript = fileURLToPath(
      new URL(
        '../../../test-support/social-work-resume-child.mjs',
        import.meta.url,
      ),
    );
    const childResults = [];
    for (const mode of ['fail', 'complete']) {
      const childResultPath = path.join(directory, `${mode}-resume.json`);
      const child = spawnSync(
        process.execPath,
        [
          childScript,
          mode,
          databasePath,
          workspacePath,
          taskId,
          childResultPath,
        ],
        { encoding: 'utf8', timeout: 45_000, windowsHide: true },
      );
      assert.equal(child.error, undefined, child.stderr || String(child.error));
      assert.equal(child.status, 0, child.stderr || child.stdout);
      childResults.push(JSON.parse(readFileSync(childResultPath, 'utf8')));
    }
    const [failedResume, completedResume] = childResults;
    assert.equal(failedResume.status, 'failed');
    assert.equal(failedResume.canResume, true);
    assert.equal(failedResume.toolCallCount, 1);
    assert.equal(failedResume.lastMessageRole, 'tool');
    assert.equal(failedResume.lastToolCallId, 'multi-reopen-read');
    assert.equal(completedResume.taskId, taskId);
    assert.equal(completedResume.status, 'completed');
    assert.equal(completedResume.toolCallCount, 1);
    assert.equal(completedResume.lastMessageRole, 'tool');
    assert.equal(completedResume.lastToolCallId, 'multi-reopen-read');

    db = new Database(databasePath);
    new RootStore(db);
    store = createSocialTestStore(db);
    const reopenedDiagnostics = new DiagnosticsEventStore(db);
    const trace = reopenedDiagnostics.query({ taskId });
    const resumed = trace.filter((event) => event.operation === 'task.resumed');
    assert.equal(resumed.length, 2);
    assert.deepEqual(
      resumed.map((event) => event.taskId),
      [taskId, taskId],
    );
    assert.deepEqual(
      resumed.map((event) => event.parentExecutionId),
      [taskId, taskId],
    );
    const resumedExecutionIds = resumed.map((event) => event.executionId);
    assert.ok(resumedExecutionIds.every(Boolean));
    assert.notEqual(resumedExecutionIds[0], resumedExecutionIds[1]);
    assert.deepEqual(failedResume.requestIdentity, {
      usageExecutionId: resumedExecutionIds[0],
      usageInteractionId: taskId,
      usageTurnId: source.turnId,
    });
    assert.deepEqual(completedResume.requestIdentity, {
      usageExecutionId: resumedExecutionIds[1],
      usageInteractionId: taskId,
      usageTurnId: source.turnId,
    });
    for (const executionId of resumedExecutionIds) {
      assert.ok(
        trace.some(
          (event) =>
            event.executionId === executionId &&
            event.taskId === taskId &&
            event.operation === 'task.finished',
        ),
      );
    }
    assert.doesNotMatch(
      JSON.stringify(trace),
      /internal-system-marker|private-task-instruction-marker|private transient provider detail/u,
    );
  } finally {
    if (db.open) db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('malformed checkpoint data fails closed before a resumed executor starts', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-corrupt-resume-checkpoint-'),
  );
  const workspace = captureWorkspaceIdentity(directory);
  const { db, store } = makeStore();
  let executorStarts = 0;
  try {
    store.createSocialWorkTask({
      id: 'task-corrupt-checkpoint',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: workspace.identity.canonicalPath,
      workspaceKey: workspace.workspaceKey,
      workspaceIdentity: workspace.identity,
      taskPrompt: '检查损坏的续接状态。',
      model: 'test-model',
      executionEngine: 'noema',
    });
    store.setSocialWorkTaskSession(
      'task-corrupt-checkpoint',
      'session-corrupt-checkpoint',
    );
    store.saveSocialWorkRuntimeCheckpoint('task-corrupt-checkpoint', {
      messages: [
        { role: 'system', content: 'system' },
        { role: 'user', content: 'task' },
      ],
      round: 0,
      toolCallCount: 0,
      phase: 'failed',
      resumePhase: 'ready_for_model',
    });
    store.finishSocialWorkTask('task-corrupt-checkpoint', {
      status: 'failed',
      errorCode: 'provider_unavailable',
      errorMessage: 'provider unavailable',
      toolCallCount: 0,
    });
    db.prepare(`
      UPDATE social_work_runtime_checkpoints
      SET messages_json = '{malformed-json'
      WHERE task_id = ?
    `).run('task-corrupt-checkpoint');

    const service = createWorkService({
      store,
      adapter: {
        async startTask() {
          executorStarts += 1;
          throw new Error('executor must not start');
        },
      },
      secretStore: { isConfigured: () => true },
      chooseWorkspace: async () => directory,
    });
    await assert.rejects(
      service.resumeTask('task-corrupt-checkpoint'),
      SyntaxError,
    );
    assert.equal(executorStarts, 0);
    assert.equal(
      db
        .prepare('SELECT status FROM social_work_tasks WHERE id = ?')
        .get('task-corrupt-checkpoint').status,
      'failed',
    );
    await service.shutdown();
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('resume rejects a replaced workspace before changing task or checkpoint state', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-workspace-replaced-'),
  );
  const workspacePath = path.join(directory, 'workspace');
  const movedPath = path.join(directory, 'workspace-moved');
  const missingWorkspacePath = path.join(directory, 'workspace-to-remove');
  mkdirSync(workspacePath);
  mkdirSync(missingWorkspacePath);
  const workspace = captureWorkspaceIdentity(workspacePath);
  const missingWorkspace = captureWorkspaceIdentity(missingWorkspacePath);
  const { db, store } = makeStore();
  const events = [];
  const service = createWorkService({
    store,
    adapter: makeAdapter(),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspacePath,
    recordDiagnosticEvent: (event) => events.push(event),
  });
  try {
    store.createSocialWorkTask({
      id: 'task-workspace-replaced',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: workspace.identity.canonicalPath,
      workspaceKey: workspace.workspaceKey,
      workspaceIdentity: workspace.identity,
      taskPrompt: '续接前检查工作区。',
      model: 'test-model',
      executionEngine: 'noema',
    });
    store.setSocialWorkTaskSession('task-workspace-replaced', 'session-safe');
    store.saveSocialWorkRuntimeCheckpoint('task-workspace-replaced', {
      messages: [
        { role: 'system', content: 'system' },
        { role: 'user', content: 'task' },
      ],
      round: 0,
      toolCallCount: 0,
      phase: 'failed',
      resumePhase: 'ready_for_model',
    });
    store.finishSocialWorkTask('task-workspace-replaced', {
      status: 'failed',
      errorCode: 'provider_unavailable',
      errorMessage: '暂时无法连接。',
      toolCallCount: 0,
    });
    const before = store.getSocialWorkRuntimeCheckpoint(
      'task-workspace-replaced',
    );
    renameSync(workspacePath, movedPath);
    mkdirSync(workspacePath);

    await assert.rejects(
      service.resumeTask('task-workspace-replaced'),
      /工作区身份已变化/u,
    );
    assert.equal(
      store.getSocialWorkTask('task-workspace-replaced').status,
      'failed',
    );
    assert.deepEqual(
      store.getSocialWorkRuntimeCheckpoint('task-workspace-replaced'),
      before,
    );
    assert.equal(
      events.at(-1).details.reasonCode,
      'workspace_identity_changed',
    );
    assert.equal(JSON.stringify(events).includes(directory), false);

    store.createSocialWorkTask({
      id: 'task-workspace-missing',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: missingWorkspace.identity.canonicalPath,
      workspaceKey: missingWorkspace.workspaceKey,
      workspaceIdentity: missingWorkspace.identity,
      taskPrompt: '检查丢失的工作区。',
      model: 'test-model',
      executionEngine: 'noema',
    });
    store.setSocialWorkTaskSession('task-workspace-missing', 'session-missing');
    store.saveSocialWorkRuntimeCheckpoint('task-workspace-missing', {
      messages: [
        { role: 'system', content: 'system' },
        { role: 'user', content: 'task' },
      ],
      round: 0,
      toolCallCount: 0,
      phase: 'failed',
      resumePhase: 'ready_for_model',
    });
    store.finishSocialWorkTask('task-workspace-missing', {
      status: 'failed',
      errorCode: 'provider_unavailable',
      errorMessage: '暂时无法连接。',
      toolCallCount: 0,
    });
    const missingCheckpoint = store.getSocialWorkRuntimeCheckpoint(
      'task-workspace-missing',
    );
    rmSync(missingWorkspacePath, { recursive: true, force: true });
    await assert.rejects(
      service.resumeTask('task-workspace-missing'),
      /原工作区已不存在/u,
    );
    assert.equal(
      store.getSocialWorkTask('task-workspace-missing').status,
      'failed',
    );
    assert.deepEqual(
      store.getSocialWorkRuntimeCheckpoint('task-workspace-missing'),
      missingCheckpoint,
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an unavailable provider can be resumed explicitly without replaying tools', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-provider-resume-'));
  const { db, store } = makeStore();
  let providerCalls = 0;
  let resumedMessages;
  const provider = {
    async *streamChat({ messages, onToolCalls }) {
      providerCalls += 1;
      if (providerCalls === 1) {
        onToolCalls([
          {
            id: 'read-before-provider-failure',
            type: 'function',
            function: {
              name: 'list_files',
              arguments: JSON.stringify({ path: '.' }),
            },
          },
        ]);
        return;
      }
      if (providerCalls === 2) {
        const error = new Error('route temporarily unavailable');
        error.code = 'provider_unavailable';
        throw error;
      }
      resumedMessages = messages;
      yield '已沿用已完成的读取继续任务。';
    },
  };
  const service = createWorkService({
    store,
    adapter: new NoemaProjectExecutor({ provider }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => directory,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '先检查项目目录，再继续处理。',
    });
    const failed = await service.waitForTask(accepted.taskId);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.errorCode, 'provider_unavailable');
    assert.equal(failed.canResume, true);
    assert.equal(failed.executionSteps.length, 1);
    assert.equal(failed.executionSteps[0].status, 'succeeded');
    assert.equal(failed.executionSteps[0].effectStatus, 'none');

    const checkpoint = store.getSocialWorkRuntimeCheckpoint(accepted.taskId);
    assert.equal(checkpoint.phase, 'failed');
    assert.equal(checkpoint.resumePhase, 'ready_for_model');

    assert.equal((await service.resumeTask(accepted.taskId)).accepted, true);
    const completed = await service.waitForTask(accepted.taskId);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.canResume, false);
    assert.equal(completed.toolCallCount, 1);
    assert.equal(completed.executionSteps.length, 1);
    assert.equal(providerCalls, 3);
    assert.equal(resumedMessages.at(-1).role, 'tool');
    assert.equal(
      resumedMessages.at(-1).tool_call_id,
      'read-before-provider-failure',
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a long task hands off at the tool budget and resumes in a new segment without replaying writes', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-round-cap-resume-'));
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  let providerCalls = 0;
  let writeCalls = 0;
  const requestToolCounts = [];
  const provider = {
    async *streamChat({ onToolCalls, tools, messages }) {
      providerCalls += 1;
      requestToolCounts.push({
        toolCount: tools.length,
        budgetInstruction: messages[0].content.includes('本段工具预算已经用完'),
      });
      if (providerCalls <= 24) {
        writeCalls += 1;
        onToolCalls([
          {
            id: `write-${writeCalls}`,
            type: 'function',
            function: {
              name: 'write_file',
              arguments: JSON.stringify({
                path: `result-${writeCalls}.txt`,
                content: `saved ${writeCalls}`,
              }),
            },
          },
        ]);
        return;
      }
      if (providerCalls === 25) {
        yield '已写入 24 个结果，剩余工作尚未完成。';
        return;
      }
      if (providerCalls === 26) {
        writeCalls += 1;
        onToolCalls([
          {
            id: `write-${writeCalls}`,
            type: 'function',
            function: {
              name: 'write_file',
              arguments: JSON.stringify({
                path: `result-${writeCalls}.txt`,
                content: `saved ${writeCalls}`,
              }),
            },
          },
        ]);
        return;
      }
      yield '25 个结果文件已经写入，当前任务已收尾。';
    },
  };
  const executor = new NoemaProjectExecutor({ provider });
  const service = createWorkService({
    store,
    adapter: executor,
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '依次写入 25 个结果文件，最后核对并汇报。',
    });
    const failed = await service.waitForTask(accepted.taskId);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.errorCode, 'tool_round_limit');
    assert.equal(failed.canResume, true);
    assert.equal(failed.executionSteps.length, 24);
    assert.equal(failed.toolCallCount, 24);
    assert.equal(writeCalls, 24);
    assert.match(failed.resultText, /部分进度交接/u);

    const checkpoint = store.getSocialWorkRuntimeCheckpoint(accepted.taskId);
    assert.equal(checkpoint.phase, 'failed');
    assert.equal(checkpoint.resumePhase, 'ready_for_model');
    assert.equal(checkpoint.round, 0);
    assert.equal(checkpoint.toolCallCount, 24);
    assert.deepEqual(requestToolCounts[24], {
      toolCount: 0,
      budgetInstruction: true,
    });

    assert.equal((await service.resumeTask(accepted.taskId)).accepted, true);
    const completed = await service.waitForTask(accepted.taskId);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.toolCallCount, 25);
    assert.equal(completed.executionSteps.length, 25);
    assert.equal(providerCalls, 27);
    assert.equal(writeCalls, 25);
    assert.equal(
      completed.resultText,
      '25 个结果文件已经写入，当前任务已收尾。',
    );
    assert.equal(
      readFileSync(path.join(workspace, 'result-25.txt'), 'utf8'),
      'saved 25',
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a rate-limited provider can be resumed without replaying tools', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-rate-limit-resume-'),
  );
  const { db, store } = makeStore();
  let providerCalls = 0;
  let resumedMessages;
  const provider = {
    async *streamChat({ messages, onToolCalls }) {
      providerCalls += 1;
      if (providerCalls === 1) {
        onToolCalls([
          {
            id: 'read-before-rate-limit',
            type: 'function',
            function: {
              name: 'list_files',
              arguments: JSON.stringify({ path: '.' }),
            },
          },
        ]);
        return;
      }
      if (providerCalls === 2) {
        const error = new Error('provider is rate limited');
        error.code = 'rate_limited';
        throw error;
      }
      resumedMessages = messages;
      yield '已沿用已完成的读取继续任务。';
    },
  };
  const service = createWorkService({
    store,
    adapter: new NoemaProjectExecutor({ provider }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => directory,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '先检查项目目录，再继续处理。',
    });
    const failed = await service.waitForTask(accepted.taskId);
    assert.equal(failed.errorCode, 'rate_limited');
    assert.equal(failed.canResume, true);
    assert.equal(
      store.getSocialWorkRuntimeCheckpoint(accepted.taskId).resumePhase,
      'ready_for_model',
    );

    await service.resumeTask(accepted.taskId);
    const completed = await service.waitForTask(accepted.taskId);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.toolCallCount, 1);
    assert.equal(completed.executionSteps.length, 1);
    assert.equal(providerCalls, 3);
    assert.equal(resumedMessages.at(-1).role, 'tool');
    assert.equal(resumedMessages.at(-1).tool_call_id, 'read-before-rate-limit');
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('an oversized model response can resume from the last safe checkpoint', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-response-too-large-resume-'),
  );
  const { db, store } = makeStore();
  let providerCalls = 0;
  let resumedMessages;
  const provider = {
    async *streamChat({ messages, onToolCalls }) {
      providerCalls += 1;
      if (providerCalls === 1) {
        onToolCalls([
          {
            id: 'read-before-oversized-response',
            type: 'function',
            function: {
              name: 'list_files',
              arguments: JSON.stringify({ path: '.' }),
            },
          },
        ]);
        return;
      }
      if (providerCalls === 2) {
        const error = new Error('response exceeded maximum size');
        error.code = 'response_too_large';
        throw error;
      }
      resumedMessages = messages;
      yield '已沿用安全检查点完成任务。';
    },
  };
  const service = createWorkService({
    store,
    adapter: new NoemaProjectExecutor({ provider }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => directory,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '先查看项目目录，再继续处理。',
    });
    const failed = await service.waitForTask(accepted.taskId);
    assert.equal(failed.errorCode, 'response_too_large');
    assert.equal(failed.canResume, true);
    assert.equal(
      store.getSocialWorkRuntimeCheckpoint(accepted.taskId).resumePhase,
      'ready_for_model',
    );

    await service.resumeTask(accepted.taskId);
    const completed = await service.waitForTask(accepted.taskId);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.toolCallCount, 1);
    assert.equal(completed.executionSteps.length, 1);
    assert.equal(providerCalls, 3);
    assert.equal(
      resumedMessages.filter((message) =>
        String(message.content).includes(
          'noema-response-too-large-recovery-v1',
        ),
      ).length,
      1,
    );
    assert.equal(
      resumedMessages.at(-2).tool_call_id,
      'read-before-oversized-response',
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a provider Retry-After resumes once from its saved checkpoint', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-rate-limit-auto-'));
  const { db, store } = makeStore();
  const waits = [];
  let providerCalls = 0;
  let resumedMessages;
  const provider = {
    async *streamChat({ messages, onToolCalls }) {
      providerCalls += 1;
      if (providerCalls === 1) {
        onToolCalls([
          {
            id: 'write-before-rate-limit',
            type: 'function',
            function: {
              name: 'write_file',
              arguments: JSON.stringify({
                path: 'RESULT.md',
                content: 'verified-result',
              }),
            },
          },
        ]);
        return;
      }
      if (providerCalls === 2) {
        const error = new Error('provider cooldown');
        error.code = 'rate_limited';
        error.retryAfterSeconds = 1;
        throw error;
      }
      resumedMessages = messages;
      yield '结果已写入并通过核验。';
    },
  };
  const service = createWorkService({
    store,
    adapter: new NoemaProjectExecutor({
      provider,
      commandSupport: { supported: false },
    }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => directory,
    delayImpl: async (milliseconds) => {
      waits.push(milliseconds);
      return true;
    },
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '写入 RESULT.md 并完成核验。',
      verificationChecks: [
        { kind: 'file_contains', path: 'RESULT.md', text: 'verified-result' },
      ],
    });
    const completed = await service.waitForTask(accepted.taskId);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.verificationStatus, 'verified');
    assert.equal(completed.verificationAttempts, 1);
    assert.equal(completed.toolCallCount, 1);
    assert.equal(completed.executionSteps.length, 1);
    assert.equal(completed.executionSteps[0].status, 'succeeded');
    assert.equal(completed.executionSteps[0].effectStatus, 'applied');
    assert.equal(providerCalls, 3);
    assert.deepEqual(waits, [1_000]);
    assert.equal(resumedMessages.at(-1).role, 'tool');
    assert.equal(
      resumedMessages.at(-1).tool_call_id,
      'write-before-rate-limit',
    );
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('output budget failure is persisted as non-resumable with no attempted write', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-output-budget-task-'),
  );
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  writeFileSync(path.join(workspace, 'first.txt'), 'x'.repeat(24_000));
  writeFileSync(path.join(workspace, 'second.txt'), 'y'.repeat(24_000));
  const targetPath = path.join(workspace, 'must-not-write.txt');
  const { db, store } = makeStore();
  const provider = {
    async *streamChat({ onToolCalls }) {
      onToolCalls([
        {
          id: 'service-budget-read-1',
          type: 'function',
          function: {
            name: 'read_file',
            arguments: JSON.stringify({ path: 'first.txt' }),
          },
        },
        {
          id: 'service-budget-read-2',
          type: 'function',
          function: {
            name: 'read_file',
            arguments: JSON.stringify({ path: 'second.txt' }),
          },
        },
        {
          id: 'service-budget-write',
          type: 'function',
          function: {
            name: 'write_file',
            arguments: JSON.stringify({
              path: 'must-not-write.txt',
              content: 'not executed',
            }),
          },
        },
      ]);
      yield* [];
    },
  };
  const service = createWorkService({
    store,
    adapter: new NoemaProjectExecutor({ provider }),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const accepted = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '读取资料并安全处理结果。',
    });
    const task = await service.waitForTask(accepted.taskId);
    assert.equal(task.status, 'failed');
    assert.equal(task.errorCode, 'tool_output_budget');
    assert.equal(task.canResume, false);
    assert.equal(existsSync(targetPath), false);
    assert.deepEqual(
      task.executionSteps.map((step) => [step.status, step.effectStatus]),
      [
        ['succeeded', 'none'],
        ['succeeded', 'none'],
        ['failed', 'not_applied'],
      ],
    );
    const checkpoint = store.getSocialWorkRuntimeCheckpoint(accepted.taskId);
    assert.equal(checkpoint.phase, 'failed');
    assert.equal(checkpoint.resumePhase, null);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a rate-limited task resumes once in the same DSH session only after its file check passes', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-social-work-resume-'),
  );
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const launches = [];
  const waits = [];
  const service = createWorkService({
    store,
    adapter: {
      async startTask(input) {
        launches.push(input);
        if (launches.length === 1) {
          writeFileSync(path.join(workspace, 'result.txt'), 'resume-marker');
          return {
            started: Promise.resolve({ sessionId: 'session-rate-limited' }),
            done: Promise.resolve({
              status: 'failed',
              sessionId: 'session-rate-limited',
              result: '',
              toolCallCount: 2,
              errorCode: 'dsh_rate_limited',
              errorMessage: 'rate limited',
              retryAfterSeconds: 12,
            }),
            stop: () => true,
          };
        }
        return {
          started: Promise.resolve({ sessionId: 'session-rate-limited' }),
          done: Promise.resolve({
            status: 'completed',
            sessionId: 'session-rate-limited',
            result: 'Noema 已确认项目文件，任务完成。',
            toolCallCount: 1,
          }),
          stop: () => true,
        };
      },
    },
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
    delayImpl: async (milliseconds) => {
      waits.push(milliseconds);
      return true;
    },
  });
  try {
    const started = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '完成 result.txt 中指定的标记任务。',
      verificationChecks: [
        { kind: 'file_contains', path: 'result.txt', text: 'resume-marker' },
      ],
    });
    await new Promise((resolve) => setImmediate(resolve));
    const task = store.getSocialWorkTask(started.taskId);
    assert.equal(task.status, 'completed');
    assert.equal(task.verificationStatus, 'verified');
    assert.equal(task.verificationAttempts, 1);
    assert.equal(task.toolCallCount, 3);
    assert.equal(launches.length, 2);
    assert.equal(launches[0].sessionId, null);
    assert.equal(launches[1].sessionId, 'session-rate-limited');
    assert.match(launches[1].task, /不要重复已成功的文件改动/);
    assert.deepEqual(waits, [13_000]);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('project work is unavailable without an executor or configured model and does not open a folder picker', async () => {
  const { db, store } = makeStore();
  let picked = false;
  const service = createWorkService({
    store,
    adapter: null,
    secretStore: { isConfigured: () => false },
    chooseWorkspace: async () => {
      picked = true;
      return null;
    },
  });
  try {
    assert.equal(service.getReadiness().available, false);
    await assert.rejects(
      service.startTask({
        roomId: 'room-engineering-partner',
        agentId: 'engineering-partner',
        prompt: '不能绕过运行环境预检。',
      }),
      /Noema 项目执行器/,
    );
    assert.equal(picked, false);
    assert.equal(store.listRoomWorkTasks('room-engineering-partner').length, 0);
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('archived specialists cannot start project work or open the workspace picker', async () => {
  const { db, store } = makeStore();
  store.setAgentArchived('engineering-partner', true);
  let pickedWorkspace = false;
  const service = createWorkService({
    store,
    adapter: makeAdapter(),
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => {
      pickedWorkspace = true;
      return null;
    },
  });
  try {
    await assert.rejects(
      service.startTask({
        roomId: 'room-engineering-partner',
        agentId: 'engineering-partner',
        prompt: '归档联系人不应收到新工作。',
      }),
      /已归档/u,
    );
    assert.equal(pickedWorkspace, false);
    assert.equal(store.listRoomWorkTasks('room-engineering-partner').length, 0);
  } finally {
    await service.shutdown();
    db.close();
  }
});

test('a user-created specialist with explicit project-work capability uses the existing room-scoped verifier path', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-social-custom-work-'),
  );
  const workspace = path.join(directory, 'workspace');
  mkdirSync(workspace);
  const { db, store } = makeStore();
  const created = store.createAgent({
    name: '游戏工程观察员',
    headline: '长期研究游戏项目结构与迭代验证',
    description: '先厘清目标，再用小步验证。',
    projectWork: true,
  });
  const starts = [];
  const service = createWorkService({
    store,
    adapter: {
      async startTask(input) {
        starts.push(input);
        writeFileSync(
          path.join(input.workspacePath, 'custom-proof.txt'),
          'passed',
        );
        return {
          started: Promise.resolve({
            sessionId: 'custom-agent-project-session',
          }),
          done: Promise.resolve({
            status: 'completed',
            sessionId: 'custom-agent-project-session',
            result: '按用户指定的文件条件完成。',
            toolCallCount: 1,
          }),
          stop: () => true,
        };
      },
    },
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const started = await service.startTask({
      roomId: created.room.id,
      agentId: created.members[0].id,
      prompt: '在项目里创建验收文件。',
      verificationChecks: [
        { kind: 'file_contains', path: 'custom-proof.txt', text: 'passed' },
      ],
    });
    const task = await service.waitForTask(started.taskId);
    assert.equal(task.status, 'completed');
    assert.equal(task.verificationStatus, 'verified');
    assert.equal(task.agentId, created.members[0].id);
    assert.equal(starts.length, 1);
    assert.match(starts[0].task, /长期研究游戏项目结构与迭代验证/u);
    assert.match(starts[0].task, /你具备项目文件任务能力/u);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a command change is reverted through the existing review owner', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'noema-command-review-'));
  const target = path.join(workspace, 'result.txt');
  writeFileSync(target, 'before');
  const identity = captureWorkspaceIdentity(workspace);
  assert.equal(identity.ok, true);
  const { db, store } = makeStore({
    workspaceChangeBlobDirectory: path.join(workspace, '.blobs'),
  });
  try {
    store.createSocialWorkTask({
      id: 'task-command-review',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: workspace,
      workspaceKey: 'workspace-command-review',
      workspaceIdentity: identity.identity,
      taskPrompt: '在隔离副本里修改文件。',
      model: 'test-model',
    });
    store.setSocialWorkTaskSession(
      'task-command-review',
      'session-command-review',
    );
    store.startSocialWorkExecutionStep('task-command-review', {
      id: 'step-command-review',
      category: 'command',
      toolName: 'run_command',
      hasSideEffect: true,
    });
    const batch = store.beginSocialWorkCommandBatch({
      taskId: 'task-command-review',
      stepId: 'step-command-review',
    });
    store.transitionSocialWorkCommandBatch({
      taskId: 'task-command-review',
      batchId: batch.id,
      status: 'running',
    });
    store.transitionSocialWorkCommandBatch({
      taskId: 'task-command-review',
      batchId: batch.id,
      status: 'collecting',
    });
    const [change] = store.prepareSocialWorkCommandChanges({
      taskId: 'task-command-review',
      batchId: batch.id,
      stepId: 'step-command-review',
      changes: [
        {
          relativePath: 'result.txt',
          beforeBytes: Buffer.from('before'),
          afterBytes: Buffer.from('after'),
          diffText: '-before\n+after',
          diffTruncated: false,
        },
      ],
    });
    writeFileSync(target, 'after');
    store.completeSocialWorkFileChange({
      taskId: 'task-command-review',
      stepId: 'step-command-review',
      changeId: change.changeId,
      operationId: change.operationId,
      actualHash: change.afterHash,
    });
    store.transitionSocialWorkCommandBatch({
      taskId: 'task-command-review',
      batchId: batch.id,
      status: 'syncing',
    });
    store.transitionSocialWorkCommandBatch({
      taskId: 'task-command-review',
      batchId: batch.id,
      status: 'completed',
    });
    store.finishSocialWorkTask('task-command-review', {
      status: 'completed',
      resultText: '完成。',
    });

    const service = createWorkService({
      store,
      secretStore: { isConfigured: () => true },
      chooseWorkspace: async () => workspace,
    });
    const task = await service.reviewFileChange({
      taskId: 'task-command-review',
      changeId: change.changeId,
      action: 'revert',
    });
    assert.equal(readFileSync(target, 'utf8'), 'before');
    assert.equal(task.fileChanges[0].state, 'reverted');
    assert.equal(task.fileChanges[0].origin, 'command');
  } finally {
    db.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('continuing an interrupted DSH ticket reuses its session and workspace', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'noema-continue-ticket-'));
  const workspace = captureWorkspaceIdentity(directory);
  const { db, store } = makeStore();
  let started = null;
  try {
    db.prepare(
      `UPDATE social_agents SET capabilities_json = '["project-work"]' WHERE id = 'noema'`,
    ).run();
    store.createSocialWorkTask({
      id: 'continue-ticket',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: workspace.identity.canonicalPath,
      workspaceKey: workspace.workspaceKey,
      workspaceIdentity: workspace.identity,
      taskPrompt: '完成未结束的工单。',
      model: 'test-model',
      executionEngine: 'host',
    });
    store.finishSocialWorkTask('continue-ticket', {
      status: 'interrupted',
      runtimeSessionId: 'session-continue',
      errorCode: 'process_crash',
      toolCallCount: 2,
    });
    const service = createWorkService({
      store,
      adapter: makeAdapter({ onStart: (input) => (started = input) }),
      secretStore: { isConfigured: () => true },
      chooseWorkspace: async () => workspace.identity.canonicalPath,
    });

    const task = await service.continueTicket('continue-ticket');

    assert.notEqual(task.id, 'continue-ticket');
    assert.equal(started.sessionId, 'session-continue');
    assert.equal(started.workspacePath, workspace.identity.canonicalPath);
    assert.match(started.task, /继续完成上一轮未完成的任务/u);
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('continuing a completed DSH ticket starts a new turn in the same session', async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), 'noema-continue-completed-'),
  );
  const workspace = captureWorkspaceIdentity(directory);
  const { db, store } = makeStore();
  let started = null;
  try {
    db.prepare(
      `UPDATE social_agents SET capabilities_json = '["project-work"]' WHERE id = 'noema'`,
    ).run();
    store.createSocialWorkTask({
      id: 'completed-ticket',
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      workspacePath: workspace.identity.canonicalPath,
      workspaceKey: workspace.workspaceKey,
      workspaceIdentity: workspace.identity,
      taskPrompt: '已经完成的工单。',
      model: 'test-model',
      executionEngine: 'host',
    });
    store.finishSocialWorkTask('completed-ticket', {
      status: 'completed',
      runtimeSessionId: 'session-completed',
      resultText: '第一轮已完成。',
      toolCallCount: 3,
    });
    const service = createWorkService({
      store,
      adapter: makeAdapter({ onStart: (input) => (started = input) }),
      secretStore: { isConfigured: () => true },
      chooseWorkspace: async () => workspace.identity.canonicalPath,
    });

    const task = await service.continueTicket('completed-ticket');

    assert.notEqual(task.id, 'completed-ticket');
    assert.equal(started.sessionId, 'session-completed');
    assert.equal(started.workspacePath, workspace.identity.canonicalPath);
    assert.match(started.task, /在上一轮已完成结果的基础上继续/u);
    assert.match(started.task, /只做本轮新增要求/u);
    await new Promise((resolve) => setTimeout(resolve, 100));
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('host-reported work usage lands in model usage records once', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'noema-work-usage-'));
  const { db, store } = makeStore();
  const usageRecords = [];
  const base = makeAdapter();
  const adapter = {
    async startTask(input) {
      const handle = await base.startTask(input);
      return {
        ...handle,
        done: handle.done.then((outcome) => ({
          ...outcome,
          usage: {
            inputTokens: 40,
            outputTokens: 12,
            totalTokens: 52,
            thoughtTokens: 3,
          },
        })),
      };
    },
  };
  const service = createWorkService({
    store,
    adapter,
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
    recordModelUsage: (record) => usageRecords.push(record),
  });
  try {
    const started = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '写一个文件。',
    });
    await service.waitForTask(started.taskId);
    assert.equal(usageRecords.length, 1);
    const [record] = usageRecords;
    assert.equal(record.interactionId, started.taskId);
    assert.equal(record.operation, 'work_ticket');
    assert.equal(record.inputTokens, 40);
    assert.equal(record.outputTokens, 12);
    assert.equal(record.reasoningTokens, 3);
    assert.equal(record.usageReceived, true);
    assert.equal(record.requestStatus, 'completed');
  } finally {
    await service.shutdown();
    db.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});

test('each ticket asks the provider for the current executor, so a switch applies to the next one', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'noema-work-switch-'));
  const { db, store } = makeStore();
  const used = [];
  const first = makeAdapter({ onStart: () => used.push('first') });
  const second = makeAdapter({ onStart: () => used.push('second') });
  const adapters = [first, second];
  const service = createWorkService({
    store,
    adapterProvider: () => adapters[0],
    secretStore: { isConfigured: () => true },
    chooseWorkspace: async () => workspace,
  });
  try {
    const one = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '第一张单。',
    });
    await service.waitForTask(one.taskId);
    adapters[0] = second;
    const two = await service.startTask({
      roomId: 'room-engineering-partner',
      agentId: 'engineering-partner',
      prompt: '第二张单。',
    });
    await service.waitForTask(two.taskId);
    assert.deepEqual(used, ['first', 'second']);
  } finally {
    await service.shutdown();
    db.close();
    rmSync(workspace, { recursive: true, force: true });
  }
});
