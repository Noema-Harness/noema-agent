/**
 * 真宿主 smoke：只做握手 + 开会话 + 关闭，不发 prompt（不花模型额度）。
 *
 * 用法：node apps/desktop/scripts/acp-host-smoke.mjs [hostId]
 * 退出码 0 = 本机宿主真的能按 ACP 起会话。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createAcpHost } from '../src/main/host/acp/host.ts';
import { dialects } from '../src/main/host/dialects/index.ts';

const hostId = process.argv[2] ?? 'dsh';
const userDataPath = path.join(os.homedir(), '.noema-acp-smoke');
const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-acp-smoke-'));

const dialect = dialects({ userDataPath }).find(
  (candidate) => candidate.id === hostId,
);
if (!dialect) {
  console.error(
    `acp-host-smoke: 没有方言 ${hostId}；已登记：${dialects({ userDataPath })
      .map((d) => d.id)
      .join(', ')}`,
  );
  process.exit(2);
}

const host = createAcpHost(dialect);
const timeout = new Promise((_, reject) => {
  const timer = setTimeout(
    () => reject(new Error('acp-host-smoke: 60s 内没有完成握手')),
    60_000,
  );
  timer.unref?.();
});

try {
  const available = await host.probe();
  console.log(`acp-host-smoke: ${host.label} 可用=${available}`);
  if (!available) process.exitCode = 1;
  else {
    const session = await Promise.race([
      host.open({ workspace, sessionId: 'acp-host-smoke' }),
      timeout,
    ]);
    console.log(`acp-host-smoke: 会话 ${session.providerSessionId}`);
    console.log(`acp-host-smoke: 能力 ${JSON.stringify(session.capabilities)}`);
    await session.close();
    console.log('acp-host-smoke: OK');
  }
} catch (error) {
  console.error(
    `acp-host-smoke: FAILED ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  fs.rmSync(workspace, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
