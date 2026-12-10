/**
 * 宿主注册表：产品代码只从这里拿适配器，并且只按能力选，不按名字选。
 */
import { createAcpHost } from './acp/host.ts';
import { dialects } from './dialects/index.ts';

import type { AcpDialect } from './acp/host.ts';
import type { HostAdapter, HostCapabilities } from './port.ts';

export type HostRequirement = Readonly<{
  /** 必须能用哪种 MCP 传输 */
  mcpTransport?: 'stdio' | 'http';
  /** 必须能逐次请求权限 */
  permissionPrompts?: boolean;
  /** 必须能恢复会话 */
  sessionResume?: boolean;
}>;

export function buildHosts(
  list: readonly AcpDialect[],
): readonly HostAdapter[] {
  return list.map(createAcpHost);
}

export function hosts(options: {
  userDataPath: string;
}): readonly HostAdapter[] {
  return buildHosts(dialects(options));
}

function satisfies(
  capabilities: HostCapabilities,
  requirement: HostRequirement,
): boolean {
  if (
    requirement.mcpTransport &&
    !capabilities.mcpTransports.includes(requirement.mcpTransport)
  )
    return false;
  if (requirement.permissionPrompts && !capabilities.permissionPrompts)
    return false;
  if (requirement.sessionResume && !capabilities.sessionResume) return false;
  return true;
}

/** 按能力挑宿主；不过滤可用性，调用方决定要不要 probe。 */
export function pickHosts(
  adapters: readonly HostAdapter[],
  requirement: HostRequirement = {},
): readonly HostAdapter[] {
  return adapters.filter((host) => satisfies(host.capabilities, requirement));
}

/** 本机真的能跑、且满足要求的宿主；返回空数组表示必须降级。 */
export async function availableHosts(
  options: { userDataPath: string },
  requirement: HostRequirement = {},
): Promise<readonly HostAdapter[]> {
  const ready: HostAdapter[] = [];
  for (const host of pickHosts(hosts(options), requirement)) {
    if (await host.probe()) ready.push(host);
  }
  return ready;
}

export function hostById(
  options: { userDataPath: string },
  id: string,
): HostAdapter | undefined {
  return hosts(options).find((host) => host.id === id);
}

/** 默认宿主：产品只需要"有一个能用的宿主"，不需要知道它是谁。 */
export function firstHost(options: { userDataPath: string }): HostAdapter {
  const [host] = hosts(options);
  if (!host) throw new Error('没有登记任何宿主：宿主层为空');
  return host;
}
