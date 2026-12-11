/**
 * 假宿主 E2E：启动真实 Electron（新界面 + 固定桥），发消息、等回复、答批准。
 *
 * 依赖：src/preload/fake-bridge.ts（NOEMA_FAKE_UI_BRIDGE=1）
 *       src/main/testing/ui-fake-host-e2e.ts（NOEMA_FAKE_UI_E2E_DIR）
 *
 * 用法：npm run ui:e2e-fake-host -- --out .work/ui-e2e
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '..');

function readOption(name, fallback) {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const outDir = path.resolve(desktopRoot, readOption('out', '.work/ui-e2e'));
const resultPath = path.join(outDir, 'e2e-result.json');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const userDataDir = path.join(outDir, `userdata-${Date.now()}`);

const child = spawn(
  process.execPath,
  [
    'node_modules/@electron-forge/cli/dist/electron-forge.js',
    'start',
    '--',
    '--no-sandbox',
    '--disable-gpu',
    `--noema-e2e-user-data-dir=${userDataDir}`,
    '--noema-ui-rebuild',
    '--noema-fake-ui-bridge',
    `--user-data-dir=${userDataDir}`,
  ],
  {
    cwd: desktopRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '',
      NOEMA_UI_REBUILD: '1',
      NOEMA_FAKE_UI_BRIDGE: '1',
      NOEMA_FAKE_UI_E2E_DIR: outDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  },
);

let output = '';
child.stdout.on('data', (chunk) => {
  output += chunk.toString();
});
child.stderr.on('data', (chunk) => {
  output += chunk.toString();
});

const deadline = Date.now() + 180_000;
let result = null;
while (Date.now() < deadline) {
  if (fs.existsSync(resultPath)) {
    try {
      result = JSON.parse(fs.readFileSync(resultPath, 'utf8'));
      break;
    } catch {
      // 还在写，等一下。
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
}

if (process.platform === 'win32') {
  spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
    stdio: 'ignore',
  });
} else {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

if (!result) {
  console.error('ui:e2e-fake-host: 180 秒内没有生成 e2e-result.json。');
  console.error(output.slice(-4000));
  process.exit(1);
}

for (const step of result.steps) {
  console.log(`${step.step.padEnd(18)} ${step.detail}`);
}
console.log(`result: ${resultPath}`);

const failed = result.steps.some((step) => step.step === 'failed');
if (failed) {
  console.error(output.slice(-3000));
  console.error('ui:e2e-fake-host: 有步骤失败。');
  process.exit(1);
}
