/**
 * 七态截图：用假宿主把界面推到空/加载/错误/离线/无权限/正常，各抓一张。
 *
 * 依赖 src/preload/fake-bridge.ts 的 --noema-fake-ui-bridge 与
 * --noema-fake-state=<ready|empty|loading|error|offline|denied>；
 * 每个状态起一次 Electron，产物在 .work/ui-state-<state>/。
 *
 * 用法：npm run ui:capture-states -- [--out .work]
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '..');

function readOption(name, fallback) {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const outRoot = path.resolve(desktopRoot, readOption('out', '.work'));
const states = ['ready', 'empty', 'loading', 'error', 'offline', 'denied'];

let failed = 0;
for (const state of states) {
  const outDir = path.join(outRoot, `ui-state-${state}`);
  const result = spawnSync(
    process.execPath,
    [
      'scripts/capture-ui.mjs',
      '--surfaces',
      readOption('surfaces', 'all'),
      '--out',
      outDir,
    ],
    {
      cwd: desktopRoot,
      env: {
        ...process.env,
        NOEMA_FAKE_UI_BRIDGE: '1',
        NOEMA_FAKE_UI_STATE: state,
      },
      stdio: 'inherit',
    },
  );
  if (result.status !== 0) {
    failed += 1;
    console.error(`ui:capture-states: ${state} 失败`);
  }
}

if (failed) process.exit(1);
console.log(
  `ui:capture-states: ${states.length} 个状态截图完成，产物在 ${outRoot}`,
);
