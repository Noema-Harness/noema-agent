import test from 'node:test';
import assert from 'node:assert/strict';

import { decidePermission } from '../../../src/main/host/permission-policy.ts';

const request = {
  requestId: 's1:call-1',
  sessionId: 's1',
  title: 'run tests',
  options: [
    { id: 'allow-once', label: 'Allow once', kind: 'allow_once' },
    { id: 'allow-always', label: 'Always allow', kind: 'allow_always' },
    { id: 'reject-once', label: 'Reject', kind: 'reject_once' },
  ],
};

test('read-only refuses even when the host offers an allow option', async () => {
  assert.deepEqual(await decidePermission('read-only', request), {
    optionId: 'reject-once',
  });
});

test("allow picks the host's own allow option", async () => {
  assert.deepEqual(await decidePermission('allow', request), {
    optionId: 'allow-always',
  });
});

test('ask hands the request to the person and never defaults to approving', async () => {
  const seen = [];
  const answered = await decidePermission('ask', request, async (incoming) => {
    seen.push(incoming.title);
    return { optionId: 'allow-once' };
  });
  assert.deepEqual(seen, ['run tests']);
  assert.deepEqual(answered, { optionId: 'allow-once' });

  assert.deepEqual(await decidePermission('ask', request), { optionId: null });
});

test('a request with no matching option falls back to cancellation', async () => {
  const onlyAllow = {
    ...request,
    options: [{ id: 'allow-once', label: 'Allow', kind: 'allow_once' }],
  };
  assert.deepEqual(await decidePermission('read-only', onlyAllow), {
    optionId: null,
  });

  const onlyReject = {
    ...request,
    options: [{ id: 'reject-once', label: 'Reject', kind: 'reject_once' }],
  };
  assert.deepEqual(await decidePermission('allow', onlyReject), {
    optionId: null,
  });
});
