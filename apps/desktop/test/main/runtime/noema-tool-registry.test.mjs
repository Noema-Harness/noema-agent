import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createNoemaToolRegistry,
  TOOL_EXPOSURES,
} from '../../../src/main/runtime/noema-tool-registry.ts';
import { createHostMcpToolDefinitions } from '../../../src/main/chat/chat-tools.ts';

function definition(name, extra = {}) {
  return {
    name,
    description: `${name} 的描述`,
    inputSchema: { type: 'object', properties: {} },
    handler: () => ({ ok: true }),
    ...extra,
  };
}

test('exposure decides which surface sees a tool; missing exposure means every surface', () => {
  const registry = createNoemaToolRegistry([
    definition('untagged'),
    definition('host_only', { exposure: ['host-mcp'] }),
    definition('native_only', { exposure: ['native'] }),
    definition('both', { exposure: ['host-mcp', 'work'] }),
  ]);
  assert.deepEqual(
    registry.listFor('host-mcp').map((tool) => tool.name),
    ['untagged', 'host_only', 'both'],
  );
  assert.deepEqual(
    registry.listFor('native').map((tool) => tool.name),
    ['untagged', 'native_only'],
  );
  assert.deepEqual(
    registry.listFor('work').map((tool) => tool.name),
    ['untagged', 'both'],
  );
  assert.deepEqual(TOOL_EXPOSURES, ['host-mcp', 'native', 'work']);
});

test('no grants means everything is visible; revoke removes, grant narrows', () => {
  const registry = createNoemaToolRegistry([
    definition('a', { exposure: ['host-mcp'] }),
    definition('b', { exposure: ['host-mcp'] }),
    definition('c', { exposure: ['host-mcp'] }),
  ]);
  assert.deepEqual(
    registry.listForAgent('host-mcp', null).map((tool) => tool.name),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    registry
      .listForAgent('host-mcp', { revoked: ['b'] })
      .map((tool) => tool.name),
    ['a', 'c'],
  );
  assert.deepEqual(
    registry
      .listForAgent('host-mcp', { granted: ['a'] })
      .map((tool) => tool.name),
    ['a'],
  );
  assert.deepEqual(
    registry
      .listForAgent('host-mcp', { granted: ['a', 'b'], revoked: ['b'] })
      .map((tool) => tool.name),
    ['a'],
  );
});

test('registry rejects invalid exposure and side effect instead of guessing', () => {
  assert.throws(
    () => createNoemaToolRegistry([definition('bad', { exposure: ['ui'] })]),
    /invalid exposure/u,
  );
  assert.throws(
    () => createNoemaToolRegistry([definition('bad', { sideEffect: 'magic' })]),
    /invalid sideEffect/u,
  );
});

test('the host MCP set carries name, exposure and side effect for every tool', () => {
  const tools = createHostMcpToolDefinitions({
    startTicket: async () => ({ accepted: true }),
    resolveAssignee: () => null,
    availableAssignees: [],
    proposeTeam: () => ({}),
    decideTeam: () => ({}),
  });
  assert.ok(tools.length >= 5);
  for (const tool of tools) {
    assert.deepEqual(tool.exposure, ['host-mcp']);
    assert.ok(['none', 'read', 'write', 'spawn'].includes(tool.sideEffect));
  }
  const ticket = tools.find((tool) => tool.name === 'start_work_ticket');
  assert.ok(ticket, '工单工具应在清单里');
  assert.equal(ticket.sideEffect, 'spawn');
  const reads = tools.filter((tool) => tool.sideEffect === 'read');
  assert.ok(
    reads.length >= 3,
    '只读工具应至少有 read_file / list_files / search_text',
  );
});
