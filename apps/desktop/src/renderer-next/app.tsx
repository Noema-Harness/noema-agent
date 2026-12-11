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
};

type Approval = {
  approvalId: string;
  roomId: string;
  title: string;
  options: Array<{ id: string; label: string; kind: string }>;
};

type View = 'chat' | 'teams' | 'market' | 'settings';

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
  const [workspaceDraft, setWorkspaceDraft] = useState('');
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
    if (view !== 'settings') return;
    let cancelled = false;
    void window.noema.getSettings().then((next) => {
      if (!cancelled) setSettings(next);
    });
    return () => {
      cancelled = true;
    };
  }, [view]);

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
    <div className="n-shell">
      <aside className="n-rail">
        <div className="n-brand">Noema</div>
        <nav className="n-nav">
          <NavItem active={view === 'chat'} onClick={() => setView('chat')}>
            对话
          </NavItem>
          <NavItem active={view === 'teams'} onClick={() => setView('teams')}>
            团队
          </NavItem>
          <NavItem active={view === 'market'} onClick={() => setView('market')}>
            市场
          </NavItem>
          <NavItem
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
            placeholder="搜索对话、事项、会议、成员"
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
                  if (hit.kind === 'matter') setSelectedId(String(hit.id));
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
                      onClick={() => setSelectedId(item.id)}
                    />
                  );
                })}
                {conversations.length <= 1 ? (
                  <p className="n-list-hint">
                    还没有成员。去市场招入，或新建一位伙伴。
                  </p>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        {view === 'teams' ? (
          <>
            <header className="n-pane-header">团队</header>
            <div className="n-search">
              <TextInput
                value={teamName}
                placeholder="新团队名称"
                onChange={setTeamName}
              />
              <Button
                disabled={!teamName.trim() || !state?.agents.length}
                onClick={() => {
                  const lead =
                    state?.agents.find((agent) => agent.kind === 'core') ??
                    state?.agents[0];
                  if (!lead) return;
                  void window.noema
                    .createTeam({
                      title: teamName.trim(),
                      leadAgentId: lead.id,
                    })
                    .then(() => window.noema.getSocialState())
                    .then((next) => {
                      setTeamName('');
                      setState(next as SocialState);
                    });
                }}
              >
                建团队
              </Button>
            </div>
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
                  <div className="n-list-row" key={String(listing.id)}>
                    <span>
                      {String(listing.name ?? listing.id)}
                      <small className="n-muted">
                        {String(listing.headline ?? '')}
                      </small>
                    </span>
                    <Button
                      onClick={() => {
                        void window.noema
                          .forkMarketplaceListing(String(listing.id))
                          .then(() => window.noema.getSocialState())
                          .then((next) => setState(next as SocialState));
                      }}
                    >
                      招入
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState text="市场里还没有已通过的条目。" />
            )}
            <section>
              <h3>发布成员</h3>
              <div className="n-list">
                {(state?.agents ?? [])
                  .filter((agent) => agent.kind === 'specialist')
                  .map((agent) => (
                    <div className="n-list-row" key={agent.id}>
                      <span>{agent.name}</span>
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
                      <span>
                        {String(listing.name ?? listing.id)}
                        <small className="n-muted">
                          {String(listing.headline ?? '')}
                        </small>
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
          </>
        ) : null}

        {view === 'settings' ? (
          <>
            <header className="n-pane-header">设置</header>
            {settings ? (
              <div className="n-team-view">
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
              </div>
            ) : (
              <LoadingState text="正在读取设置…" />
            )}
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
        ) : agentId ? (
          <div className="n-team-view">
            <header className="n-team-header">
              <strong>
                {state.agents.find((agent) => agent.id === agentId)?.name ??
                  agentId}
              </strong>
              <small>个人空间</small>
            </header>
            {agentCaps ? (
              <>
                <section>
                  <h3>能力</h3>
                  <p className="n-muted">
                    工具：
                    {((agentCaps.tools as string[]) ?? []).join('、') ||
                      '未配置'}
                  </p>
                  <p className="n-muted">
                    技能：
                    {((agentCaps.skills as string[]) ?? []).join('、') ||
                      '未配置'}
                  </p>
                  <p className="n-muted">
                    记忆范围：{String(agentCaps.memoryScope ?? 'personal')} ·
                    工作区：
                    {String(agentCaps.workspace ?? 'none')}
                  </p>
                </section>
                <section>
                  <h3>权限</h3>
                  {[
                    'launch',
                    'assignment',
                    'milestone',
                    'acceptance',
                    'change',
                    'decision',
                  ].map((type) => (
                    <Field key={type} label={type}>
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
                  <strong>{String(matterDetail.title ?? selectedId)}</strong>
                  <small>{String(matterDetail.status ?? '')}</small>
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
                          <ListRow
                            key={String(row.id)}
                            title={String(row.text ?? '')}
                            meta={String(
                              row.authorName ?? row.authorKind ?? '',
                            )}
                          />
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
              <strong>{selectedProject.title}</strong>
              <small>{selectedProject.status}</small>
            </header>
            <p className="n-muted">{selectedProject.brief}</p>
            <section>
              <h3>事项</h3>
              {matters.length ? (
                <div className="n-list">
                  {matters.map((matter) => (
                    <ListRow
                      key={String(matter.id)}
                      title={String(matter.title ?? matter.id)}
                      meta={String(matter.status ?? '')}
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
              <strong>{selectedTeam.title}</strong>
              <small>{selectedTeam.members.length} 位成员</small>
            </header>
            <section>
              <h3>项目</h3>
              {teamProjects.length ? (
                <div className="n-list">
                  {teamProjects.map((project) => (
                    <ListRow
                      key={project.id}
                      title={project.title}
                      meta={project.status}
                      onClick={() => setSelectedId(project.id)}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState text="这个团队还没有项目。立项走审核后创建。" />
              )}
            </section>
            <section>
              <h3>会议</h3>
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
              {meetings.length ? (
                <div className="n-list">
                  {meetings.map((meeting) => (
                    <div className="n-list-row" key={String(meeting.id)}>
                      <span>{String(meeting.topic ?? meeting.id)}</span>
                      <span className="n-row">
                        <small>{String(meeting.status ?? 'open')}</small>
                        <Button
                          onClick={() => {
                            void window.noema
                              .endMeeting(String(meeting.id), {
                                minutes: '',
                                decisions: [],
                              })
                              .then(() =>
                                window.noema.listMeetings({ status: 'open' }),
                              )
                              .then((rows) =>
                                setMeetings(
                                  rows as Array<Record<string, unknown>>,
                                ),
                              );
                          }}
                        >
                          结束
                        </Button>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState text="没有进行中的会议。需要拍板时再开。" />
              )}
            </section>
            <section>
              <h3>成员</h3>
              <div className="n-list">
                {selectedTeam.members.map((member) => (
                  <ListRow
                    key={member.agentId}
                    title={member.name}
                    meta={member.role === 'lead' ? '负责人' : '成员'}
                    onClick={() => setSelectedId(`agent:${member.agentId}`)}
                  />
                ))}
              </div>
            </section>
          </div>
        ) : (
          <div className="n-main-placeholder">
            <EmptyState text="这个表面将在后续阶段接上。" />
            <footer className="n-main-meta">
              当前选择：{selectedId} · 模型：{state.selectedModel ?? '未选择'}
            </footer>
          </div>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
