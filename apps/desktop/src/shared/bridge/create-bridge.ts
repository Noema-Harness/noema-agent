import type {
  NoemaPersonalMemory,
  NoemaPersonalMemoryList,
  NoemaUserFollowupList,
  NoemaUserFollowup,
  NoemaModelStateEvent,
  NoemaProviderState,
  NoemaSocialEvent,
  NoemaSocialProjectSession,
  NoemaSocialSearchResult,
  NoemaSocialRoomState,
  NoemaSocialState,
  NoemaMarketplaceListing,
  NoemaSocialAgentAsset,
  NoemaSocialAgentAssetSummary,
  NoemaSocialAgentAssetRevision,
  NoemaProjectPlan,
  NoemaProjectPlanWrite,
  NoemaProjectPlanItemUpdate,
  NoemaProjectPlanPhaseUpdate,
  NoemaDiagnosticExecution,
  NoemaDiagnosticRuntimeInfo,
  NoemaDiagnosticTimeline,
  NoemaDiagnosticExportPreview,
  NoemaExecutionPermissions,
  NoemaWindowsRunnerCapability,
  NoemaLegacyHistoryCategory,
  NoemaLegacyHistoryCategoryInfo,
  NoemaLegacyHistoryPage,
  NoemaLegacyHistoryExportPreview,
  SocialConversationThread,
  SocialConversationBranch,
  SocialContinuityState,
} from '../contracts/noema-bridge.d.ts';
import type { NoemaBridge } from '../contracts/noema-bridge.d.ts';
import type { BridgeTransport } from './transport.ts';

export interface CreateBridgeOptions {
  /** Shown in settings; the host owns where it comes from. */
  appVersion: string;
  /** Desktop-only probe channels used by the social-work E2E harness. */
  includeSocialWorkRaceProbe?: boolean;
}

/**
 * Builds the renderer-facing bridge API over any transport.
 *
 * The desktop host binds an Electron transport; a remote or companion host can
 * bind the same channels to its own message transport. Nothing below may import
 * Electron or touch a process global.
 */
export function createBridge(
  transport: BridgeTransport,
  options: CreateBridgeOptions,
): NoemaBridge {
  // Channels whose payload types are not declared in NoemaBridge keep the
  // previous any typing; annotate them in the contract and here as they get
  // typed. Everything declared in NoemaBridge is still checked on return.
  const call = (channel: string, ...args: unknown[]): Promise<any> =>
    transport.invoke(channel, ...args);

  const bridge = {
    controlWindow: (
      action: 'minimize' | 'maximize' | 'close' | 'state',
    ): Promise<boolean> => call('noema:window-control', action),
    onWindowStateChanged: (listener: (maximized: boolean) => void) =>
      transport.on('noema:window-state', listener),
    appVersion: options.appVersion,
    getLegacyHistoryCategories: (): Promise<NoemaLegacyHistoryCategoryInfo[]> =>
      call('noema:legacy-history-categories'),
    getLegacyHistoryPage: (input: {
      category: NoemaLegacyHistoryCategory;
      cursor?: number | null;
      limit?: number;
    }): Promise<NoemaLegacyHistoryPage> =>
      call('noema:legacy-history-page', input),
    previewLegacyHistoryExport: (input: {
      categories: NoemaLegacyHistoryCategory[];
    }): Promise<NoemaLegacyHistoryExportPreview> =>
      call('noema:legacy-history-export-preview', input),
    saveLegacyHistoryExport: (
      previewId: string,
    ): Promise<{
      saved: boolean;
      canceled: boolean;
      errorCode: string | null;
    }> => call('noema:legacy-history-export-save', previewId),
    getSocialState: (): Promise<NoemaSocialState> => call('noema:social-state'),
    listMarketplaceListings: (options?: {
      status?: string;
      kind?: string | null;
      limit?: number;
    }): Promise<NoemaMarketplaceListing[]> =>
      call('noema:social-marketplace-list', options ?? {}),
    listMarketplaceReviewQueue: (): Promise<NoemaMarketplaceListing[]> =>
      call('noema:social-marketplace-queue'),
    forkMarketplaceListing: (
      listingId: string,
      options?: { name?: string | null },
    ): Promise<NoemaSocialRoomState> =>
      call('noema:social-marketplace-fork', listingId, options ?? {}),
    publishMemberToMarket: (
      agentId: string,
      options?: { name?: string | null },
    ): Promise<NoemaMarketplaceListing> =>
      call('noema:social-marketplace-publish', agentId, options ?? {}),
    reviewMarketplaceListing: (
      listingId: string,
      decision: { decision: 'approve' | 'reject'; note?: string | null },
    ): Promise<NoemaMarketplaceListing> =>
      call('noema:social-marketplace-review', listingId, decision),
    revokeMarketplaceListing: (
      listingId: string,
    ): Promise<NoemaMarketplaceListing> =>
      call('noema:social-marketplace-revoke', listingId),
    getExecutionPermissions: (): Promise<NoemaExecutionPermissions> =>
      call('noema:execution-permissions'),
    respondChatApproval: (
      approvalId: string,
      optionId: string | null,
    ): Promise<boolean> => call('noema:chat-approval', approvalId, optionId),
    setExecutionPermissions: (
      permissions: Partial<NoemaExecutionPermissions>,
    ): Promise<NoemaExecutionPermissions> =>
      call('noema:set-execution-permissions', permissions),
    getWindowsRunnerCapability: (): Promise<NoemaWindowsRunnerCapability> =>
      call('noema:windows-runner-capability'),
    setupWindowsRunner: (): Promise<{
      supported: boolean;
      canceled: boolean;
      reasonCode: string | null;
    }> => call('noema:setup-windows-runner'),
    onWindowsRunnerCapabilityChanged: (
      listener: (state: NoemaWindowsRunnerCapability) => void,
    ) => transport.on('noema:windows-runner-capability-changed', listener),
    getPersonalMemories: (): Promise<NoemaPersonalMemoryList> =>
      call('noema:personal-memories'),
    setPersonalMemoryEnabled: (enabled: boolean): Promise<boolean> =>
      call('noema:personal-memory-enabled', enabled),
    addPersonalMemory: (content: string): Promise<NoemaPersonalMemory> =>
      call('noema:add-personal-memory', content),
    updatePersonalMemory: (input: {
      id: string;
      content: string;
    }): Promise<NoemaPersonalMemory> =>
      call('noema:update-personal-memory', input),
    deletePersonalMemory: (id: string): Promise<boolean> =>
      call('noema:delete-personal-memory', id),
    getUserFollowups: (): Promise<NoemaUserFollowupList> =>
      call('noema:user-followups'),
    setUserFollowupsEnabled: (enabled: boolean): Promise<boolean> =>
      call('noema:user-followups-enabled', enabled),
    addUserFollowup: (input: {
      title: string;
      body: string;
      dueAt: string;
    }): Promise<NoemaUserFollowup> => call('noema:add-user-followup', input),
    updateUserFollowup: (input: {
      id: string;
      title: string;
      body: string;
      dueAt: string;
    }): Promise<NoemaUserFollowup> => call('noema:update-user-followup', input),
    cancelUserFollowup: (id: string): Promise<boolean> =>
      call('noema:cancel-user-followup', id),
    getSocialRoom: (
      roomId: string,
      options?: {
        limit?: number;
        beforeSequence?: number;
        afterSequence?: number;
        aroundMessageId?: string;
      },
    ): Promise<NoemaSocialRoomState> =>
      call('noema:social-room', roomId, options),
    searchSocialMessages: (query: string): Promise<NoemaSocialSearchResult[]> =>
      call('noema:social-search-messages', query),
    searchSocialRoomMessages: (
      roomId: string,
      query: string,
    ): Promise<NoemaSocialSearchResult[]> =>
      call('noema:social-search-room-messages', roomId, query),
    createSocialGroup: (input: { title: string; agentIds: string[] }) =>
      call('noema:social-create-group', input),
    chooseProjectWorkspace: () => call('noema:social-choose-project-workspace'),
    createSocialProject: (input: {
      title: string;
      brief: string;
      agentIds: string[];
      teamId?: string | null;
      originRoomId?: string;
      sourceMessageId?: string | null;
      workspacePath?: string | null;
      workspaceIdentity?: unknown;
    }) => call('noema:social-create-project', input),
    getSocialProjectSession: (projectId: string, agentId: string) =>
      call(
        'noema:social-project-session',
        projectId,
        agentId,
      ) as Promise<NoemaSocialProjectSession>,
    archiveSocialProject: (projectId: string) =>
      call('noema:social-archive-project', projectId),
    getSocialProjectPlan: (projectId: string) =>
      call('noema:social-project-plan', projectId),
    inspectSocialProjectPlanEvidence: (projectId: string, itemId: string) =>
      call('noema:social-project-plan-evidence', projectId, itemId),
    reopenSocialProjectPlanEvidence: (input: {
      projectId: string;
      itemId: string;
      expectedRevision: number;
    }): Promise<NoemaProjectPlan> =>
      call('noema:social-reopen-project-plan-evidence', input),
    replaceSocialProjectPlan: (input: NoemaProjectPlanWrite) =>
      call('noema:social-replace-project-plan', input),
    updateSocialProjectPlanItem: (input: NoemaProjectPlanItemUpdate) =>
      call('noema:social-update-project-plan-item', input),
    updateSocialProjectPlanPhase: (input: NoemaProjectPlanPhaseUpdate) =>
      call('noema:social-update-project-plan-phase', input),
    completeSocialProject: (projectId: string) =>
      call('noema:social-complete-project', projectId),
    restoreSocialProject: (projectId: string) =>
      call('noema:social-restore-project', projectId),
    retrySocialProjectGrowthMember: (batchId: string, agentId: string) =>
      call('noema:social-retry-project-growth-member', batchId, agentId),
    createSocialContinuationThread: (input: {
      sourceRoomId: string;
      sourceIds: string[];
      title: string;
    }) => call('noema:social-create-continuation-thread', input),
    setSocialContinuationThreadClosed: (roomId: string, closed: boolean) =>
      call('noema:social-set-continuation-thread-closed', roomId, closed),
    deleteSocialContinuationThread: (roomId: string) =>
      call('noema:social-delete-continuation-thread', roomId),
    createSocialAgent: (input: {
      name: string;
      headline: string;
      description: string;
      projectWork: boolean;
    }) => call('noema:social-create-agent', input),
    updateSocialAgentProfile: (input: {
      agentId: string;
      name: string;
      headline: string;
      description: string;
    }) => call('noema:social-update-agent-profile', input),
    setSocialAgentProjectWork: (agentId: string, enabled: boolean) =>
      call('noema:social-agent-project-work', agentId, enabled),
    setSocialAgentArchived: (agentId: string, archived: boolean) =>
      call('noema:social-agent-archive', agentId, archived),
    listSocialAgentAssets: (agentId: string) =>
      call('noema:social-agent-assets', agentId) as Promise<
        NoemaSocialAgentAssetSummary[]
      >,
    getSocialAgentAsset: (agentId: string, path: string) =>
      call(
        'noema:social-agent-asset',
        agentId,
        path,
      ) as Promise<NoemaSocialAgentAsset | null>,
    listSocialAgentAssetRevisions: (agentId: string, path: string) =>
      call('noema:social-agent-asset-history', agentId, path) as Promise<
        NoemaSocialAgentAssetRevision[]
      >,
    deleteSocialAgentAsset: (input: {
      agentId: string;
      path: string;
      expectedRevision: number;
    }) =>
      call(
        'noema:social-agent-asset-delete',
        input,
      ) as Promise<NoemaSocialAgentAssetRevision>,
    restoreSocialAgentAsset: (input: {
      agentId: string;
      path: string;
      revision: number;
      expectedRevision: number;
    }) =>
      call(
        'noema:social-agent-asset-restore',
        input,
      ) as Promise<NoemaSocialAgentAssetRevision>,
    resetSocialChat: () => call('noema:social-reset-chat') as Promise<boolean>,
    listSocialConversationThreads: (roomId: string) =>
      call('noema:social-conversation-threads', roomId) as Promise<
        SocialConversationThread[]
      >,
    getSocialContinuityState: (roomId: string) =>
      call(
        'noema:social-continuity-state',
        roomId,
      ) as Promise<SocialContinuityState>,
    listSocialContinuityBranches: (roomId: string) =>
      call('noema:social-continuity-branches', roomId) as Promise<
        SocialConversationBranch[]
      >,
    createSocialContinuityBranch: (input: {
      roomId?: string;
      fromTurnId?: string | null;
      title?: string | null;
    }) =>
      call(
        'noema:social-continuity-create-branch',
        input,
      ) as Promise<SocialConversationBranch>,
    switchSocialContinuityBranch: (input: {
      roomId?: string;
      branchId: string;
      expectedVersion?: number | null;
    }) =>
      call(
        'noema:social-continuity-switch-branch',
        input,
      ) as Promise<SocialContinuityState>,
    createSocialContinuityEditBranch: (input: {
      roomId?: string;
      messageId: string;
      title?: string | null;
    }) =>
      call(
        'noema:social-continuity-edit-branch',
        input,
      ) as Promise<SocialContinuityState>,
    rewindSocialMessage: (roomId: string, messageId: string) =>
      call('noema:social-rewind-message', roomId, messageId) as Promise<{
        removed: number;
      }>,
    editSocialAssistantMessage: (
      roomId: string,
      messageId: string,
      content: string,
    ) =>
      call(
        'noema:social-edit-assistant-message',
        roomId,
        messageId,
        content,
      ) as Promise<{
        updated: number;
      }>,
    latestSocialArchive: (roomId: string) =>
      call('noema:social-latest-archive', roomId) as Promise<{
        id: string;
        reason: string;
        createdAt: string;
      } | null>,
    restoreSocialArchive: (archiveId: string) =>
      call('noema:social-restore-archive', archiveId) as Promise<{
        roomId: string;
        messages: number;
        turns: number;
        archiveId: string;
      }>,
    sendSocialMessage: (input: {
      roomId: string;
      agentId: string;
      text: string;
      replyToMessageId?: string | null;
      reviewRequestId?: string | null;
    }) => call('noema:social-send', input),
    forwardSocialMessages: (input: {
      targetRoomId: string;
      sourceRoomId: string;
      sourceIds: string[];
    }) => call('noema:social-forward', input),
    stopSocialReply: (messageId: string) =>
      call('noema:social-stop', messageId),
    retrySocialReply: (messageId: string) =>
      call('noema:social-retry', messageId),
    stopSocialWorkTask: (taskId: string) =>
      call('noema:social-work-stop', taskId),
    resumeSocialWorkTask: (taskId: string) =>
      call('noema:social-work-resume', taskId),
    continueSocialWorkTask: (taskId: string) =>
      call('noema:social-work-continue', taskId),
    getSocialWorkUsage: (taskId: string) =>
      call('noema:social-work-usage', taskId),
    getSocialWorkStepDetail: (taskId: string, stepId: string) =>
      call('noema:social-work-step-detail', taskId, stepId),
    getSocialWorkTouchedFiles: (taskId: string) =>
      call('noema:social-work-touched-files', taskId),
    exportWorkTicket: (taskId: string) =>
      call('noema:social-work-export', taskId),
    exportConversation: (roomId: string) => call('noema:social-export', roomId),
    reviewSocialWorkFileChange: (input: {
      taskId: string;
      changeId: string;
      action: 'keep' | 'revert';
    }) => call('noema:social-work-file-change', input),
    reviewSocialWorkGitState: (taskId: string) =>
      call('noema:social-work-git-review', taskId),
    setSocialWorkCaseEligible: (taskId: string, eligible: boolean) =>
      call('noema:social-work-case-eligible', taskId, eligible),
    withdrawSocialPracticeCandidate: (taskId: string) =>
      call('noema:social-practice-withdraw', taskId),
    listWorkspaceFiles: (input: {
      workspacePath: string;
      relativePath?: string;
    }) => call('noema:workspace-files', input),
    readWorkspaceFile: (input: {
      workspacePath: string;
      relativePath: string;
    }) => call('noema:workspace-file', input),
    searchWorkspaceFiles: (input: { workspacePath: string; query: string }) =>
      call('noema:workspace-search', input),
    readWorkspaceImage: (input: {
      workspacePath: string;
      relativePath: string;
    }) => call('noema:workspace-image', input),
    openWorkspaceFolder: (input: { workspacePath: string }) =>
      call('noema:workspace-open-folder', input),
    createMeeting: (input: unknown) => call('noema:meeting-create', input),
    joinMeeting: (id: string, agentId: string) =>
      call('noema:meeting-join', id, agentId),
    leaveMeeting: (id: string, agentId: string) =>
      call('noema:meeting-leave', id, agentId),
    endMeeting: (id: string, payload: unknown) =>
      call('noema:meeting-end', id, payload),
    listMeetings: (query?: unknown) => call('noema:meeting-list', query),
    getMeeting: (id: string) => call('noema:meeting-get', id),
    getAgentCapabilities: (id: string) =>
      call('noema:agent-capabilities-get', id),
    updateAgentCapabilities: (id: string, patch: unknown) =>
      call('noema:agent-capabilities-set', id, patch),
    getSettings: () => call('noema:settings-get'),
    updateSettings: (patch: unknown) => call('noema:settings-set', patch),
    searchScoped: (query: string, scopes?: string[]) =>
      call('noema:search-scoped', query, scopes),
    getMarketplaceListing: (id: string) => call('noema:market-listing-get', id),
    listTeams: () => call('noema:team-list'),
    createTeam: (input: unknown) => call('noema:team-create', input),
    updateTeam: (id: string, patch: unknown) =>
      call('noema:team-update', id, patch),
    setTeamLead: (id: string, agentId: string) =>
      call('noema:team-lead', id, agentId),
    listMcpServers: (options?: { enabledOnly?: boolean }) =>
      call('noema:mcp-servers-list', options),
    upsertMcpServer: (input: unknown) => call('noema:mcp-server-upsert', input),
    setMcpServerEnabled: (serverId: string, enabled: boolean) =>
      call('noema:mcp-server-enabled', serverId, enabled),
    deleteMcpServer: (serverId: string) =>
      call('noema:mcp-server-delete', serverId),
    addTeamMember: (id: string, agentId: string, role?: string) =>
      call('noema:team-member-add', id, agentId, role),
    removeTeamMember: (id: string, agentId: string) =>
      call('noema:team-member-remove', id, agentId),
    markRoomRead: (roomId: string) => call('noema:room-read', roomId),
    listUnreadCounts: () => call('noema:unread-counts'),
    getApprovalPolicy: () => call('noema:approval-policy-get'),
    setApprovalPolicy: (policy: unknown) =>
      call('noema:approval-policy-set', policy),
    listMatters: (query?: unknown) => call('noema:matters-list', query),
    getMatter: (id: string) => call('noema:matter-get', id),
    getMatterDetail: (id: string) => call('noema:matter-detail', id),
    appendMatterMessage: (id: string, input: unknown) =>
      call('noema:matter-message-add', id, input),
    listMatterMessages: (id: string) => call('noema:matter-message-list', id),
    acceptMatter: (id: string) => call('noema:matter-accept', id),
    rollbackMatter: (id: string, reason?: string) =>
      call('noema:matter-rollback', id, reason),
    reviewMatter: (id: string, decision: unknown) =>
      call('noema:matter-review', id, decision),
    selectHostMode: (id: string) => call('noema:host-mode', id),
    selectHostOption: (id: string, value: string | null) =>
      call('noema:host-option', id, value),
    refreshModels: (): Promise<NoemaProviderState> =>
      call('noema:refresh-models'),
    configureProvider: (configuration: {
      baseUrl: string;
      apiKey: string;
    }): Promise<Partial<NoemaProviderState>> =>
      call('noema:configure-provider', configuration),
    configureWebSearch: (configuration: { apiKey: string }) =>
      call('noema:configure-web-search', configuration),
    clearWebSearch: () => call('noema:clear-web-search'),
    selectModel: (model: string) => call('noema:select-model', model),
    getDiagnosticsRecent: (
      limit = 20,
    ): Promise<{
      available: boolean;
      executions: NoemaDiagnosticExecution[];
      diagnostics: Record<string, unknown>;
      runtime: NoemaDiagnosticRuntimeInfo | null;
    }> => call('noema:diagnostics-recent', limit),
    getDiagnosticsDatabaseHealth: (): Promise<
      'healthy' | 'problem' | 'unavailable'
    > => call('noema:diagnostics-database-health'),
    openUserDataDirectory: (): Promise<{
      opened: boolean;
      errorCode: string | null;
    }> => call('noema:open-user-data-directory'),
    getDiagnosticsTimeline: (input: {
      executionId?: string | null;
      taskId?: string | null;
      limit?: number;
    }): Promise<NoemaDiagnosticTimeline> =>
      call('noema:diagnostics-timeline', input),
    previewDiagnosticsExport: (input: {
      executionId?: string | null;
      taskId?: string | null;
      includeTestContext?: boolean;
    }): Promise<NoemaDiagnosticExportPreview> =>
      call('noema:diagnostics-export-preview', input),
    saveDiagnosticsExport: (
      previewId: string,
    ): Promise<{
      saved: boolean;
      canceled?: boolean;
      fileName?: string;
      errorCode?: string;
    }> => call('noema:diagnostics-export-save', previewId),
    onModelStateChanged: (listener: (event: NoemaModelStateEvent) => void) =>
      transport.on('noema:model-state-event', listener),
    onSocialEvent: (listener: (event: NoemaSocialEvent) => void) =>
      transport.on('noema:social-event', listener),
    markSocialChatReady: (): Promise<boolean> =>
      call('noema:mark-social-chat-ready'),
  };

  const socialWorkRaceProbeBridge = options.includeSocialWorkRaceProbe
    ? {
        testArmSocialWorkReverseSnapshot: (
          roomId: string,
          taskId: string,
        ): Promise<boolean> =>
          call('noema:test-arm-social-work-reverse-snapshot', roomId, taskId),
        testGetSocialWorkReverseSnapshotStatus: (): Promise<{
          firstRequested: boolean;
          firstReturned: boolean;
          secondReturned: boolean;
        }> => call('noema:test-social-work-reverse-snapshot-status'),
      }
    : {};

  return { ...bridge, ...socialWorkRaceProbeBridge };
}
