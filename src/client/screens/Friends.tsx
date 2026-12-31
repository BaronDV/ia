import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AppState, Friend, FriendResolution } from '../../shared/types';
import { messageOf, OfflineError, request } from '../api';
import { PaceTrack, WeekDots } from '../components/Progress';
import { CategoryMark, FormError, Header, Icon, Link, Sheet } from '../components/ui';
import { copy } from '../device';
import { showToast } from '../store';

const PRESETS = {
  cheer: ['Great work!', 'Keep it going!', 'That was a strong week.'],
  nudge: ['Got time for one today?', "How's it going today?", 'You usually feel better after it.'],
} as const;

/** Kept while the app is open, so switching tabs doesn't blank the screen. */
let remembered: { owner: string; friends: Friend[] } | null = null;

export function Friends({ data, invite }: { data: AppState; invite?: string }) {
  const [friends, setFriends] = useState<Friend[] | null>(remembered?.owner === data.me.id ? remembered.friends : null);
  const [error, setError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await request<{ friends: Friend[] }>('GET', '/friends');
      remembered = { owner: data.me.id, friends: result.friends };
      setFriends(result.friends);
      setError(null);
    } catch (e) {
      setError(e instanceof OfflineError ? "You're offline, so this may be out of date." : messageOf(e));
    }
  }, [data.me.id]);

  useEffect(() => {
    void load();
    const refresh = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load]);

  const sharing = data.resolutions.some((r) => r.shared && !r.archived);

  return (
    <>
      <Header
        title="Friends"
        action={!!friends?.length && <button type="button" className="text-button" onClick={() => setInviting(true)}>Invite</button>}
      />
      {error && <p className="notice">{error}</p>}
      {!friends && !error && <p className="muted" role="status">Loading…</p>}
      {friends?.map((friend) => <FriendCard key={friend.id} friend={friend} reload={load} />)}
      {!!friends?.length && !sharing && data.resolutions.length > 0 && (
        <p className="notice">You aren't sharing anything yet. Open a resolution, choose Edit, and turn on sharing.</p>
      )}
      {friends?.length === 0 && (
        <section className="card empty">
          <h2>Bring someone along</h2>
          <p>You each keep your own resolutions, and see only what the other chooses to share.</p>
          <button type="button" className="primary" onClick={() => setInviting(true)}>Invite a friend</button>
        </section>
      )}
      {friends && (friends.length === 0 || invite) && <AcceptInvite invite={invite} onAccepted={load} />}
      {inviting && <InviteSheet onClose={() => setInviting(false)} />}
    </>
  );
}

function FriendCard({ friend, reload }: { friend: Friend; reload: () => Promise<void> }) {
  const [sheet, setSheet] = useState<'cheer' | 'nudge' | 'remove' | null>(null);
  const { resolutions, review } = friend;
  return (
    <section className="friend">
      <h2>{friend.name}</h2>
      {resolutions.length === 0 && !review && <p className="card muted">Nothing shared yet.</p>}
      {resolutions.map((resolution) => <SharedResolution key={resolution.id} resolution={resolution} />)}
      {review && (review.wentWell || review.focus) && (
        <article className="card">
          <h3>Weekly review</h3>
          {review.wentWell && <p>{review.wentWell}</p>}
          {review.focus && <p><strong>Focus:</strong> {review.focus}</p>}
        </article>
      )}
      <div className="actions">
        <button type="button" className="primary" onClick={() => setSheet('cheer')}>Cheer</button>
        <button type="button" disabled={friend.nudgedToday} onClick={() => setSheet('nudge')}>
          {friend.nudgedToday ? 'Nudged today' : 'Nudge'}
        </button>
        <button type="button" className="text-button push-right" onClick={() => setSheet('remove')}>Remove</button>
      </div>
      {(sheet === 'cheer' || sheet === 'nudge') && (
        <MessageSheet kind={sheet} friend={friend} onClose={() => setSheet(null)} onSent={reload} />
      )}
      {sheet === 'remove' && <RemoveSheet friend={friend} onClose={() => setSheet(null)} onRemoved={reload} />}
    </section>
  );
}

const SharedResolution = ({ resolution }: { resolution: FriendResolution }) => (
  <article className="card resolution">
    <CategoryMark category={resolution.category} />
    <div className="resolution-text">
      <h3>{resolution.title}</h3>
      <p className={`status ${resolution.tone}`}>{resolution.summary}</p>
    </div>
    {resolution.loggedToday && <span className="logged"><Icon name="check" size={16} /> Today</span>}
    {resolution.kind === 'weekly' ? (
      <WeekDots days={resolution.week} done={resolution.done} target={resolution.target} category={resolution.category} />
    ) : (
      <div className="total">
        <PaceTrack percent={resolution.percent} expectedPercent={resolution.expectedPercent} category={resolution.category} />
        <small>{resolution.percent}% done</small>
      </div>
    )}
  </article>
);

function MessageSheet({ kind, friend, onClose, onSent }: {
  kind: 'cheer' | 'nudge';
  friend: Friend;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const [message, setMessage] = useState<string>(PRESETS[kind][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await request('POST', `/friends/${friend.id}/cheers`, { kind, message });
      showToast({ text: `Sent to ${friend.name}` });
      onClose();
      await onSent();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  return (
    <Sheet title={kind === 'cheer' ? `Cheer ${friend.name} on` : `Nudge ${friend.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="presets">
          {PRESETS[kind].map((preset) => (
            <button key={preset} type="button" aria-pressed={message === preset} onClick={() => setMessage(preset)}>{preset}</button>
          ))}
        </div>
        <label className="field">
          <span>Message</span>
          <input required maxLength={140} value={message} onChange={(e) => setMessage(e.target.value)} />
          {kind === 'nudge' && <small>You can send one nudge a day.</small>}
        </label>
        <FormError message={error} />
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>Send</button>
          <button type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Sheet>
  );
}

function RemoveSheet({ friend, onClose, onRemoved }: { friend: Friend; onClose: () => void; onRemoved: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    try {
      await request('DELETE', `/friends/${friend.id}`, {});
      onClose();
      await onRemoved();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Sheet title={`Remove ${friend.name}?`} onClose={onClose}>
      <p>You'll both stop seeing each other's progress. You can connect again with a new invite.</p>
      <FormError message={error} />
      <div className="actions">
        <button type="button" className="danger" onClick={() => void remove()}>Remove</button>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    </Sheet>
  );
}

function InviteSheet({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setError(null);
    try {
      setCode((await request<{ code: string }>('POST', '/friends/invites', {})).code);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const share = async () => {
    const url = `${location.origin}/join/${code}`;
    const text = `Join me on On Pace. Your invite code is ${code}.`;
    if (navigator.share) {
      // Closing the share menu also ends up here, and isn't an error.
      await navigator.share({ text, url }).catch(() => {});
    } else {
      showToast({ text: (await copy(`${text} ${url}`)) ? 'Invite copied' : "Couldn't copy. Send the code above instead." });
    }
  };

  return (
    <Sheet title="Invite a friend" onClose={onClose}>
      {code ? (
        <>
          <p>This code works once, for the next 7 days.</p>
          <p className="code big">{code}</p>
          <div className="actions">
            <button type="button" className="primary" onClick={() => void share()}>Send invite</button>
            <button type="button" onClick={onClose}>Done</button>
          </div>
        </>
      ) : (
        <>
          <p>They'll get their own private account. A new invite replaces any you haven't used.</p>
          <FormError message={error} />
          <div className="actions">
            <button type="button" className="primary" onClick={() => void create()}>Create invite</button>
            <button type="button" onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
    </Sheet>
  );
}

function AcceptInvite({ invite, onAccepted }: { invite?: string; onAccepted: () => Promise<void> }) {
  const [code, setCode] = useState(invite ?? '');
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await request('POST', '/friends/accept', { code });
      setCode('');
      showToast({ text: "You're connected" });
      await onAccepted();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <form className="card form" onSubmit={submit}>
      <div className="field-row end">
        <label className="field">
          <span>Got an invite code?</span>
          <input
            required autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
            value={code} onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <button type="submit">Connect</button>
      </div>
      <FormError message={error} />
    </form>
  );
}

/** Messages from friends, shown on Today until they're dismissed. */
export function Cheers({ cheers, onDismiss }: { cheers: AppState['cheers']; onDismiss: () => void }) {
  if (!cheers.length) return null;
  return (
    <section className="card cheers">
      <ul>
        {cheers.map((cheer) => (
          <li key={cheer.id}>
            <p><strong>{cheer.fromName}</strong> {cheer.kind === 'nudge' ? 'nudged you' : 'cheered you on'}</p>
            <p className="message">{cheer.message}</p>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button type="button" onClick={onDismiss}>Got it</button>
        <Link to="/friends" className="text-button">Send one back</Link>
      </div>
    </section>
  );
}
