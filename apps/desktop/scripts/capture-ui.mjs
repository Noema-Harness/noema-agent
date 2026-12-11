/**
 * 界面截图：启动真实 Electron，主进程按清单逐个进入界面、截图、写 manifest，然后退出。
 * 清单在 src/main/testing/ui-capture.ts；这里只负责起进程、等 manifest、报结果。
 *
 * 用法：
 *   npm run ui:capture                          # 全部界面
 *   npm run ui:capture -- --surfaces chat,settings
 *   npm run ui:capture -- --out .work/ui --surfaces settings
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

const outDir = path.resolve(desktopRoot, readOption('out', '.work/ui-capture'));
const surfaces = readOption('surfaces', 'all');
const manifestPath = path.join(outDir, 'manifest.json');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
// 每次用全新的 profile：被强杀过的旧 profile 会留下锁，Chromium 写不进去。
const userDataDir = path.join(outDir, `userdata-${Date.now()}`);

const child = spawn(
  process.execPath,
  [
    'node_modules/@electron-forge/cli/dist/electron-forge.js',
    'start',
    '--',
    '--no-sandbox',
    '--disable-gpu',
    // 走应用自己的测试入口：它设 userData 且跳过单实例锁，不会和用户正在用的 Noema 抢窗口。
    `--noema-e2e-user-data-dir=${userDataDir}`,
    ...(process.env.NOEMA_UI_REBUILD === '1' ? ['--noema-ui-rebuild'] : []),
    `--user-data-dir=${userDataDir}`,
  ],
  {
    cwd: desktopRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '',
      NOEMA_UI_CAPTURE_DIR: outDir,
      NOEMA_UI_CAPTURE_SURFACES: surfaces,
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
let manifest = null;
while (Date.now() < deadline) {
  if (fs.existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      break;
    } catch {
      // 还在写，等一下。
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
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

if (!manifest) {
  console.error('ui-capture: 180 秒内没有生成 manifest。');
  console.error(output.slice(-4000));
  process.exit(1);
}

let blank = 0;
for (const shot of manifest.shots) {
  const flags = [
    shot.entered ? null : '进不去',
    shot.bytes < 10_000 ? `可疑空白 ${shot.bytes}B` : null,
  ].filter(Boolean);
  if (shot.bytes < 10_000) blank += 1;
  console.log(
    `${shot.id.padEnd(14)} ${String(shot.bytes).padStart(7)}B  ${shot.viewport.width}x${shot.viewport.height}  ${(shot.dialogs.join('/') || shot.headings[0] || '').slice(0, 40)}${flags.length ? `  [${flags.join(' ')}]` : ''}`,
  );
}
console.log(`manifest: ${manifestPath}`);
if (blank) {
  console.error(`ui-capture: ${blank} 张图小于 10 KB，窗口很可能是空白。`);
  process.exit(1);
}
