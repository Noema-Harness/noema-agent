import type { NoemaToolDefinition } from '../runtime/noema-tool-registry.ts';
import { createChatTicketTool } from './chat-ticket-tool.ts';
import { createNoemaReadTools } from './noema-read-tools.ts';
import { createProjectTeamTools } from './project-team-tools.ts';

/**
 * 宿主 MCP 面（Noema 自己的工具）：把工厂产出的裸定义统一加上执行面与副作用，
 * 这样"有哪些工具、给谁看、要不要审批"只有一处答案。
 */
type Tag = {
  exposure: readonly ('host-mcp' | 'native' | 'work')[];
  sideEffect: 'none' | 'read' | 'write' | 'spawn';
};

function tag(definition: Record<string, any>, meta: Tag): NoemaToolDefinition {
  return {
    ...(definition as NoemaToolDefinition),
    exposure: meta.exposure,
    sideEffect: meta.sideEffect,
  };
}

export function createHostMcpToolDefinitions({
  startTicket,
  resolveAssignee,
  availableAssignees,
  proposeTeam,
  decideTeam,
}: {
  startTicket: (input: {
    prompt: string;
    workspacePath?: string | null;
    sessionId?: string | null;
    agentId?: string;
  }) => Promise<{ accepted?: boolean; reason?: string | null }>;
  resolveAssignee?: ((name: string) => string | null) | null;
  availableAssignees?: string[];
  proposeTeam: (input: object) => object | Promise<object>;
  decideTeam: (input: object) => object | Promise<object>;
}): NoemaToolDefinition[] {
  const ticket = createChatTicketTool({
    startTicket,
    resolveAssignee: resolveAssignee ?? null,
    availableAssignees: availableAssignees ?? [],
  });
  const team = createProjectTeamTools({
    propose: proposeTeam,
    decide: decideTeam,
  });
  const reads = createNoemaReadTools();

  return [
    tag(ticket, { exposure: ['host-mcp'], sideEffect: 'spawn' }),
    ...team.map((definition: Record<string, any>) =>
      tag(definition, { exposure: ['host-mcp'], sideEffect: 'write' }),
    ),
    ...reads.map((definition: Record<string, any>) =>
      tag(definition, { exposure: ['host-mcp'], sideEffect: 'read' }),
    ),
  ];
}
