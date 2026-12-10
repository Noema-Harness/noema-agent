import test from 'node:test';
import assert from 'node:assert/strict';

import { createHostRegistry } from '../../../src/main/host/host-registry.ts';

function adapter(id) {
  return {
    id,
    label: id,
    capabilities: {
      mcpTransports: ['http'],
      sessionResume: false,
      sessionList: false,
      permissionPrompts: true,
      structuredTools: true,
      configOptions: false,
      images: false,
    },
    probe: async () => true,
    open: async () => {
      throw new Error('not needed');
    },
  };
}

test('registry keeps a stable current host and switches on demand', () => {
  const a = adapter('dsh-a');
  const b = adapter('dsh-b');
  const registry = createHostRegistry({ adapters: [a, b] });
  assert.equal(registry.current().id, 'dsh-a');
  assert.deepEqual(
    registry.list().map((host) => host.id),
    ['dsh-a', 'dsh-b'],
  );
  assert.equal(registry.select('dsh-b').id, 'dsh-b');
  assert.equal(registry.current().id, 'dsh-b');
  assert.throws(() => registry.select('missing'), /unknown host/u);
});

test('registry honours a stored binding and reports changes with the previous host', () => {
  const seen = [];
  const registry = createHostRegistry({
    adapters: [adapter('dsh-a'), adapter('dsh-b')],
    initialId: 'dsh-b',
  });
  assert.equal(registry.current().id, 'dsh-b');
  registry.onChange((next, previous) =>
    seen.push([previous?.id ?? null, next.id]),
  );
  registry.select('dsh-a');
  assert.deepEqual(seen, [['dsh-b', 'dsh-a']]);
  // 切到同一个宿主不算变化。
  registry.select('dsh-a');
  assert.equal(seen.length, 1);
});

test('registry rejects duplicates and empty lists instead of silently picking', () => {
  assert.throws(
    () => createHostRegistry({ adapters: [] }),
    /at least one adapter/u,
  );
  assert.throws(
    () => createHostRegistry({ adapters: [adapter('x'), adapter('x')] }),
    /duplicate host adapter/u,
  );
});
