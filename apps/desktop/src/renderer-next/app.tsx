import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Conversation } from './conversation';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  ListRow,
  LoadingState,
  NavItem,
  Select,
  Avatar,
  Dialog,
  Icon,
  TextInput,
  Textarea,
} from './primitives';
import './tokens.css';
import './app.css';

type Agent = {
  id: string;
  name: string;
  kind: 'core' | 'specialist';
  headline: string;
  archivedAt: string | null;
};

type Room = {
  id: string;
  kind: 'direct' | 'group';
  title: string;
  memberIds: string[];
  updatedAt: string;
};

type Team = {
  id: string;
  title: string;
  status: string;
  members: Array<{ agentId: string; role: 'lead' | 'member'; name: string }>;
};

type Project = {
  id: string;
  title: string;
  brief: string;
  status: string;
  teamId?: string | null;
};

type SocialState = {
  agents: Agent[];
  rooms: Room[];
  teams?: Team[];
  projects?: Project[];
  models?: Array<{ name: string; label: string; group?: string }>;
  selectedModel?: string | null;
  hostModes?: {
    currentModeId: string;
    available: Array<{ id: string; name: string }>;
  } | null;
  hostOptions?: Array<{
    id: string;
    name: string;
    currentValue: string | boolean | null;
    choices: Array<{ value: string; label: string }>;
  }>;
  connected?: boolean;
  error?: string | null;
  providerConfigured?: boolean;
  providerBaseUrl?: string;
  providerName?: string;
  webSearchConfigured?: boolean;
};

type Approval = {
  approvalId: string;
  roomId: string;
  title: string;
  options: Array<{ id: string; label: string; kind: string }>;
};

type View = 'chat' | 'teams' | 'market' | 'settings';

const STATUS_LABELS: Record<string, string> = {
  open: '进行中',
  review: '待验收',
  done: '已完成',
  rolled_back: '已回滚',
  active: '进行中',
  archived: '已归档',
  pending: '待审核',
  approved: '已通过',
  rejected: '已拒绝',
  revoked: '已撤回',
  ended: '已结束',
};

function statusLabel(value: unknown) {
  const key = String(value ?? '');
  return STATUS_LABELS[key] ?? (key || '—');
}

function App() {
  const [state, setState] = useState<SocialState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('chat');
  const [selectedId, setSelectedId] = useState<string>('room-noema');
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [matters, setMatters] = useState<Array<Record<string, unknown>>>([]);
  const [matterDetail, setMatterDetail] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [agentCaps, setAgentCaps] = useState<Record<string, unknown> | null>(
    null,
  );
  const [meetings, setMeetings] = useState<Array<Record<string, unknown>>>([]);
  const [meetingTopic, setMeetingTopic] = useState('');
  const [matterDraft, setMatterDraft] = useState('');
  const [teamName, setTeamName] = useState('');
  const [teamFormOpen, setTeamFormOpen] = useState(false);
  const [projectFormOpen, setProjectFormOpen] = useState(false);
  const [meetingFormOpen, setMeetingFormOpen] = useState(false);
  const [workspaceDraft, setWorkspaceDraft] = useState('');
  const [mcpServers, setMcpServers] = useState<Array<Record<string, unknown>>>(
    [],
  );
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [meetingDetail, setMeetingDetail] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [meetingAgentPick, setMeetingAgentPick] = useState('');
  const [diffKey, setDiffKey] = useState('');
  const [providerBase, setProviderBase] = useState('');
  const [providerKey, setProviderKey] = useState('');
  const [providerMessage, setProviderMessage] = useState('');
  const [searchKey, setSearchKey] = useState('');
  const [searchMessage, setSearchMessage] = useState('');
  const [capsTools, setCapsTools] = useState('');
  const [capsSkills, setCapsSkills] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [agentHeadline, setAgentHeadline] = useState('');
  const [agentDescription, setAgentDescription] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileHeadline, setProfileHeadline] = useState('');
  const [profileDescription, setProfileDescription] = useState('');
  const [projectWorkspace, setProjectWorkspace] = useState<{
    workspacePath: string;
    identity: unknown;
  } | null>(null);
  const [teamMemberPick, setTeamMemberPick] = useState('');
  const [endingMeeting, setEndingMeeting] = useState('');
  const [meetingMinutes, setMeetingMinutes] = useState('');
  const [meetingDecisions, setMeetingDecisions] = useState('');
  const [listings, setListings] = useState<Array<Record<string, unknown>>>([]);
  const [reviewQueue, setReviewQueue] = useState<
    Array<Record<string, unknown>>
  >([]);
  const [settings, setSettings] = useState<Record<string, unknown> | null>(
    null,
  );
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    Array<Record<string, unknown>>
  >([]);

  useEffect(() => {
    const bridge = window.noema;
    if (!bridge?.getSocialState) {
      setError('桥不可用：这个页面需要 Noema 桌面端加载。');
      return;
    }
    let cancelled = false;
    const load = async () => {
      setRefreshing(true);
      try {
        const next = (await bridge.getSocialState()) as SocialState;
        if (cancelled) return;
        setState(next);
        const counts = (await bridge.listUnreadCounts()) ?? [];
        if (!cancelled) {
          setUnread(
            Object.fromEntries(counts.map((row) => [row.roomId, row.count])),
          );
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    };
    void load();
    const off = window.noema?.onSocialEvent?.((event) => {
      if (event.type === 'chat-approval') {
        setApprovals((current) => [
          ...current.filter((item) => item.approvalId !== event.approvalId),
          {
            approvalId: event.approvalId,
            roomId: event.roomId,
            title: event.title,
            options: event.options,
          },
        ]);
      }
      if (event.type === 'chat-approval-resolved') {
        setApprovals((current) =>
          current.filter((item) => item.approvalId !== event.approvalId),
        );
      }
    });
    const timer = setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      off?.();
      clearInterval(timer);
    };
  }, []);

  const offline =
    Boolean(error) &&
    /(fetch|econn|network|offline|网络|连接失败)/iu.test(error ?? '');
  const denied =
    Boolean(error) && /(permission|denied|权限|拒绝)/iu.test(error ?? '');

  const selectedTeam =
    view === 'teams' && selectedId.startsWith('team-')
      ? ((state?.teams ?? []).find((team) => team.id === selectedId) ?? null)
      : null;
  const teamProjects = selectedTeam
    ? (state?.projects ?? []).filter(
        (project) => project.teamId === selectedTeam.id,
      )
    : [];

  const selectedProject =
    view === 'teams' && state?.projects
      ? (state.projects.find((project) => project.id === selectedId) ?? null)
      : null;

  useEffect(() => {
    if (!selectedProject) {
      setMatters([]);
      return;
    }
    let cancelled = false;
    void window.noema
      .listMatters({ scope: 'project', scopeId: selectedProject.id })
      .then((rows) => {
        if (!cancelled) setMatters(rows as Array<Record<string, unknown>>);
      })
      .catch(() => {
        if (!cancelled) setMatters([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProject]);

  useEffect(() => {
    if (!selectedId.startsWith('matter-')) {
      setMatterDetail(null);
      return;
    }
    let cancelled = false;
    void window.noema
      .getMatterDetail(selectedId)
      .then((detail) => {
        if (!cancelled) setMatterDetail(detail as Record<string, unknown>);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const selectedListing =
    view === 'market'
      ? ((listings.find((listing) => String(listing.id) === selectedId) ??
          null) as Record<string, unknown> | null)
      : null;

  const agentId = selectedId.startsWith('agent:') ? selectedId.slice(6) : null;
  useEffect(() => {
    if (!agentId) {
      setAgentCaps(null);
      return;
    }
    let cancelled = false;
    void window.noema
      .getAgentCapabilities(agentId)
      .then((caps) => {
        if (!cancelled) setAgentCaps(caps as Record<string, unknown>);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  const savePermission = (type: string, mode: string) => {
    if (!agentId || !agentCaps) return;
    const permissions = {
      ...((agentCaps.permissions as Record<string, string> | undefined) ?? {}),
      [type]: mode,
    };
    void window.noema
      .updateAgentCapabilities(agentId, { permissions })
      .then((next) => setAgentCaps(next as Record<string, unknown>));
  };

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      void window.noema
        .listMeetings({ status: 'open' })
        .then((rows) => {
          if (!cancelled) setMeetings(rows as Array<Record<string, unknown>>);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const createMeeting = () => {
    if (!selectedTeam || !meetingTopic.trim()) return;
    const lead =
      selectedTeam.members.find((member) => member.role === 'lead')?.agentId ??
      selectedTeam.members[0]?.agentId;
    if (!lead) return;
    void window.noema
      .createMeeting({
        topic: meetingTopic.trim(),
        convenerAgentId: lead,
        participantAgentIds: selectedTeam.members.map(
          (member) => member.agentId,
        ),
      })
      .then(() => {
        setMeetingTopic('');
        setMeetingFormOpen(false);
        return window.noema.listMeetings({ status: 'open' });
      })
      .then((rows) => setMeetings(rows as Array<Record<string, unknown>>));
  };

  useEffect(() => {
    if (view !== 'market') return;
    let cancelled = false;
    void window.noema
      .listMarketplaceListings({ status: 'approved', limit: 50 })
      .then((rows) => {
        if (!cancelled)
          setListings(rows as unknown as Array<Record<string, unknown>>);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [view]);

  useEffect(() => {
    if (!agentCaps) return;
    setCapsTools(((agentCaps.tools as string[]) ?? []).join(', '));
    setCapsSkills(((agentCaps.skills as string[]) ?? []).join(', '));
  }, [agentCaps]);

  useEffect(() => {
    if (!agentId || !state) return;
    const agent = state.agents.find((candidate) => candidate.id === agentId);
    if (!agent) return;
    setProfileName(agent.name ?? '');
    setProfileHeadline(agent.headline ?? '');
    setProfileDescription(
      (agent as unknown as { description?: string }).description ?? '',
    );
  }, [agentId, state]);

  useEffect(() => {
    if (view !== 'market' || !listings.length) return;
    if (listings.some((listing) => String(listing.id) === selectedId)) return;
    setSelectedId(String(listings[0]?.id ?? ''));
  }, [view, listings, selectedId]);

  useEffect(() => {
    if (view !== 'settings' || !state) return;
    if (!providerBase && state.providerBaseUrl) {
      setProviderBase(state.providerBaseUrl);
    }
  }, [view, state, providerBase]);

  useEffect(() => {
    if (view !== 'settings') return;
    let cancelled = false;
    void window.noema.getSettings().then((next) => {
      if (!cancelled) setSettings(next);
    });
    void window.noema
      .listMcpServers()
      .then((rows) => {
        if (!cancelled) {
          setMcpServers(rows as Array<Record<string, unknown>>);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [view]);

  const refreshState = () =>
    void window.noema.getSocialState().then((next) => {
      setState(next as SocialState);
    });

  const conversations = state
    ? [
        { id: 'room-noema', title: 'Noema', meta: '常驻' },
        ...state.agents
          .filter((agent) => agent.kind === 'specialist' && !agent.archivedAt)
          .map((agent) => {
            const room = state.rooms.find(
              (candidate) =>
                candidate.kind === 'direct' &&
                candidate.memberIds.includes(agent.id),
            );
            return {
              id: room?.id ?? 'room-noema',
              title: agent.name,
              meta: agent.headline || '成员',
            };
          }),
      ]
    : [];

  return (
    <div className="n-shell" data-view={view}>
      <aside className="n-rail">
        <div className="n-brand">Noema</div>
        <nav className="n-nav">
          <NavItem
            icon={<Icon name="chat" />}
            active={view === 'chat'}
            onClick={() => {
              setSelectedId('room-noema');
              setView('chat');
            }}
          >
            对话
          </NavItem>
          <NavItem
            icon={<Icon name="team" />}
            active={view === 'teams'}
            onClick={() => setView('teams')}
          >
            团队
          </NavItem>
          <NavItem
            icon={<Icon name="market" />}
            active={view === 'market'}
            onClick={() => setView('market')}
          >
            市场
          </NavItem>
          <NavItem
            icon={<Icon name="settings" />}
            active={view === 'settings'}
            onClick={() => setView('settings')}
          >
            设置
          </NavItem>
        </nav>
        <div className="n-rail-footer">
          {state
            ? state.connected === false
              ? '未连接'
              : '已连接'
            : error
              ? '连接失败'
              : '连接中'}
        </div>
      </aside>

      <section className="n-list-pane">
        <div className="n-search">
          <TextInput
            value={query}
            placeholder="搜索对话、事项、会议"
            onChange={setQuery}
          />
          <Button
            onClick={() => {
              if (!query.trim()) return;
              void window.noema
                .searchScoped(query.trim())
                .then((rows) =>
                  setSearchResults(rows as Array<Record<string, unknown>>),
                );
            }}
          >
            搜索
          </Button>
        </div>
        {searchResults.length ? (
          <div className="n-list">
            {searchResults.map((hit, index) => (
              <ListRow
                key={`${String(hit.kind)}-${String(hit.id)}-${index}`}
                title={String(hit.title ?? hit.id ?? '')}
                meta={String(hit.kind ?? '')}
                onClick={() => {
                  if (hit.kind === 'matter') {
                    setSelectedId(String(hit.id));
                  }
                  if (hit.kind === 'room') {
                    setSelectedId(String(hit.id));
                    setView('chat');
                  }
                  setQuery('');
                  setSearchResults([]);
                }}
              />
            ))}
          </div>
        ) : null}
        {view === 'chat' ? (
          <>
            <header className="n-pane-header">
              对话
              {refreshing && state ? (
                <span className="n-syncing">同步中…</span>
              ) : null}
            </header>
            {!state && !error ? <LoadingState /> : null}
            {error ? (
              <ErrorState
                text={error}
                action={
                  <Button onClick={() => window.location.reload()}>重试</Button>
                }
              />
            ) : null}
            {state ? (
              <div className="n-list">
                {conversations.map((item) => {
                  const count = unread[item.id] ?? 0;
                  return (
                    <ListRow
                      key={item.id}
                      title={item.title}
                      meta={
                        meetings.some(
                          (meeting) =>
                            Array.isArray(meeting.participants) &&
                            (meeting.participants as string[]).includes(
                              item.title === 'Noema'
                                ? 'noema'
                                : (state.agents.find(
                                    (agent) => agent.name === item.title,
                                  )?.id ?? ''),
                            ),
                        )
                          ? '会议中'
                          : count > 0
                            ? `${count} 未读`
                            : item.meta
                      }
                      onClick={() => {
                        setSelectedId(item.id);
                        void window.noema
                          .markRoomRead(item.id)
                          .then(() => window.noema.getSocialState())
                          .then((next) => setState(next as SocialState));
                      }}
                    />
                  );
                })}
                {conversations.length <= 1 ? (
                  <p className="n-list-hint">
                    还没有成员。去市场招入，或新建一位伙伴。
                  </p>
                ) : null}
                <div className="n-row">
                  <Button onClick={() => setCreatingAgent(true)}>
                    <Icon name="plus" size={16} />
                    新建伙伴
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {view === 'teams' ? (
          <>
            <header className="n-pane-header">
              <span>团队</span>
              <Button onClick={() => setTeamFormOpen((open) => !open)}>
                <Icon name="plus" size={15} />
                新建
              </Button>
            </header>
            {teamFormOpen ? (
              <div className="n-search">
                <TextInput
                  value={teamName}
                  placeholder="新团队名称"
                  onChange={setTeamName}
                />
                <Button
                  variant="primary"
                  disabled={!teamName.trim() || !state?.agents.length}
                  onClick={() => {
                    const lead =
                      state?.agents.find(
                        (agent) => agent.kind === 'specialist',
                      ) ?? state?.agents[0];
                    if (!lead) return;
                    void window.noema
                      .createTeam({
                        title: teamName.trim(),
                        leadAgentId: lead.id,
                      })
                      .then((created) => {
                        setSelectedId(
                          String((created as { id?: string }).id ?? ''),
                        );
                        setTeamFormOpen(false);
                        return window.noema.getSocialState();
                      })
                      .then((next) => {
                        setTeamName('');
                        setState(next as SocialState);
                      });
                  }}
                >
                  创建
                </Button>
              </div>
            ) : null}
            {state?.teams?.length ? (
              <div className="n-list">
                {state.teams.map((team) => (
                  <ListRow
                    key={team.id}
                    title={team.title}
                    meta={`${team.members.length} 位成员`}
                    onClick={() => setSelectedId(team.id)}
                  />
                ))}
              </div>
            ) : (
              <EmptyState text="还没有团队。团队常驻，可以持有多个项目。" />
            )}
          </>
        ) : null}

        {view === 'market' ? (
          <>
            <header className="n-pane-header">市场</header>
            {listings.length ? (
              <div className="n-list">
                {listings.map((listing) => (
                  <ListRow
                    key={String(listing.id)}
                    title={String(listing.name ?? listing.id)}
                    meta={String(listing.headline ?? '')}
                    onClick={() => setSelectedId(String(listing.id))}
                  />
                ))}
              </div>
            ) : (
              <EmptyState text="市场里还没有已通过的条目。" />
            )}
          </>
        ) : null}

        {view === 'settings' ? (
          <>
            <header className="n-pane-header">设置</header>
            <p className="n-list-hint">
              应用级偏好。模型、权限与工具由宿主和每个 Agent 的个人空间承载。
            </p>
          </>
        ) : null}
      </section>

      <main className="n-main">
        {!state ? (
          error ? (
            <ErrorState
              text={error}
              action={
                <Button onClick={() => window.location.reload()}>重试</Button>
              }
            />
          ) : (
            <LoadingState />
          )
        ) : view === 'chat' ? (
          <>
            {state.connected === false ? (
              <div className="n-banner" role="status">
                执行器未就绪：模型与权限由宿主接管，连上后才能开始对话。
              </div>
            ) : null}
            {offline ? (
              <div className="n-banner" role="status">
                离线：读不到执行器状态。显示的是本地已有记录。
              </div>
            ) : null}
            {denied ? (
              <div className="n-banner" role="status">
                没有权限读取执行器状态；请检查宿主授权。
              </div>
            ) : null}
            <Conversation
              roomId={selectedId}
              provider={state}
              approvals={approvals.filter(
                (approval) => approval.roomId === selectedId,
              )}
              onApproval={(approvalId, optionId) => {
                void window.noema.respondChatApproval(approvalId, optionId);
              }}
              onProviderChange={() => {}}
            />
          </>
        ) : view === 'market' ? (
          <div className="n-team-view">
            <header className="n-team-header">
              <strong>
                {selectedListing
                  ? String(selectedListing.name ?? selectedListing.id)
                  : '市场'}
              </strong>
              <small>
                {selectedListing
                  ? String(selectedListing.headline ?? '')
                  : '选一个条目看详情'}
              </small>
            </header>
            {selectedListing ? (
              <>
                <p className="n-muted">
                  {String(selectedListing.description ?? '')}
                </p>
                <div className="n-row">
                  <Button
                    variant="primary"
                    onClick={() => {
                      void window.noema
                        .forkMarketplaceListing(String(selectedListing.id))
                        .then(() => window.noema.getSocialState())
                        .then((next) => {
                          setState(next as SocialState);
                          return window.noema.listMarketplaceReviewQueue();
                        })
                        .then((queue) =>
                          setReviewQueue(
                            queue as unknown as Array<Record<string, unknown>>,
                          ),
                        );
                    }}
                  >
                    招入
                  </Button>
                </div>
              </>
            ) : null}
            <section>
              <h3>发布成员</h3>
              <div className="n-list">
                {(state?.agents ?? [])
                  .filter((agent) => agent.kind === 'specialist')
                  .map((agent) => (
                    <div className="n-list-row" key={agent.id}>
                      <Avatar name={agent.name} />
                      <span className="n-list-body">
                        <span className="n-list-title">{agent.name}</span>
                      </span>
                      <Button
                        onClick={() => {
                          void window.noema
                            .publishMemberToMarket(agent.id)
                            .then(() =>
                              window.noema.listMarketplaceReviewQueue(),
                            )
                            .then((queue) =>
                              setReviewQueue(
                                queue as unknown as Array<
                                  Record<string, unknown>
                                >,
                              ),
                            );
                        }}
                      >
                        分享到市场
                      </Button>
                    </div>
                  ))}
              </div>
            </section>
            <section>
              <h3>待审核</h3>
              {reviewQueue.length ? (
                <div className="n-list">
                  {reviewQueue.map((listing) => (
                    <div className="n-list-row" key={String(listing.id)}>
                      <Avatar name={String(listing.name ?? listing.id)} />
                      <span className="n-list-body">
                        <span className="n-list-title">
                          {String(listing.name ?? listing.id)}
                        </span>
                        <span className="n-list-meta">
                          {String(listing.headline ?? '')}
                        </span>
                      </span>
                      <span className="n-row">
                        <Button
                          variant="primary"
                          onClick={() => {
                            void window.noema
                              .reviewMarketplaceListing(String(listing.id), {
                                decision: 'approve',
                              })
                              .then(() =>
                                Promise.all([
                                  window.noema.listMarketplaceListings({
                                    status: 'approved',
                                    limit: 50,
                                  }),
                                  window.noema.listMarketplaceReviewQueue(),
                                ]),
                              )
                              .then(([approved, queue]) => {
                                setListings(
                                  approved as unknown as Array<
                                    Record<string, unknown>
                                  >,
                                );
                                setReviewQueue(
                                  queue as unknown as Array<
                                    Record<string, unknown>
                                  >,
                                );
                              });
                          }}
                        >
                          通过
                        </Button>
                        <Button
                          variant="danger"
                          onClick={() => {
                            void window.noema
                              .reviewMarketplaceListing(String(listing.id), {
                                decision: 'reject',
                                note: '未通过界面审核',
                              })
                              .then(() =>
                                window.noema.listMarketplaceReviewQueue(),
                              )
                              .then((queue) =>
                                setReviewQueue(
                                  queue as unknown as Array<
                                    Record<string, unknown>
                                  >,
                                ),
                              );
                          }}
                        >
                          拒绝
                        </Button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="n-muted">没有待审核的条目。</p>
              )}
            </section>
          </div>
        ) : view === 'settings' ? (
          <div className="n-team-view">
            <header className="n-team-header">
              <strong>设置</strong>
              <small>应用自己的偏好</small>
            </header>
            <section>
              <h3>模型服务</h3>
              <p className="n-muted">
                当前：{String(state?.providerName ?? '未连接')} · 模型{' '}
                {state?.selectedModel ?? '未选择'}
              </p>
              <Field label="Base URL">
                <TextInput
                  value={providerBase}
                  type="url"
                  placeholder="https://api.example.com/v1"
                  onChange={setProviderBase}
                />
              </Field>
              <Field label="API Key">
                <TextInput
                  value={providerKey}
                  type="password"
                  placeholder="sk-…"
                  onChange={setProviderKey}
                />
              </Field>
              <div className="n-row">
                <Button
                  variant="primary"
                  disabled={!providerBase.trim() || !providerKey.trim()}
                  onClick={() => {
                    void window.noema
                      .configureProvider({
                        baseUrl: providerBase.trim(),
                        apiKey: providerKey.trim(),
                      })
                      .then(() => window.noema.refreshModels())
                      .then(() => window.noema.getSocialState())
                      .then((next) => {
                        setState(next as SocialState);
                        setProviderMessage(
                          (next as SocialState).providerConfigured
                            ? '已连接'
                            : '还没有可用模型',
                        );
                      })
                      .catch((error) => {
                        setProviderMessage(
                          error instanceof Error
                            ? error.message
                            : String(error),
                        );
                      });
                  }}
                >
                  连接模型
                </Button>
                {providerMessage ? (
                  <small className="n-muted">{providerMessage}</small>
                ) : null}
              </div>
            </section>
            <section>
              <h3>联网搜索</h3>
              <p className="n-muted">
                当前：{state?.webSearchConfigured ? '已配置' : '未配置'}
              </p>
              <Field label="搜索 API Key">
                <TextInput
                  value={searchKey}
                  type="password"
                  placeholder="搜索服务密钥"
                  onChange={setSearchKey}
                />
              </Field>
              <div className="n-row">
                <Button
                  variant="primary"
                  disabled={!searchKey.trim()}
                  onClick={() => {
                    void window.noema
                      .configureWebSearch({ apiKey: searchKey.trim() })
                      .then((result) => {
                        setSearchMessage(
                          result.webSearchConfigured ? '已保存' : '仍未配置',
                        );
                        setSearchKey('');
                        return window.noema.getSocialState();
                      })
                      .then((next) => setState(next as SocialState))
                      .catch((error) => {
                        setSearchMessage(
                          error instanceof Error
                            ? error.message
                            : String(error),
                        );
                      });
                  }}
                >
                  保存密钥
                </Button>
                <Button
                  onClick={() => {
                    void window.noema
                      .clearWebSearch()
                      .then(() => window.noema.getSocialState())
                      .then((next) => {
                        setState(next as SocialState);
                        setSearchMessage('已清除');
                      });
                  }}
                >
                  清除
                </Button>
                {searchMessage ? (
                  <small className="n-muted">{searchMessage}</small>
                ) : null}
              </div>
            </section>
            {settings ? (
              <>
                <section>
                  <h3>应用</h3>
                  <Field label="通知">
                    <Select
                      ariaLabel="通知"
                      value={settings.notifications ? 'on' : 'off'}
                      options={[
                        { value: 'on', label: '开' },
                        { value: 'off', label: '关' },
                      ]}
                      onChange={(value) => {
                        void window.noema
                          .updateSettings({ notifications: value === 'on' })
                          .then(setSettings);
                      }}
                    />
                  </Field>
                  <Field label="市场审核方">
                    <Select
                      ariaLabel="市场审核方"
                      value={String(settings.marketReview ?? 'user')}
                      options={[
                        { value: 'user', label: '用户' },
                        { value: 'noema', label: 'Noema' },
                      ]}
                      onChange={(value) => {
                        void window.noema
                          .updateSettings({ marketReview: value })
                          .then(setSettings);
                      }}
                    />
                  </Field>
                  <Field label="工作区根目录">
                    <TextInput
                      value={String(settings.workspaceRoot ?? '')}
                      onChange={setWorkspaceDraft}
                    />
                  </Field>
                  <div className="n-row">
                    <Button
                      disabled={!workspaceDraft.trim()}
                      onClick={() => {
                        const workspaceRoot = workspaceDraft.trim();
                        if (!workspaceRoot) return;
                        void window.noema
                          .updateSettings({ workspaceRoot })
                          .then((next) => {
                            setWorkspaceDraft('');
                            setSettings(next);
                          });
                      }}
                    >
                      保存路径
                    </Button>
                    <Button
                      onClick={() => {
                        void window.noema
                          .updateSettings({
                            mcpServersEnabled: !settings.mcpServersEnabled,
                          })
                          .then(setSettings);
                      }}
                    >
                      {settings.mcpServersEnabled ? '停用 MCP' : '启用 MCP'}
                    </Button>
                    <Button
                      onClick={() => {
                        void window.noema
                          .updateSettings({
                            diagnosticsVerbose: !settings.diagnosticsVerbose,
                          })
                          .then(setSettings);
                      }}
                    >
                      诊断详细：{settings.diagnosticsVerbose ? '开' : '关'}
                    </Button>
                  </div>
                  <p className="n-muted">
                    MCP：{settings.mcpServersEnabled ? '启用' : '停用'} ·
                    诊断详细：
                    {settings.diagnosticsVerbose ? '开' : '关'}
                  </p>
                </section>
                <section>
                  <h3>MCP 服务器</h3>
                  {mcpServers.length ? (
                    <div className="n-list">
                      {mcpServers.map((server) => (
                        <div className="n-list-row" key={String(server.id)}>
                          <span>
                            {String(server.name ?? server.id)}
                            <small className="n-muted">
                              {String(server.transport ?? '')}
                            </small>
                          </span>
                          <span className="n-row">
                            <Button
                              onClick={() => {
                                void window.noema
                                  .setMcpServerEnabled(
                                    String(server.id),
                                    !server.enabled,
                                  )
                                  .then((rows) =>
                                    setMcpServers(
                                      rows as Array<Record<string, unknown>>,
                                    ),
                                  );
                              }}
                            >
                              {server.enabled ? '停用' : '启用'}
                            </Button>
                            <Button
                              variant="danger"
                              onClick={() => {
                                void window.noema
                                  .deleteMcpServer(String(server.id))
                                  .then((rows) =>
                                    setMcpServers(
                                      rows as Array<Record<string, unknown>>,
                                    ),
                                  );
                              }}
                            >
                              删除
                            </Button>
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="n-list-hint">还没有 MCP 服务器。</p>
                  )}
                  <div className="n-search">
                    <TextInput
                      value={mcpName}
                      placeholder="名称"
                      onChange={setMcpName}
                    />
                    <TextInput
                      value={mcpUrl}
                      placeholder="http(s) 地址"
                      onChange={setMcpUrl}
                    />
                    <Button
                      disabled={!mcpName.trim() || !mcpUrl.trim()}
                      onClick={() => {
                        const name = mcpName.trim();
                        const url = mcpUrl.trim();
                        if (!name || !url) return;
                        void window.noema
                          .upsertMcpServer({
                            name,
                            transport: 'http',
                            url,
                            enabled: true,
                          })
                          .then((rows) => {
                            setMcpServers(
                              rows as Array<Record<string, unknown>>,
                            );
                            setMcpName('');
                            setMcpUrl('');
                          });
                      }}
                    >
                      添加
                    </Button>
                  </div>
                </section>
              </>
            ) : (
              <LoadingState text="正在读取设置…" />
            )}
          </div>
        ) : agentId ? (
          <div className="n-team-view">
            <header className="n-team-header">
              <Avatar
                name={
                  state.agents.find((agent) => agent.id === agentId)?.name ??
                  agentId
                }
                size={32}
              />
              <strong>
                {state.agents.find((agent) => agent.id === agentId)?.name ??
                  agentId}
              </strong>
              <small>个人空间</small>
            </header>
            <section>
              <h3>资料</h3>
              <Field label="名字">
                <TextInput value={profileName} onChange={setProfileName} />
              </Field>
              <Field label="一句话介绍">
                <TextInput
                  value={profileHeadline}
                  onChange={setProfileHeadline}
                />
              </Field>
              <Textarea
                value={profileDescription}
                placeholder="他负责什么、怎么工作"
                onChange={setProfileDescription}
              />
              <Button
                variant="primary"
                disabled={!profileName.trim() || !profileHeadline.trim()}
                onClick={() => {
                  void window.noema
                    .updateSocialAgentProfile({
                      agentId,
                      name: profileName.trim(),
                      headline: profileHeadline.trim(),
                      description: profileDescription.trim(),
                    })
                    .then(refreshState);
                }}
              >
                保存资料
              </Button>
            </section>
            {agentCaps ? (
              <>
                <section>
                  <h3>能力</h3>
                  <Field label="工具（逗号分隔）">
                    <TextInput value={capsTools} onChange={setCapsTools} />
                  </Field>
                  <Field label="技能（逗号分隔）">
                    <TextInput value={capsSkills} onChange={setCapsSkills} />
                  </Field>
                  <Field label="记忆范围">
                    <Select
                      ariaLabel="记忆范围"
                      value={String(agentCaps.memoryScope ?? 'personal')}
                      options={[
                        { value: 'personal', label: '个人' },
                        { value: 'team', label: '团队' },
                        { value: 'project', label: '项目' },
                      ]}
                      onChange={(value) => {
                        void window.noema
                          .updateAgentCapabilities(agentId, {
                            memoryScope: value,
                          })
                          .then((next) =>
                            setAgentCaps(next as Record<string, unknown>),
                          );
                      }}
                    />
                  </Field>
                  <Field label="工作区">
                    <Select
                      ariaLabel="工作区绑定"
                      value={String(agentCaps.workspace ?? 'none')}
                      options={[
                        { value: 'none', label: '不绑定' },
                        { value: 'project', label: '跟随项目' },
                      ]}
                      onChange={(value) => {
                        void window.noema
                          .updateAgentCapabilities(agentId, {
                            workspace: value,
                          })
                          .then((next) =>
                            setAgentCaps(next as Record<string, unknown>),
                          );
                      }}
                    />
                  </Field>
                  <div className="n-row">
                    <Button
                      variant="primary"
                      onClick={() => {
                        const parse = (value: string) =>
                          value
                            .split(',')
                            .map((item) => item.trim())
                            .filter(Boolean);
                        void window.noema
                          .updateAgentCapabilities(agentId, {
                            tools: parse(capsTools),
                            skills: parse(capsSkills),
                          })
                          .then((next) =>
                            setAgentCaps(next as Record<string, unknown>),
                          );
                      }}
                    >
                      保存能力
                    </Button>
                    <Button
                      onClick={() => {
                        void window.noema
                          .publishMemberToMarket(agentId)
                          .then(() => window.noema.listMarketplaceReviewQueue())
                          .then((queue) =>
                            setReviewQueue(
                              queue as unknown as Array<
                                Record<string, unknown>
                              >,
                            ),
                          );
                      }}
                    >
                      发布到市场
                    </Button>
                  </div>
                </section>
                <section>
                  <h3>权限</h3>
                  {[
                    ['launch', '启动'],
                    ['assignment', '派活'],
                    ['milestone', '里程碑'],
                    ['acceptance', '验收'],
                    ['change', '变更'],
                    ['decision', '决策'],
                  ].map(([type, label]) => (
                    <Field key={type} label={label}>
                      <Select
                        ariaLabel={type}
                        value={
                          ((agentCaps.permissions as Record<string, string>) ??
                            {})[type] ?? 'inherit'
                        }
                        options={[
                          { value: 'inherit', label: '继承全局' },
                          { value: 'auto', label: '自动批准' },
                          { value: 'user', label: '送用户确认' },
                          { value: 'deny', label: '禁止' },
                        ]}
                        onChange={(value) => savePermission(type, value)}
                      />
                    </Field>
                  ))}
                </section>
              </>
            ) : (
              <LoadingState text="正在读取 Agent 空间…" />
            )}
          </div>
        ) : selectedId.startsWith('matter-') ? (
          <div className="n-team-view">
            {matterDetail ? (
              <>
                <header className="n-team-header">
                  <Avatar
                    name={String(matterDetail.title ?? selectedId)}
                    size={32}
                  />
                  <strong>{String(matterDetail.title ?? selectedId)}</strong>
                  <small>{statusLabel(matterDetail.status)}</small>
                </header>
                <p className="n-muted">{String(matterDetail.brief ?? '')}</p>
                <section>
                  <h3>线程</h3>
                  {Array.isArray(matterDetail.messages) &&
                  matterDetail.messages.length ? (
                    <div className="n-list">
                      {matterDetail.messages.map((message) => {
                        const row = message as Record<string, unknown>;
                        return (
                          <div className="n-list-row" key={String(row.id)}>
                            <Avatar
                              name={String(
                                row.authorName ?? row.authorKind ?? '?',
                              )}
                            />
                            <span className="n-list-body">
                              <span className="n-list-title">
                                {String(row.text ?? '')}
                              </span>
                              <span className="n-list-meta">
                                {String(row.authorName ?? row.authorKind ?? '')}
                              </span>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <EmptyState text="线程里还没有汇报。" />
                  )}
                  <Textarea
                    value={matterDraft}
                    placeholder="在事项线程里补一句…"
                    onChange={setMatterDraft}
                  />
                  <div className="n-row">
                    <Button
                      disabled={!matterDraft.trim()}
                      onClick={() => {
                        const text = matterDraft.trim();
                        if (!text) return;
                        void window.noema
                          .appendMatterMessage(selectedId, {
                            authorKind: 'user',
                            text,
                          })
                          .then(() => {
                            setMatterDraft('');
                            return window.noema.getMatterDetail(selectedId);
                          })
                          .then((detail) =>
                            setMatterDetail(detail as Record<string, unknown>),
                          );
                      }}
                    >
                      发送
                    </Button>
                  </div>
                </section>
                <section>
                  <h3>证据</h3>
                  {Array.isArray(matterDetail.tasks) &&
                  matterDetail.tasks.length ? (
                    (matterDetail.tasks as Array<Record<string, unknown>>).map(
                      (task) => {
                        const steps = (task.steps as unknown[]) ?? [];
                        const changes = (task.fileChanges as unknown[]) ?? [];
                        const batches =
                          (task.commandBatches as unknown[]) ?? [];
                        return (
                          <div key={String(task.id)} className="n-evidence">
                            <ListRow
                              avatar={false}
                              title={statusLabel(task.status ?? '任务')}
                              meta={`步骤 ${steps.length} · 文件 ${changes.length} · 命令 ${batches.length}`}
                            />
                            {changes.map((change, index) => {
                              const row = change as Record<string, unknown>;
                              const path = String(
                                row.relativePath ?? row.path ?? '',
                              );
                              const key = `${String(task.id)}:${path}`;
                              const diff = String(row.diffText ?? '');
                              return (
                                <div key={index}>
                                  <Button
                                    onClick={() =>
                                      setDiffKey(diffKey === key ? '' : key)
                                    }
                                  >
                                    {path || '文件改动'}
                                  </Button>
                                  {diffKey === key && diff ? (
                                    <pre className="n-diff">
                                      {diff.slice(0, 4000)}
                                    </pre>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        );
                      },
                    )
                  ) : (
                    <p className="n-list-hint">还没有执行证据。</p>
                  )}
                </section>
                <div className="n-row">
                  {matterDetail.status === 'review' ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        void window.noema
                          .acceptMatter(selectedId)
                          .then(() =>
                            window.noema
                              .getMatterDetail(selectedId)
                              .then((detail) =>
                                setMatterDetail(
                                  detail as Record<string, unknown>,
                                ),
                              ),
                          );
                      }}
                    >
                      验收
                    </Button>
                  ) : null}
                  {matterDetail.status === 'done' ? (
                    <Button
                      variant="danger"
                      onClick={() => {
                        void window.noema
                          .rollbackMatter(selectedId, '界面回滚')
                          .then(() =>
                            window.noema
                              .getMatterDetail(selectedId)
                              .then((detail) =>
                                setMatterDetail(
                                  detail as Record<string, unknown>,
                                ),
                              ),
                          );
                      }}
                    >
                      回滚
                    </Button>
                  ) : null}
                </div>
              </>
            ) : (
              <LoadingState text="正在读取事项…" />
            )}
          </div>
        ) : selectedProject ? (
          <div className="n-team-view">
            <header className="n-team-header">
              <Avatar name={selectedProject.title} size={32} />
              <strong>{selectedProject.title}</strong>
              <small>{statusLabel(selectedProject.status)}</small>
            </header>
            <p className="n-muted">{selectedProject.brief}</p>
            <div className="n-row">
              {selectedProject.status !== 'archived' ? (
                <Button
                  variant="danger"
                  onClick={() => {
                    void window.noema
                      .archiveSocialProject(selectedProject.id)
                      .then(() => {
                        setSelectedId(selectedTeam?.id ?? '');
                        refreshState();
                      });
                  }}
                >
                  归档项目
                </Button>
              ) : (
                <small className="n-muted">已归档</small>
              )}
            </div>
            <section>
              <h3>事项</h3>
              {matters.length ? (
                <div className="n-list">
                  {matters.map((matter) => (
                    <ListRow
                      key={String(matter.id)}
                      title={String(matter.title ?? matter.id)}
                      meta={statusLabel(matter.status)}
                      onClick={() => setSelectedId(String(matter.id))}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState text="还没有事项。指派、立项、变更都会落在这里。" />
              )}
            </section>
          </div>
        ) : selectedTeam ? (
          <div className="n-team-view">
            <header className="n-team-header">
              <Avatar name={selectedTeam.title} size={32} />
              <strong>{selectedTeam.title}</strong>
              <small>{selectedTeam.members.length} 位成员</small>
            </header>
            <section>
              <div className="n-section-head">
                <h3>项目</h3>
                <Button onClick={() => setProjectFormOpen((open) => !open)}>
                  <Icon name="plus" size={15} />
                  立项
                </Button>
              </div>
              {projectFormOpen ? (
                <>
                  <Field label="新项目名称">
                    <TextInput
                      value={projectTitle}
                      placeholder="项目名称"
                      onChange={setProjectTitle}
                    />
                  </Field>
                  <div className="n-row">
                    <Button
                      onClick={() => {
                        void window.noema
                          .chooseProjectWorkspace()
                          .then((picked) => {
                            if (!picked) return;
                            setProjectWorkspace(
                              picked as {
                                workspacePath: string;
                                identity: unknown;
                              },
                            );
                          });
                      }}
                    >
                      选择工作文件夹
                    </Button>
                    <small className="n-muted">
                      {projectWorkspace?.workspacePath ?? '未选择工作区'}
                    </small>
                  </div>
                  <div className="n-row">
                    <Button
                      variant="primary"
                      disabled={!projectTitle.trim() || !projectWorkspace}
                      onClick={() => {
                        if (!projectTitle.trim() || !projectWorkspace) return;
                        const lead = selectedTeam.members.find(
                          (member) => member.role === 'lead',
                        )?.agentId;
                        void window.noema
                          .createSocialProject({
                            title: projectTitle.trim(),
                            brief: projectTitle.trim(),
                            teamId: selectedTeam.id,
                            agentIds: [
                              'noema',
                              ...selectedTeam.members
                                .map((member) => member.agentId)
                                .filter((agentId) => agentId !== 'noema'),
                            ],
                            leadAgentId: lead ?? null,
                            workspacePath: projectWorkspace.workspacePath,
                            workspaceIdentity: projectWorkspace.identity,
                          })
                          .then((created) => {
                            setProjectTitle('');
                            setProjectWorkspace(null);
                            setProjectFormOpen(false);
                            setSelectedId(String(created.id ?? ''));
                            refreshState();
                          });
                      }}
                    >
                      立项
                    </Button>
                  </div>
                </>
              ) : null}
              {teamProjects.length ? (
                <div className="n-list">
                  {teamProjects.map((project) => (
                    <ListRow
                      key={project.id}
                      title={project.title}
                      meta={statusLabel(project.status)}
                      onClick={() => setSelectedId(project.id)}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState text="这个团队还没有项目。立项走审核后创建。" />
              )}
            </section>
            <section>
              <div className="n-section-head">
                <h3>会议</h3>
                <Button onClick={() => setMeetingFormOpen((open) => !open)}>
                  <Icon name="plus" size={15} />
                  发起
                </Button>
              </div>
              {meetingFormOpen ? (
                <div className="n-row">
                  <Field label="议题">
                    <TextInput
                      value={meetingTopic}
                      placeholder="例如：本周方案评审"
                      onChange={setMeetingTopic}
                    />
                  </Field>
                  <Button variant="primary" onClick={createMeeting}>
                    发起
                  </Button>
                </div>
              ) : null}
              {meetings.length ? (
                <div className="n-list">
                  {meetings.map((meeting) => (
                    <div className="n-list-row" key={String(meeting.id)}>
                      <span>{String(meeting.topic ?? meeting.id)}</span>
                      <span className="n-row">
                        <small>{statusLabel(meeting.status ?? 'open')}</small>
                        <Button
                          onClick={() => {
                            setSelectedId(String(meeting.roomId ?? ''));
                            setView('chat');
                          }}
                        >
                          进入
                        </Button>
                        <Button
                          onClick={() => {
                            void window.noema
                              .getMeeting(String(meeting.id))
                              .then((detail) =>
                                setMeetingDetail(
                                  detail as Record<string, unknown>,
                                ),
                              );
                          }}
                        >
                          参与者
                        </Button>
                        <Button
                          onClick={() => {
                            setEndingMeeting(String(meeting.id));
                            setMeetingMinutes('');
                            setMeetingDecisions('');
                          }}
                        >
                          结束
                        </Button>
                      </span>
                      {endingMeeting === String(meeting.id) ? (
                        <div className="n-meeting-end">
                          <Textarea
                            value={meetingMinutes}
                            placeholder="会议纪要"
                            onChange={setMeetingMinutes}
                          />
                          <Textarea
                            value={meetingDecisions}
                            placeholder="决定，一行一条"
                            onChange={setMeetingDecisions}
                          />
                          <Button
                            variant="primary"
                            disabled={!meetingMinutes.trim()}
                            onClick={() => {
                              const decisions = meetingDecisions
                                .split('\n')
                                .map((line) => line.trim())
                                .filter(Boolean)
                                .map((text) => ({ text }));
                              void window.noema
                                .endMeeting(String(meeting.id), {
                                  minutes: meetingMinutes.trim(),
                                  decisions,
                                })
                                .then(() =>
                                  window.noema.listMeetings({
                                    status: 'open',
                                  }),
                                )
                                .then((rows) => {
                                  setMeetings(
                                    rows as unknown as Array<
                                      Record<string, unknown>
                                    >,
                                  );
                                  setEndingMeeting('');
                                  setMeetingMinutes('');
                                  setMeetingDecisions('');
                                });
                            }}
                          >
                            确认结束
                          </Button>
                        </div>
                      ) : null}
                      {meetingDetail &&
                      String(meetingDetail.id) === String(meeting.id) ? (
                        <div className="n-meeting-end">
                          <p className="n-muted">
                            参与者：
                            {(
                              (meetingDetail.participants as Array<{
                                agentId: string;
                              }>) ?? []
                            )
                              .map(
                                (participant) =>
                                  state?.agents.find(
                                    (agent) => agent.id === participant.agentId,
                                  )?.name ?? participant.agentId,
                              )
                              .join('、') || '还没有人'}
                          </p>
                          <div className="n-row">
                            <Select
                              ariaLabel="会议成员"
                              value={meetingAgentPick}
                              options={[
                                { value: '', label: '选择成员' },
                                ...(state?.agents ?? [])
                                  .filter(
                                    (agent) => agent.kind === 'specialist',
                                  )
                                  .map((agent) => ({
                                    value: agent.id,
                                    label: agent.name,
                                  })),
                              ]}
                              onChange={setMeetingAgentPick}
                            />
                            <Button
                              disabled={!meetingAgentPick}
                              onClick={() => {
                                void window.noema
                                  .joinMeeting(
                                    String(meeting.id),
                                    meetingAgentPick,
                                  )
                                  .then(() =>
                                    window.noema.getMeeting(String(meeting.id)),
                                  )
                                  .then((detail) =>
                                    setMeetingDetail(
                                      detail as Record<string, unknown>,
                                    ),
                                  );
                              }}
                            >
                              加入
                            </Button>
                            <Button
                              variant="danger"
                              disabled={!meetingAgentPick}
                              onClick={() => {
                                void window.noema
                                  .leaveMeeting(
                                    String(meeting.id),
                                    meetingAgentPick,
                                  )
                                  .then(() =>
                                    window.noema.getMeeting(String(meeting.id)),
                                  )
                                  .then((detail) =>
                                    setMeetingDetail(
                                      detail as Record<string, unknown>,
                                    ),
                                  );
                              }}
                            >
                              退出
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="n-list-hint">
                  没有进行中的会议。需要拍板时再开。
                </p>
              )}
            </section>
            <section>
              <h3>成员</h3>
              <div className="n-search">
                <Select
                  ariaLabel="待加入成员"
                  value={teamMemberPick}
                  options={[
                    { value: '', label: '选择成员' },
                    ...(state?.agents ?? [])
                      .filter(
                        (agent) =>
                          agent.kind === 'specialist' &&
                          !selectedTeam.members.some(
                            (member) => member.agentId === agent.id,
                          ),
                      )
                      .map((agent) => ({ value: agent.id, label: agent.name })),
                  ]}
                  onChange={setTeamMemberPick}
                />
                <Button
                  disabled={!teamMemberPick}
                  onClick={() => {
                    void window.noema
                      .addTeamMember(selectedTeam.id, teamMemberPick)
                      .then(() => {
                        setTeamMemberPick('');
                        refreshState();
                      });
                  }}
                >
                  加入团队
                </Button>
              </div>
              <div className="n-list">
                {selectedTeam.members.map((member) => (
                  <div className="n-list-row" key={member.agentId}>
                    <Avatar name={member.name} />
                    <span
                      role="button"
                      tabIndex={0}
                      className="n-list-body"
                      onClick={() => setSelectedId(`agent:${member.agentId}`)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          setSelectedId(`agent:${member.agentId}`);
                        }
                      }}
                    >
                      <span className="n-list-title">{member.name}</span>
                      <span className="n-list-meta">
                        {member.role === 'lead' ? '负责人' : '成员'}
                      </span>
                    </span>
                    <span className="n-row">
                      {member.role !== 'lead' ? (
                        <Button
                          onClick={() => {
                            void window.noema
                              .setTeamLead(selectedTeam.id, member.agentId)
                              .then(refreshState);
                          }}
                        >
                          设为负责人
                        </Button>
                      ) : null}
                      <Button
                        variant="danger"
                        disabled={member.role === 'lead'}
                        onClick={() => {
                          void window.noema
                            .removeTeamMember(selectedTeam.id, member.agentId)
                            .then(refreshState);
                        }}
                      >
                        移出
                      </Button>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        ) : (
          <div className="n-main-placeholder">
            <EmptyState text="从左侧选择一个条目继续。" />
          </div>
        )}
      </main>
      {creatingAgent ? (
        <Dialog
          title="新建伙伴"
          onClose={() => setCreatingAgent(false)}
          footer={
            <Button
              variant="primary"
              disabled={
                !agentName.trim() ||
                !agentHeadline.trim() ||
                !agentDescription.trim()
              }
              onClick={() => {
                void window.noema
                  .createSocialAgent({
                    name: agentName.trim(),
                    headline: agentHeadline.trim(),
                    description: agentDescription.trim(),
                    projectWork: true,
                  })
                  .then((created) => {
                    setCreatingAgent(false);
                    setAgentName('');
                    setAgentHeadline('');
                    setAgentDescription('');
                    setSelectedId(created.room.id);
                    return window.noema.getSocialState();
                  })
                  .then((next) => setState(next as SocialState));
              }}
            >
              创建
            </Button>
          }
        >
          <Field label="名字">
            <TextInput
              value={agentName}
              placeholder="例如：小周"
              onChange={setAgentName}
            />
          </Field>
          <Field label="一句话介绍">
            <TextInput
              value={agentHeadline}
              placeholder="例如：资料核对"
              onChange={setAgentHeadline}
            />
          </Field>
          <Textarea
            value={agentDescription}
            placeholder="他负责什么、怎么工作"
            onChange={setAgentDescription}
          />
        </Dialog>
      ) : null}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
