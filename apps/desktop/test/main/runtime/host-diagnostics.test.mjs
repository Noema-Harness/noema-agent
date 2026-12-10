import test from 'node:test';
import assert from 'node:assert/strict';

import {
  diagnosticForFile,
  diagnosticForTool,
  diagnosticForTurn,
  toolCategoryOf,
} from '../../../src/main/runtime/host-diagnostics.ts';

test('tool kinds map to the categories diagnostics already use', () => {
  assert.equal(toolCategoryOf('execute'), 'command');
  assert.equal(toolCategoryOf('edit'), 'write');
  assert.equal(toolCategoryOf('read'), 'read');
  assert.equal(toolCategoryOf('search'), 'search');
  assert.equal(toolCategoryOf('fetch'), 'fetch');
  assert.equal(toolCategoryOf('something-new'), 'other');
});

test('a finished tool call records completion, a running one records a start', () => {
  const started = diagnosticForTool({
    toolCallId: 'call-1',
    title: 'npm test',
    status: 'pending',
    toolKind: 'execute',
  });
  assert.equal(started.operation, 'host.tool.started');
  assert.equal(started.status, 'started');
  assert.equal(started.details.toolCategory, 'command');

  const failed = diagnosticForTool({
    toolCallId: 'call-1',
    title: 'npm test',
    status: 'failed',
    toolKind: 'execute',
  });
  assert.equal(failed.operation, 'host.tool.completed');
  assert.equal(failed.status, 'failed');
});

test('tool details are bounded so a chatty host cannot flood diagnostics', () => {
  const record = diagnosticForTool({
    toolCallId: 'x'.repeat(400),
    title: 'y'.repeat(900),
    status: 'completed',
    toolKind: 'read',
  });
  assert.equal(String(record.details.toolCallId).length, 120);
  assert.equal(String(record.details.title).length, 200);
});

test('a file change records its path and whether it was created or modified', () => {
  const created = diagnosticForFile({
    toolCallId: 'call-2',
    path: '/tmp/a.txt',
    oldText: null,
    newText: 'hello',
  });
  assert.equal(created.operation, 'host.file.changed');
  assert.equal(created.details.changeKind, 'created');
  assert.equal(created.details.path, '/tmp/a.txt');
  assert.equal(created.details.newText, undefined);

  const modified = diagnosticForFile({
    toolCallId: 'call-3',
    path: '/tmp/b.txt',
    oldText: 'old',
    newText: 'new',
  });
  assert.equal(modified.details.changeKind, 'modified');
});

test('only an accepted turn counts as completed', () => {
  assert.deepEqual(
    diagnosticForTurn({ status: 'accepted', stopReason: 'end_turn' }),
    {
      module: 'host',
      operation: 'host.turn.completed',
      status: 'completed',
      details: { stopReason: 'end_turn' },
    },
  );

  const refused = diagnosticForTurn({
    status: 'refused',
    message: 'provider rejected',
  });
  assert.equal(refused.operation, 'host.turn.failed');
  assert.equal(refused.status, 'failed');
  assert.match(String(refused.details.message), /provider rejected/u);

  const interrupted = diagnosticForTurn({ status: 'interrupted' });
  assert.equal(interrupted.operation, 'host.turn.failed');
  assert.equal(interrupted.status, 'waiting');
});
