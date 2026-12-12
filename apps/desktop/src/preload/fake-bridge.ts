/**
 * 假宿主：只在 NOEMA_FAKE_UI_BRIDGE=1 时挂到 window.noema。
 *
 * 让界面在没有人、没有模型、没有数据库的机器上也能走完一次真实交互：
 * 发消息得到回复、批准弹窗出现并可回答。数据是固定夹具，不写入任何库。
 */
type Listener = (event: Record<string, unknown>) => void;

const fakeState =
  process.argv
    .find((argument) => argument.startsWith('--noema-fake-state='))
    ?.split('=')[1] ?? 'ready';

const listeners = new Set<Listener>();

function emit(event: Record<string, unknown>) {
  for (const listener of listeners) listener(event);
}

const agents = [
  {
    id: 'noema',
    name: 'Noema',
    kind: 'noema',
    headline: '执行者',
    capabilities: ['read'],
  },
  {
    id: 'agent-lin',
    name: '林',
    kind: 'specialist',
    headline: '界面实现',
    capabilities: ['read', 'edit'],
  },
  {
    id: 'agent-yu',
    name: '余',
    kind: 'specialist',
    headline: '资料核对',
    capabilities: ['read'],
  },
];

const messages: Array<Record<string, unknown>> = [];
const approvals: Array<Record<string, unknown>> = [];
messages.push(
  {
    id: 'msg-seed-1',
    roomId: 'room-noema',
    role: 'user',
    content: '把首页验收一下，重点看空态和错误态。',
    createdAt: new Date().toISOString(),
    traces: [],
  },
  {
    id: 'msg-seed-2',
    roomId: 'room-noema',
    role: 'agent',
    agentId: 'noema',
    content: '收到。我先核对尺寸与空态，再看错误提示。',
    createdAt: new Date().toISOString(),
    traces: [{ id: 'trace-seed', name: '检查首页', status: 'completed' }],
  },
);
const meetings: Array<Record<string, unknown>> = [];
const mcpServers: Array<Record<string, unknown>> = [];
const listingsFixture = [
  {
    id: 'official-frontend-engineer',
    name: '前端工程师',
    headline: '界面实现与验收',
    description: '按设计稿实现界面，覆盖空/错/加载态。',
    kind: 'official',
    status: 'approved',
  },
];
const matters: Array<Record<string, unknown>> = [
  {
    id: 'matter-1',
    title: '验收首页',
    status: 'review',
    brief: '确认首页尺寸、空态与错误态。',
    messages: [
      {
        id: 'matter-message-1',
        text: '首页已完成，等待验收。',
        authorName: '林',
      },
    ],
    tasks: [
      {
        id: 'task-1',
        status: 'done',
        steps: [{ id: 'step-1', label: '实现首页' }],
        fileChanges: [
          {
            relativePath: 'src/pages/home.tsx',
            diffText: '@@ -1 +1 @@\n-旧首页\n+新首页',
          },
        ],
        commandBatches: [],
      },
    ],
  },
];
const teams = [
  {
    id: 'team-core',
    name: '核心团队',
    title: '核心团队',
    leadAgentId: 'agent-lin',
    members: [
      { agentId: 'agent-lin', name: '林', role: 'lead' },
      { agentId: 'agent-yu', name: '余', role: 'member' },
    ],
  },
];
const projects = [
  {
    id: 'project-site',
    name: '官网重做',
    title: '官网重做',
    teamId: 'team-core',
    status: 'active',
    summary: '把首页与定价页重做',
  },
];

const rooms = [
  {
    id: 'room-noema',
    title: 'Noema',
    kind: 'direct',
    agentId: 'noema',
    memberIds: [],
    unread: 1,
  },
  {
    id: 'room-agent-lin',
    title: '林',
    kind: 'direct',
    agentId: 'agent-lin',
    memberIds: ['agent-lin'],
    unread: 0,
  },
];

function socialState() {
  const empty = fakeState === 'empty';
  return {
    agents: empty ? [] : agents,
    rooms,
    teams: empty ? [] : teams,
    projects: empty ? [] : projects,
    models: [
      { name: 'deepseek-chat', label: 'DeepSeek Chat' },
      { name: 'deepseek-reasoner', label: 'DeepSeek Reasoner' },
    ],
    selectedModel: 'deepseek-chat',
    hostModes: {
      currentModeId: 'local',
      available: [
        { id: 'local', name: '本地' },
        { id: 'host', name: '宿主' },
      ],
    },
    hostOptions: [],
    connected: fakeState !== 'offline',
    providerConfigured: true,
    providerName: '假宿主',
    providerBaseUrl: 'https://example.test/v1',
    webSearchConfigured: false,
    error: null,
  };
}

function roomState(roomId: string) {
  return {
    room: {
      id: roomId,
      title:
        meetings.find((meeting) => meeting.roomId === roomId)?.topic ??
        (roomId === 'room-noema' ? 'Noema' : '林'),
      closedAt: null,
    },
    members: agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      kind: agent.kind,
    })),
    messages:
      fakeState === 'empty'
        ? []
        : messages.filter((message) => message.roomId === roomId),
    approvals: approvals.filter((approval) => approval.roomId === roomId),
  };
}

function reply(roomId: string, agentId: string) {
  const messageId = `msg-${messages.length + 1}-agent`;
  messages.push({
    id: messageId,
    roomId,
    role: 'agent',
    agentId,
    content: '收到，我在。这条回复来自假宿主。',
    createdAt: new Date().toISOString(),
    traces: [{ id: 'trace-1', label: '假宿主回复', status: 'done' }],
  });
  emit({ type: 'chat-turn-completed', roomId, messageId });
  if (roomId === 'room-noema') {
    approvals.push({
      approvalId: 'approval-fake-1',
      roomId,
      title: '允许读取项目文件？',
      options: [
        { id: 'allow', label: '允许', kind: 'approve' },
        { id: 'deny', label: '拒绝', kind: 'reject' },
      ],
    });
    emit({
      type: 'chat-approval',
      roomId,
      approvalId: 'approval-fake-1',
      title: '允许读取项目文件？',
      options: [
        { id: 'allow', label: '允许', kind: 'approve' },
        { id: 'deny', label: '拒绝', kind: 'reject' },
      ],
    });
  }
}

export function createFakeBridge() {
  const bridge = {
    getSocialState: async () => {
      if (fakeState === 'error') throw new Error('连接执行器失败');
      if (fakeState === 'offline') throw new Error('fetch failed: 离线');
      if (fakeState === 'denied') throw new Error('permission denied: 无权限');
      if (fakeState === 'loading') return new Promise(() => undefined);
      return socialState();
    },
    getSocialRoom: async (roomId: string) => roomState(roomId),
    markRoomRead: async () => undefined,
    listUnreadCounts: async () => [],
    listMatters: async () => matters,
    getMatterDetail: async (id: string) =>
      matters.find((matter) => matter.id === id) ?? null,
    acceptMatter: async (id: string) => {
      const matter = matters.find((entry) => entry.id === id);
      if (matter) matter.status = 'done';
      return matter;
    },
    rollbackMatter: async (id: string) => {
      const matter = matters.find((entry) => entry.id === id);
      if (matter) matter.status = 'rolled_back';
      return matter;
    },
    appendMatterMessage: async (
      id: string,
      input: { text: string; authorKind: string },
    ) => {
      const matter = matters.find((entry) => entry.id === id);
      if (matter) {
        (matter.messages as Array<Record<string, unknown>>).push({
          id: `matter-message-${Date.now()}`,
          text: input.text,
          authorName: input.authorKind === 'user' ? '你' : 'Noema',
        });
      }
      return { ok: true };
    },
    listMeetings: async (filter?: { status?: string }) =>
      meetings.filter(
        (meeting) => !filter?.status || meeting.status === filter.status,
      ),
    listMcpServers: async () => mcpServers,
    upsertMcpServer: async (input: {
      name: string;
      transport?: string;
      url?: string | null;
    }) => {
      mcpServers.push({
        id: `mcp-${mcpServers.length + 1}`,
        name: input.name,
        transport: input.transport ?? 'http',
        url: input.url ?? null,
        enabled: true,
      });
      return mcpServers;
    },
    setMcpServerEnabled: async (serverId: string, enabled: boolean) => {
      const server = mcpServers.find((entry) => entry.id === serverId);
      if (server) server.enabled = enabled;
      return mcpServers;
    },
    deleteMcpServer: async (serverId: string) => {
      const index = mcpServers.findIndex((entry) => entry.id === serverId);
      if (index >= 0) mcpServers.splice(index, 1);
      return mcpServers;
    },
    createSocialAgent: async (input: { name: string; headline: string }) => {
      const agent = {
        id: `agent-${agents.length + 1}`,
        name: input.name,
        kind: 'specialist',
        headline: input.headline,
        capabilities: ['read'],
      };
      agents.push(agent);
      const room = {
        id: `room-${agent.id}`,
        title: input.name,
        kind: 'direct',
        agentId: agent.id,
        memberIds: [agent.id],
        unread: 0,
      };
      rooms.push(room);
      return { room };
    },
    updateSocialAgentProfile: async (input: {
      agentId: string;
      name: string;
      headline: string;
    }) => {
      const agent = agents.find((entry) => entry.id === input.agentId);
      if (agent) {
        agent.name = input.name;
        agent.headline = input.headline;
      }
      return agent;
    },
    chooseProjectWorkspace: async () => ({
      workspacePath: '/fixture/new-project',
      identity: { kind: 'fixture', path: '/fixture/new-project' },
    }),
    archiveSocialProject: async (projectId: string) => {
      const project = projects.find((entry) => entry.id === projectId);
      if (project) project.status = 'archived';
      return project;
    },
    createSocialProject: async (input: {
      title: string;
      teamId?: string | null;
      agentIds: string[];
    }) => {
      const project = {
        id: `project-${projects.length + 1}`,
        name: input.title,
        title: input.title,
        teamId: input.teamId ?? 'team-core',
        status: 'active',
        brief: input.title,
        summary: input.title,
      };
      projects.push(project);
      return project;
    },
    addTeamMember: async (teamId: string, agentId: string) => {
      const team = teams.find((entry) => entry.id === teamId);
      const agent = agents.find((entry) => entry.id === agentId);
      if (!team || !agent) return { ok: false };
      if (!team.members.some((member) => member.agentId === agentId)) {
        team.members.push({ agentId, name: agent.name, role: 'member' });
      }
      return { ok: true };
    },
    removeTeamMember: async (teamId: string, agentId: string) => {
      const team = teams.find((entry) => entry.id === teamId);
      if (!team) return { ok: false };
      team.members = team.members.filter(
        (member) => member.agentId !== agentId,
      );
      return { ok: true };
    },
    setTeamLead: async (teamId: string, agentId: string) => {
      const team = teams.find((entry) => entry.id === teamId);
      if (!team) return { ok: false };
      team.leadAgentId = agentId;
      for (const member of team.members) {
        member.role = member.agentId === agentId ? 'lead' : 'member';
      }
      return { ok: true };
    },
    createMeeting: async (input: { topic: string }) => {
      const meeting = {
        id: `meeting-${meetings.length + 1}`,
        roomId: `meeting-room-${meetings.length + 1}`,
        topic: input.topic,
        status: 'open',
        participants: [{ agentId: 'agent-lin' }],
      };
      meetings.push(meeting);
      return meeting;
    },
    getMeeting: async (id: string) =>
      meetings.find((entry) => entry.id === id) ?? null,
    joinMeeting: async (id: string, agentId: string) => {
      const meeting = meetings.find((entry) => entry.id === id);
      if (!meeting) return null;
      const participants = meeting.participants as Array<{ agentId: string }>;
      if (!participants.some((entry) => entry.agentId === agentId)) {
        participants.push({ agentId });
      }
      return meeting;
    },
    leaveMeeting: async (id: string, agentId: string) => {
      const meeting = meetings.find((entry) => entry.id === id);
      if (!meeting) return null;
      meeting.participants = (
        meeting.participants as Array<{ agentId: string }>
      ).filter((entry) => entry.agentId !== agentId);
      return meeting;
    },
    endMeeting: async (
      id: string,
      input?: { minutes?: string; decisions?: unknown[] },
    ) => {
      const meeting = meetings.find((entry) => entry.id === id);
      if (meeting) {
        meeting.status = 'ended';
        meeting.minutes = input?.minutes ?? '';
        meeting.decisions = input?.decisions ?? [];
      }
      return meeting;
    },
    listMarketplaceListings: async () => listingsFixture,
    listMarketplaceReviewQueue: async () => [],
    forkMarketplaceListing: async (listingId: string) => {
      const listing = listingsFixture.find((entry) => entry.id === listingId);
      if (listing) {
        const agent = {
          id: `agent-${agents.length + 1}`,
          name: listing.name,
          kind: 'specialist',
          headline: listing.headline,
          capabilities: ['read'],
        };
        agents.push(agent);
        rooms.push({
          id: `room-${agent.id}`,
          title: agent.name,
          kind: 'direct',
          agentId: agent.id,
          memberIds: [agent.id],
          unread: 0,
        });
      }
      return socialState();
    },
    configureProvider: async () => ({ providerConfigured: true }),
    refreshModels: async () => socialState(),
    configureWebSearch: async () => ({ webSearchConfigured: true }),
    clearWebSearch: async () => ({ webSearchConfigured: false }),
    getSettings: async () => ({
      notifications: true,
      workspaceRoot: 'C:/fixture/workspace',
      mcpServersEnabled: true,
      marketReview: 'user',
      diagnosticsVerbose: false,
    }),
    updateSettings: async (patch: Record<string, unknown>) => ({
      ...(await bridge.getSettings()),
      ...patch,
    }),
    searchScoped: async (query: string) =>
      query.trim()
        ? [
            { kind: 'room', id: 'room-noema', title: 'Noema' },
            { kind: 'matter', id: 'matter-1', title: '验收首页' },
          ]
        : [],
    getAgentCapabilities: async () => ({
      tools: ['read_file'],
      skills: ['frontend'],
    }),
    updateAgentCapabilities: async () => ({
      tools: ['read_file'],
      skills: ['frontend'],
    }),
    sendSocialMessage: async (input: {
      roomId: string;
      agentId: string;
      text: string;
    }) => {
      messages.push({
        id: `msg-${messages.length + 1}-user`,
        roomId: input.roomId,
        role: 'user',
        content: input.text,
        createdAt: new Date().toISOString(),
        traces: [],
      });
      emit({ type: 'chat-turn-started', roomId: input.roomId });
      setTimeout(() => reply(input.roomId, input.agentId), 50);
      return { ok: true };
    },
    respondChatApproval: async (approvalId: string, optionId: string) => {
      const index = approvals.findIndex(
        (approval) => approval.approvalId === approvalId,
      );
      if (index >= 0) approvals.splice(index, 1);
      emit({ type: 'chat-approval-resolved', approvalId, optionId });
      return { ok: true };
    },
    selectModel: async () => ({ ok: true }),
    selectHostMode: async () => ({ ok: true }),
    selectHostOption: async () => ({ ok: true }),
    onSocialEvent: (listener: Listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return bridge;
}
