import test from 'node:test';
import assert from 'node:assert/strict';

import { createApprovalQueue } from '../../../src/main/chat/chat-approvals.mjs';

function makeQueue({ timeoutMs = 50 } = {}) {
  const records = [];
  const events = [];
  const queue = createApprovalQueue({
    record: (entry) => records.push(entry),
    emit: (event) => events.push(event),
    timeoutMs,
  });
  return { queue, records, events };
}

const request = {
  requestId: 'req-1',
  title: '运行 npm test',
  options: [
    { id: 'allow-once', label: '允许一次', kind: 'allow_once' },
    { id: 'reject-once', label: '拒绝', kind: 'reject_once' },
  ],
};

test('an answered approval records running then the chosen option', async () => {
  const { queue, records, events } = makeQueue();
  const pending = queue.request({ messageId: 'm1', roomId: 'r1', request });
  assert.equal(queue.size, 1);
  queue.respond('m1:req-1', 'allow-once');
  const decision = await pending;
  assert.deepEqual(decision, { optionId: 'allow-once' });
  assert.equal(queue.size, 0);
  assert.deepEqual(
    records.map((entry) => `${entry.kind}:${entry.status}`),
    ['approval:running', 'approval:completed'],
  );
  assert.equal(records[1].detail, '允许一次');
  assert.equal(events[0].type, 'chat-approval');
  assert.equal(events[1].type, 'chat-approval-resolved');
  assert.equal(events[1].optionId, 'allow-once');
});

test('an unanswered approval times out as a refusal', async () => {
  const { queue, records, events } = makeQueue({ timeoutMs: 20 });
  const decision = await queue.request({
    messageId: 'm2',
    roomId: 'r2',
    request,
  });
  assert.deepEqual(decision, { optionId: null });
  assert.equal(records[1].status, 'failed');
  assert.match(records[1].detail, /超时/u);
  assert.equal(events[1].timedOut, true);
});

test('an unknown or already-answered approval cannot be answered twice', async () => {
  const { queue, records } = makeQueue();
  assert.equal(queue.respond('nope', 'allow-once'), false);
  const pending = queue.request({ messageId: 'm3', roomId: 'r3', request });
  assert.equal(queue.respond('m3:req-1', 'reject-once'), true);
  assert.equal(queue.respond('m3:req-1', 'allow-once'), false);
  await pending;
  assert.equal(records[1].detail, '拒绝');
});

test('shutdown settles every waiting approval as a refusal', async () => {
  const { queue, records } = makeQueue();
  const first = queue.request({ messageId: 'm4', roomId: 'r4', request });
  const second = queue.request({
    messageId: 'm5',
    roomId: 'r5',
    request: { ...request, requestId: 'req-2' },
  });
  assert.equal(queue.size, 2);
  queue.settleAll();
  assert.deepEqual(await first, { optionId: null });
  assert.deepEqual(await second, { optionId: null });
  assert.equal(queue.size, 0);
  assert.deepEqual(
    records
      .filter((entry) => entry.status === 'failed')
      .map((entry) => entry.detail),
    ['已拒绝', '已拒绝'],
  );
});
