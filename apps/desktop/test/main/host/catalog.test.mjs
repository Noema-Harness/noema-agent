import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildHosts,
  hostById,
  hosts,
  pickHosts,
} from '../../../src/main/host/catalog.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const sourceRoot = path.resolve(here, '../../../src/main/host');

function fakeDialect(id, capabilities) {
  return {
    id,
    label: id,
    command: () => [process.execPath, '-e', '0'],
    available: async () => true,
    fallbackCapabilities: capabilities,
  };
}

const ALL = {
  mcpTransports: ['stdio', 'http'],
  sessionResume: true,
  sessionList: true,
  permissionPrompts: true,
  structuredTools: true,
  configOptions: true,
  images: true,
};

const NARROW = {
  mcpTransports: ['stdio'],
  sessionResume: false,
  sessionList: false,
  permissionPrompts: false,
  structuredTools: true,
  configOptions: false,
  images: false,
};

test('the catalog builds one adapter per registered dialect', () => {
  const built = buildHosts([
    fakeDialect('one', ALL),
    fakeDialect('two', NARROW),
  ]);
  assert.deepEqual(
    built.map((host) => host.id),
    ['one', 'two'],
  );
});

test('hosts are chosen by capability, not by name', () => {
  const built = buildHosts([
    fakeDialect('full', ALL),
    fakeDialect('narrow', NARROW),
  ]);

  assert.deepEqual(
    pickHosts(built, { mcpTransport: 'http' }).map((host) => host.id),
    ['full'],
  );
  assert.deepEqual(
    pickHosts(built, { permissionPrompts: true, sessionResume: true }).map(
      (host) => host.id,
    ),
    ['full'],
  );
  assert.deepEqual(
    pickHosts(built, { mcpTransport: 'stdio' }).map((host) => host.id),
    ['full', 'narrow'],
  );
});

test('the shipped catalog exposes adapters without probing, and looks up by id', () => {
  const options = { userDataPath: path.join(sourceRoot, 'unused') };
  const list = hosts(options);
  assert.ok(list.length >= 1);
  assert.ok(list.every((host) => host.capabilities.structuredTools));
  const first = list[0];
  assert.equal(hostById(options, first.id)?.label, first.label);
  assert.equal(hostById(options, 'not-a-host'), undefined);
});
