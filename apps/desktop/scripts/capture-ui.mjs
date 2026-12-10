/**
 * 把界面截成一张图：启动真实 Electron，主进程在渲染完成后自己 capturePage 再退出。
 * 不依赖 CDP，也不需要开远程调试端口——窗口起得来，图就一定写得出来。
 *
 * 用法：npm run ui:capture -- --out .work/ui-capture
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '..');

const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
const outDir = path.resolve(
  desktopRoot,
  outIndex >= 0 && args[outIndex + 1] ? args[outIndex + 1] : '.work/ui-capture',
);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const screenshot = path.join(outDir, 'screenshot.png');

const child = spawn(
  process.execPath,
  [
    'node_modules/@electron-forge/cli/dist/electron-forge.js',
    'start',
    '--',
    '--no-sandbox',
    `--user-data-dir=${path.join(outDir, 'userdata')}`,
  ],
  {
    cwd: desktopRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '',
      NOEMA_CAPTURE_SCREENSHOT: outDir,
      NOEMA_CAPTURE_DELAY_MS: '6000',
      NOEMA_SMOKE_LOG_FILE: path.join(outDir, 'main-log.jsonl'),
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

const deadline = Date.now() + 150_000;
let done = false;
while (Date.now() < deadline) {
  if (fs.existsSync(screenshot)) {
    done = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}

try {
  process.kill(-child.pid, 'SIGKILL');
} catch {
  child.kill('SIGKILL');
}

if (!done) {
  console.error('ui-capture: 没有在 150 秒内拿到截图。');
  console.error(output.slice(-4000));
  process.exit(1);
}
const bytes = fs.statSync(screenshot).size;
if (bytes < 10_000) {
  console.error(`ui-capture: 截图只有 ${bytes} 字节，窗口很可能是空白。`);
  process.exit(1);
}
console.log(`ui-capture: ${screenshot} (${Math.round(bytes / 1024)} KB)`);
