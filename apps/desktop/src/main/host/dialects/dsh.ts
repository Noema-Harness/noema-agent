/**
 * DeepSeek Harness 方言：它自带 `dsh-acp`（标准 ACP v1 服务端），
 * 所以这里只需要说清楚"怎么启动、要不要覆盖模型路由"，协议细节全部由 acp/host 负责。
 */
import type { AcpDialect } from '../acp/host.ts';

const MAX_MODEL_NAME = 200;

/**
 * 用覆盖补丁把宿主的默认模型接到 Noema 的网关上（provider `noema-model`）。
 * 只在拿到模型名与网关地址时生成；否则返回 null，让宿主用自己的默认路由。
 */
export function buildModelPatch(
  config: Readonly<Record<string, string>>,
): string | null {
  const model = (config.model ?? '').trim();
  const baseURL = (config.baseURL ?? '').trim();
  if (!model || !baseURL) return null;
  if (model.length > MAX_MODEL_NAME) {
    throw new TypeError('DSH model name is too long');
  }
  let parsed: URL;
  try {
    parsed = new URL(baseURL);
  } catch {
    throw new TypeError('DSH model base URL is invalid');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError('DSH model base URL must be HTTP or HTTPS');
  }
  const modelScalar = JSON.stringify(model);
  const baseUrlScalar = JSON.stringify(baseURL);
  return [
    '- id: agent-default-model',
    '  config:',
    '    provider: noema-model',
    `    model: ${modelScalar}`,
    '- id: llm-pi-ai',
    '  config:',
    '    providers:',
    '      noema-model:',
    '        displayName: Noema model provider',
    '        apiKeyEnv: NOEMA_MODEL_API_KEY',
    '        api: openai-completions',
    `        baseURL: ${baseUrlScalar}`,
    '        defaultContextWindow: 131072',
    '        models:',
    `          - id: ${modelScalar}`,
    '',
  ].join('\n');
}

export function dshDialect(options: { userDataPath: string }): AcpDialect {
  const binary = process.env.NOEMA_HOST_DSH_BIN ?? 'dsh.cmd';
  return {
    id: 'dsh',
    label: 'DeepSeek Harness',
    command(_env, { patchPath }) {
      return patchPath
        ? [binary, '--profile', 'acp', '--patch', patchPath]
        : [binary, '--profile', 'acp'];
    },
    launchPatch: buildModelPatch,
    /** 宿主的沙箱档由它的环境变量决定；端口只表达三档。 */
    launchEnv(options) {
      const mode =
        options.permissionMode === 'allow'
          ? 'danger-full-access'
          : options.permissionMode === 'read-only'
            ? 'read-only'
            : 'workspace-write';
      return { DSH_PERMISSION_MODE: mode };
    },
    /** 补丁把 provider 设成 noema-model；模型选项里就是这个复合值。 */
    modelValue(model: string) {
      return model ? JSON.stringify(['noema-model', model]) : null;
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
