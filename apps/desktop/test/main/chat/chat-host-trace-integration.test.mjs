import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';

import { createSocialTestStore } from '../../../test-support/social-team.mjs';
import { RootStore } from '../../../src/main/storage/root-store.mjs';
import { SocialChatService } from '../../../src/main/chat/social-chat-service.mjs';

test('a fake host turn records traces and its permission request is answered from the timeline', async () => {
  const db = new Database(':memory:');
  new RootStore(db);
  const store = createSocialTestStore(db);
  const events = [];
  const decisions = [];
  const fakeRuntime = {
    kind: 'fake-host',
    async *streamChat(options) {
      options.onEvent?.({
        kind: 'tool',
        toolCallId: 'call-1',
        title: 'pwsh',
        status: 'in_progress',
        toolKind: 'execute',
      });
      options.onEvent?.({
        kind: 'tool',
        toolCallId: 'call-1',
        title: 'pwsh',
        status: 'completed',
        toolKind: 'execute',
      });
      const decision = await options.onPermission?.({
        requestId: 'req-1',
        title: '运行 npm test',
        options: [
          { id: 'allow-once', label: '允许一次', kind: 'allow_once' },
          { id: 'reject-once', label: '拒绝', kind: 'reject_once' },
        ],
      });
      decisions.push(decision);
      yield '已跑完。';
    },
  };
  const service = new SocialChatService({
    store,
    provider: { async *streamChat() {} },
    secretStore: { isConfigured: () => true },
    getSelectedModel: () => 'test-model',
    getRootState: async () => ({
      connected: true,
      selectedModel: 'test-model',
      providerConfigured: true,
    }),
    chatRuntimes: {
      preferredKind: 'fake-host',
      get: () => fakeRuntime,
      forMainChat: () => fakeRuntime,
    },
    emit: (event) => {
      events.push(event);
      if (event.type === 'chat-approval') {
        queueMicrotask(() =>
          service.respondChatApproval(event.approvalId, 'allow-once'),
        );
      }
    },
  });

  try {
    await service.sendMessage({
      roomId: 'room-noema',
      agentId: 'noema',
      text: '跑一下测试',
    });
    const deadline = Date.now() + 5_000;
    let message = null;
    while (Date.now() < deadline) {
      const snapshot = await store.getRoomSnapshot('room-noema');
      message = snapshot.messages
        .filter((item) => item.role === 'assistant' || item.traces?.length)
        .at(-1);
      const settledApproval = message?.traces?.some(
        (trace) => trace.kind === 'approval' && trace.status !== 'running',
      );
      if (settledApproval) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(message, '应当产生一条助手回复');
    const kinds = (message.traces ?? []).map((trace) => trace.kind);
    assert.ok(kinds.includes('tool'), '工具调用应落成轨迹');
    assert.ok(kinds.includes('approval'), '审批应落成轨迹');
    const approval = message.traces.find(
      (trace) => trace.kind === 'approval' && trace.status !== 'running',
    );
    assert.equal(approval.status, 'completed');
    assert.equal(approval.detail, '允许一次');
    assert.deepEqual(decisions, [{ optionId: 'allow-once' }]);
    assert.ok(
      events.some((event) => event.type === 'chat-approval-resolved'),
      '回答后应推一条已解决事件',
    );
  } finally {
    await service.shutdown();
    db.close();
  }
});
