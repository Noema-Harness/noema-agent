import { useCallback, useEffect, useState } from 'react';

import type {
  NoemaMarketplaceListing,
  NoemaSocialAgent,
} from '../../shared/contracts/noema-bridge';
import { NoemaButton } from '../ui/noema-button';

/**
 * Agent 市场：官方岗位预设 + 用户分享（人工审核后上架）。
 * fork 只复制定位、技能与建议工具，不复制记忆、会话或凭据。
 */
export function MarketView({ members }: { members: NoemaSocialAgent[] }) {
  const [listings, setListings] = useState<NoemaMarketplaceListing[]>([]);
  const [queue, setQueue] = useState<NoemaMarketplaceListing[]>([]);
  const [publishTarget, setPublishTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [approved, pending] = await Promise.all([
        window.noema.listMarketplaceListings({ status: 'approved' }),
        window.noema.listMarketplaceReviewQueue(),
      ]);
      setListings(approved);
      setQueue(pending);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (run: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      setNotice(await run());
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const fork = (listing: NoemaMarketplaceListing) =>
    act(async () => {
      await window.noema.forkMarketplaceListing(listing.id);
      return `已招入「${listing.name}」，可以在成员里找到它。`;
    });

  const review = (
    listing: NoemaMarketplaceListing,
    decision: 'approve' | 'reject',
  ) =>
    act(async () => {
      await window.noema.reviewMarketplaceListing(listing.id, { decision });
      return decision === 'approve' ? '已通过并上架。' : '已拒绝。';
    });

  const publish = () =>
    act(async () => {
      if (!publishTarget) throw new Error('先选择要发布的成员。');
      const listing = await window.noema.publishMemberToMarket(publishTarget);
      return `「${listing.name}」已提交审核；通过后会出现在市场里。`;
    });

  const official = listings.filter((listing) => listing.kind === 'official');
  const shared = listings.filter((listing) => listing.kind === 'user');

  const card = (listing: NoemaMarketplaceListing) => (
    <article className="core-card" key={listing.id}>
      <header>
        <strong>{listing.name}</strong>
        <small>{listing.headline}</small>
      </header>
      <p>{listing.description}</p>
      <p className="core-muted">
        建议工具：{listing.suggested.tools.join('、') || '无'}
      </p>
      <NoemaButton
        type="button"
        disabled={busy}
        onClick={() => void fork(listing)}
      >
        招入
      </NoemaButton>
    </article>
  );

  return (
    <section className="core-market-view" aria-label="Agent 市场">
      {error ? <p className="core-error">{error}</p> : null}
      {notice ? <p className="core-muted">{notice}</p> : null}

      <h2>官方精选</h2>
      <div className="core-card-grid">{official.map(card)}</div>

      <h2>用户分享</h2>
      {shared.length ? (
        <div className="core-card-grid">{shared.map(card)}</div>
      ) : (
        <p className="core-muted">还没有用户分享的成员。</p>
      )}

      {queue.length ? (
        <>
          <h2>待审核</h2>
          <div className="core-card-grid">
            {queue.map((listing) => (
              <article className="core-card" key={listing.id}>
                <header>
                  <strong>{listing.name}</strong>
                  <small>来自成员分享</small>
                </header>
                <p>{listing.description}</p>
                <div className="core-inline-actions">
                  <NoemaButton
                    type="button"
                    disabled={busy}
                    onClick={() => void review(listing, 'approve')}
                  >
                    通过
                  </NoemaButton>
                  <NoemaButton
                    type="button"
                    disabled={busy}
                    onClick={() => void review(listing, 'reject')}
                  >
                    拒绝
                  </NoemaButton>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : null}

      <h2>把我的成员分享出去</h2>
      <p className="core-muted">
        只发布定位、系统提示词与技能；记忆、会话、文件与凭据不会离开这台电脑。
      </p>
      <div className="core-inline-actions">
        <select
          value={publishTarget}
          onChange={(event) => setPublishTarget(event.target.value)}
          aria-label="选择要发布的成员"
        >
          <option value="">选择成员…</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
        <NoemaButton
          type="button"
          disabled={busy}
          onClick={() => void publish()}
        >
          提交审核
        </NoemaButton>
      </div>
    </section>
  );
}
