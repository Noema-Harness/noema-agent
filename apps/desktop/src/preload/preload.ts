import { contextBridge } from 'electron';
import { createBridge } from '../shared/bridge/create-bridge.ts';
import { createElectronTransport } from './electron-transport.ts';
import { createFakeBridge } from './fake-bridge.ts';

const fakeBridgeFlag =
  process.argv.includes('--noema-fake-ui-bridge') ||
  (process as unknown as { env?: Record<string, string> }).env?.[
    'NOEMA_FAKE_UI_BRIDGE'
  ] === '1';

if (fakeBridgeFlag) {
  contextBridge.exposeInMainWorld('noema', createFakeBridge());
} else {
  const bridge = createBridge(createElectronTransport(), {
    appVersion: process.env.npm_package_version ?? '0.1.0',
    includeSocialWorkRaceProbe: process.argv.includes(
      '--noema-social-work-reverse-snapshot-probe',
    ),
  });

  contextBridge.exposeInMainWorld('noema', bridge);
}
