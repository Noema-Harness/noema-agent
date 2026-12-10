import test from 'node:test';
import assert from 'node:assert/strict';

import { buildModelPatch } from '../../../src/main/host/dialects/dsh.ts';

test('the model patch points the host default route at the Noema gateway', () => {
  const patch = buildModelPatch({
    model: 'deepseek-v4-flash',
    baseURL: 'https://api.deepseek.com/v1',
  });
  assert.match(patch, /- id: agent-default-model/u);
  assert.match(patch, /provider: noema-model/u);
  assert.match(patch, /model: "deepseek-v4-flash"/u);
  assert.match(patch, /apiKeyEnv: NOEMA_MODEL_API_KEY/u);
  assert.match(patch, /baseURL: "https:\/\/api\.deepseek\.com\/v1"/u);
});

test('without a model or a gateway the host keeps its own default route', () => {
  assert.equal(buildModelPatch({}), null);
  assert.equal(buildModelPatch({ model: 'x' }), null);
  assert.equal(
    buildModelPatch({ baseURL: 'https://api.deepseek.com/v1' }),
    null,
  );
});

test('an unusable gateway URL is rejected instead of written into the patch', () => {
  assert.throws(
    () => buildModelPatch({ model: 'x', baseURL: 'file:///etc/passwd' }),
    /HTTP or HTTPS/u,
  );
  assert.throws(
    () => buildModelPatch({ model: 'x', baseURL: 'not a url' }),
    /invalid/u,
  );
  assert.throws(
    () => buildModelPatch({ model: 'm'.repeat(201), baseURL: 'https://a/v1' }),
    /too long/u,
  );
});
