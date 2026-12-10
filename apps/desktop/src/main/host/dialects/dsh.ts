/**
 * DeepSeek Harness 方言：它自带 `dsh-acp`（标准 ACP v1 服务端），
 * 所以这里只需要说清楚"怎么启动"，协议细节全部由 acp/host 负责。
 */
import type { AcpDialect } from '../acp/host.ts';

export function dshDialect(options: { userDataPath: string }): AcpDialect {
  const binary = process.env.NOEMA_HOST_DSH_BIN ?? 'dsh.cmd';
  return {
    id: 'dsh',
    label: 'DeepSeek Harness',
    command() {
      return [binary, '--profile', 'acp'];
    },
    extraEnv() {
      // 不覆盖 DSH_HOME：宿主的 profile（含 acp）装在用户自己的 DSH 主目录里。
      // 要把宿主主目录搬到 Noema 下时，由调用方经 open({ env }) 明确传入。
      return { NOEMA_HOST_USER_DATA: options.userDataPath };
    },
    async available() {
      const { spawnSync } = await import('node:child_process');
      const found = spawnSync(
        process.platform === 'win32' ? 'where.exe' : 'which',
        [binary],
        {
          stdio: 'ignore',
        },
      );
      return found.status === 0;
    },
    fallbackCapabilities: {
      mcpTransports: ['stdio', 'http'],
      sessionResume: true,
      sessionList: true,
      permissionPrompts: true,
      structuredTools: true,
      configOptions: true,
      images: false,
    },
  };
}
