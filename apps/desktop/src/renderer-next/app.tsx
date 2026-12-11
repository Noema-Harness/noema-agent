import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Conversation } from './conversation';
import {
  Button,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  NavItem,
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

type SocialState = {
  agents: Agent[];
  rooms: Room[];
  teams?: Team[];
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
          {state?.connected === false ? '未连接' : '已连接'}
        </div>
      </aside>

      <section className="n-list-pane">
        {view === 'chat' ? (
          <>
            <header className="n-pane-header">
              对话
              {refreshing && state ? (
                <span className="n-syncing">同步中…</span>
              ) : null}
            </header>
            {state?.connected === false ? (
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
                      meta={count > 0 ? `${count} 未读` : item.meta}
                      onClick={() => setSelectedId(item.id)}
                    />
                  );
                })}
                {conversations.length <= 1 ? (
                  <div className="n-list-empty">
                    <EmptyState text="还没有成员。去市场招入，或新建一位伙伴。" />
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        {view === 'teams' ? (
          <>
            <header className="n-pane-header">团队</header>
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
            <EmptyState text="市场将在 S5 接上；现在只有结构占位。" />
          </>
        ) : null}

        {view === 'settings' ? (
          <>
            <header className="n-pane-header">设置</header>
            <EmptyState text="设置只放应用自己拥有的东西；模型与权限由宿主和 Agent 个人空间承载。" />
          </>
        ) : null}
      </section>

      <main className="n-main">
        {state ? (
          view === 'chat' ? (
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
          ) : (
            <div className="n-main-placeholder">
              <EmptyState text="这个表面将在后续阶段接上。" />
              <footer className="n-main-meta">
                当前选择：{selectedId} · 模型：{state.selectedModel ?? '未选择'}
              </footer>
            </div>
          )
        ) : (
          <LoadingState text="正在读取 Noema 状态…" />
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
