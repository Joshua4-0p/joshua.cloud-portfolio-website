'use client';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { blogApi } from '@/lib/blog/api';
import { renderComment } from '@/lib/blog/comment-markdown';
import { buildTree, replyTarget, timeAgo, type CommentNode } from '@/lib/blog/comments';
import { LIMITS } from '@/lib/blog/rules';
import { updateArticleStats } from '@/lib/blog/stats';
import type { CommentDTO } from '@/lib/blog/types';
import { hintGroups, parseSessionHint, readSessionEntry, subscribeSession, type SessionHint } from '@/lib/session-hint';
import ProfileCard, { Avatar } from './ProfileCard';
import SignInButton from './SignInButton';

type Page = { items: CommentDTO[]; cursor?: string };
type Fail = { status: number; error: string };
type Open = { kind: 'reply' | 'edit' | 'delete'; id: string } | null;

const button = 'min-h-11 rounded-full border rule px-4 font-mono text-xs tracking-wider hover:text-copper-hi aria-disabled:opacity-60';
const action = 'min-h-11 px-1 font-mono text-xs tracking-wider text-ash hover:text-copper-hi';
// Comment Markdown (paragraphs, bold, italic, code, links, lists, quotes). Code wraps rather than scrolls sideways.
const prose = 'mt-3 break-words leading-relaxed text-bone/90 [&>*+*]:mt-3 [&_a]:text-copper-hi [&_a]:underline [&_a]:underline-offset-4 '
  + '[&_code]:font-mono [&_code]:text-[0.9em] [&_code]:text-copper-hi [&_pre]:whitespace-pre-wrap [&_pre]:border [&_pre]:border-bone/15 '
  + '[&_pre]:bg-[#141416] [&_pre]:p-3 [&_pre_code]:text-bone [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 '
  + '[&_blockquote]:border-l-2 [&_blockquote]:border-copper [&_blockquote]:pl-3 [&_blockquote]:text-ash';
const exact = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const signIn = async () => (await import('@/lib/auth')).signIn(location.pathname + location.search + '#comments');

function problem(r: Fail, what: 'post' | 'edit' | 'delete'): string {
  if (r.status === 409) return 'This thread is full — start a new comment.';
  if (r.status === 429) return 'You are commenting too fast. Wait a minute, then try again.';
  if (r.status === 400) return what === 'post'
    ? 'Comments are 1–2,000 characters. If you were replying, that comment may have just been deleted.'
    : 'Comments are 1–2,000 characters.';
  if (r.status === 403) return what === 'post'
    ? 'Open your account page once to finish setting up your profile, then try again.'
    : 'You can only change your own comments.';
  if (r.status === 404) return what === 'post' ? 'This article is no longer open for comments.' : 'That comment is no longer there.';
  return 'That did not go through. Check your connection and try again.';
}

/**
 * Threaded comments (design §8.6, brief §7.2): the comment box on top, then the newest threads first, 10 per page with
 * "Load more". Replies are indented with a copper rule per level, up to 3; replying on level 3 adds a level-3 sibling
 * starting "@Name ". Your own comments can be edited or deleted (in-page confirm); the admin can delete any (the API
 * decides; the stored token's groups only decide whether the button shows). Every add/delete updates the page's
 * comment count (R7-9). Loaded lazily by CommentsSection, with the comment renderer (R7-5).
 */
export default function Comments({ articleId, slug }: { articleId: string; slug: string }) {
  const raw = useSyncExternalStore(subscribeSession, readSessionEntry, () => null);
  const me = parseSessionHint(raw);
  const admin = hintGroups(raw).includes('admin');
  const [items, setItems] = useState<CommentDTO[]>([]);
  const [cursor, setCursor] = useState<string | undefined>();
  const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'gone'>('loading');
  const [busy, setBusy] = useState(false); // a retry or "Load more" is in flight
  const [moreFailed, setMoreFailed] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null); // a comment id, or 'list'
  const request = useRef(0); // only the latest page request may change the list
  const linked = useRef(false);
  const tree = useMemo(() => buildTree(items), [items]);
  const path = `/blog/articles/${encodeURIComponent(articleId)}/comments`;

  async function load(after?: string) {
    const n = ++request.current;
    setBusy(true);
    const r = await blogApi<Page>(after ? `${path}?cursor=${encodeURIComponent(after)}` : path, { timeoutMs: 8000 });
    if (n !== request.current) return;
    setBusy(false);
    if (!r.ok) {
      if (after) setMoreFailed(true);
      else setStatus(r.status === 404 ? 'gone' : 'error');
      return;
    }
    const roots = new Set(items.filter((c) => c.depth === 1).map((c) => c.id));
    const first = buildTree(r.data.items).find((c) => !roots.has(c.id));
    if (after || status === 'error') focusNext.current = after && first ? first.id : 'list'; // never leave focus on a removed button
    setItems((old) => (after ? [...old, ...r.data.items] : r.data.items));
    setCursor(r.data.cursor);
    setMoreFailed(false);
    setStatus('ready');
  }

  useEffect(() => {
    let live = true;
    const n = ++request.current;
    blogApi<Page>(path, { timeoutMs: 8000 }).then((r) => {
      if (!live || n !== request.current) return;
      if (!r.ok) return setStatus(r.status === 404 ? 'gone' : 'error');
      setItems(r.data.items);
      setCursor(r.data.cursor);
      setStatus('ready');
    });
    return () => { live = false; };
  }, [path]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // After each render: move focus where an action asked, and once, go to a linked #comment-<id> on the loaded page.
  useEffect(() => {
    const f = focusNext.current;
    if (f) {
      focusNext.current = null;
      (f === 'list' ? list.current : document.getElementById(`comment-${f}`))?.focus();
    }
    if (status !== 'ready' || linked.current) return;
    linked.current = true;
    const target = location.hash.startsWith('#comment-') ? document.getElementById(location.hash.slice(1)) : null;
    if (target) { target.scrollIntoView({ block: 'center' }); target.focus({ preventScroll: true }); }
  });

  const signedOut = (r: Fail) => {
    if (r.status !== 401) return false;
    signIn().catch(() => setToast('Sign-in could not start. Try again.'));
    return true;
  };

  async function post(body: string, parentId?: string): Promise<string | null> {
    const r = await blogApi<CommentDTO>(path, { method: 'POST', auth: true, timeoutMs: 8000, body: JSON.stringify({ body, ...(parentId ? { parentId } : {}) }) });
    if (!r.ok) return signedOut(r) ? 'Please sign in again.' : problem(r, 'post');
    setItems((old) => [...old, r.data]);
    updateArticleStats(slug, (s) => ({ comments: s.comments + 1 }));
    focusNext.current = r.data.id;
    setOpen(null);
    setToast(parentId ? 'Reply posted' : 'Comment posted');
    return null;
  }

  async function edit(id: string, body: string): Promise<string | null> {
    const r = await blogApi<CommentDTO>(`/comments/${encodeURIComponent(articleId)}/${encodeURIComponent(id)}`, {
      method: 'PATCH', auth: true, timeoutMs: 8000, body: JSON.stringify({ body }),
    });
    if (!r.ok) return signedOut(r) ? 'Please sign in again.' : problem(r, 'edit');
    setItems((old) => old.map((c) => (c.id === id ? r.data : c)));
    focusNext.current = id;
    setOpen(null);
    setToast('Comment updated');
    return null;
  }

  async function remove(node: CommentNode): Promise<string | null> {
    const r = await blogApi<{ deleted: boolean }>(`/comments/${encodeURIComponent(articleId)}/${encodeURIComponent(node.id)}`, { method: 'DELETE', auth: true, timeoutMs: 8000 });
    if (!r.ok) return signedOut(r) ? 'Please sign in again.' : problem(r, 'delete');
    // The API says whether it kept a "[deleted]" placeholder (the comment has replies, maybe ones not loaded here).
    const kept = r.data?.deleted === true;
    setItems((old) => (kept
      ? old.map((c) => (c.id === node.id ? { ...c, body: '', author: null, deleted: true, updatedAt: undefined } : c))
      : old.filter((c) => c.id !== node.id)));
    updateArticleStats(slug, (s) => ({ comments: Math.max(0, s.comments - 1) }));
    focusNext.current = kept ? node.id : node.parentId ?? 'list';
    setOpen(null);
    setToast('Comment deleted');
    return null;
  }

  // Closing a reply/edit box or a delete confirm puts focus back on its comment.
  const close = (id: string) => { focusNext.current = id; setOpen(null); };
  const ctx: Ctx = { me, admin, open, setOpen, close, post, edit, remove };
  return (
    <div className="mt-6">
      {me
        ? <CommentForm label="Add a comment" submitLabel="Post comment" onSubmit={(b) => post(b)} />
        : (
          <p className="flex flex-wrap items-center gap-4 text-ash">
            <SignInButton returnTo={`${location.pathname}#comments`} className={button}>Sign in to comment</SignInButton>
            <span>Readers can read every thread; sign in to join in.</span>
          </p>
        )}
      <div ref={list} tabIndex={-1} aria-label="Comments" role="region" className="mt-8 outline-none" aria-busy={status === 'loading'}>
        <div aria-live="polite">
          {status === 'loading' && <p className="text-ash">Loading comments…</p>}
          {status === 'ready' && !tree.length && <p className="text-ash">No comments yet — start the conversation.</p>}
          {status === 'gone' && <p className="text-ash">This article is no longer open for comments.</p>}
          {status === 'error' && <p className="text-copper-hi">Comments could not be loaded.</p>}
        </div>
        {status === 'error' && (
          // aria-disabled, not disabled: a disabled button would drop the keyboard focus while it loads
          <button type="button" className={`mt-3 ${button}`} aria-disabled={busy} onClick={() => { if (!busy) load(); }}>
            {busy ? 'Loading…' : 'Try again'}
          </button>
        )}
        {tree.length > 0 && <ol className="divide-y divide-bone/10">{tree.map((n) => <CommentItem key={n.id} node={n} ctx={ctx} />)}</ol>}
        {status === 'ready' && cursor && (
          <div className="mt-6">
            <button type="button" className={button} aria-disabled={busy} onClick={() => { if (!busy) load(cursor); }}>
              {busy ? 'Loading…' : moreFailed ? 'Try again' : 'Load more comments'}
            </button>
            <p role="alert" className="mt-2 text-copper-hi empty:mt-0">{moreFailed ? 'More comments could not be loaded.' : ''}</p>
          </div>
        )}
      </div>
      {/* Always in the tree (an empty live region has no size), styled like the like button's message. */}
      <p role="status" className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full bg-bone px-3 py-1.5 font-mono text-xs text-ink empty:p-0 lg:bottom-8">{toast}</p>
    </div>
  );
}

type Ctx = {
  me: SessionHint | null;
  admin: boolean;
  open: Open;
  setOpen: (o: Open) => void;
  close: (id: string) => void;
  post: (body: string, parentId?: string) => Promise<string | null>;
  edit: (id: string, body: string) => Promise<string | null>;
  remove: (node: CommentNode) => Promise<string | null>;
};

function CommentItem({ node, ctx }: { node: CommentNode; ctx: Ctx }) {
  const { me, admin, open, setOpen } = ctx;
  const name = node.author?.name ?? 'Deleted user';
  const own = !!me && !node.deleted && node.author?.sub === me.sub;
  const is = (kind: NonNullable<Open>['kind']) => open?.kind === kind && open.id === node.id;
  const target = replyTarget(node, name);
  // Parsed once per body, not on every re-render (a toast re-renders the whole list).
  const html = useMemo(() => renderComment(node.body), [node.body]);
  return (
    <li className="py-5 first:pt-0">
      <article id={`comment-${node.id}`} tabIndex={-1} aria-label={node.deleted ? 'Deleted comment' : `Comment by ${name}`}
        className="scroll-mt-32 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-copper">
        {node.deleted ? <p className="font-mono text-sm text-ash">[deleted]</p> : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              {node.author
                ? (
                  <ProfileCard sub={node.author.sub} profile={node.author}>
                    <span className="flex items-center gap-3">
                      <Avatar name={name} picture={node.author.picture} className="h-9 w-9 text-xs" />
                      <span className="block min-w-0">
                        <span className="block break-words font-medium">{name}</span>
                        {node.author.headline && <span className="block break-words text-sm text-ash">{node.author.headline}</span>}
                      </span>
                    </span>
                  </ProfileCard>
                )
                : <span className="flex items-center gap-3 text-ash"><Avatar className="h-9 w-9 text-xs" />Deleted user</span>}
              <p className="font-mono text-xs text-ash">
                <time dateTime={node.createdAt} title={exact(node.createdAt)}>{timeAgo(node.createdAt)}</time>
                {node.updatedAt && <> · <span title={`Edited ${exact(node.updatedAt)}`}>edited</span></>}
              </p>
            </div>
            {is('edit')
              ? <CommentForm label="Edit your comment" initial={node.body} submitLabel="Save" busyLabel="Saving…" autoFocus
                  onSubmit={(b) => ctx.edit(node.id, b)} onCancel={() => ctx.close(node.id)} />
              : <div className={prose} dangerouslySetInnerHTML={{ __html: html }} />}
            {!is('edit') && me && (
              <div className="mt-2 flex flex-wrap gap-x-4">
                <button type="button" className={action} aria-expanded={is('reply')} onClick={() => setOpen(is('reply') ? null : { kind: 'reply', id: node.id })}>
                  Reply<span className="sr-only"> to {name}</span>
                </button>
                {own && <button type="button" className={action} onClick={() => setOpen({ kind: 'edit', id: node.id })}>Edit<span className="sr-only"> your comment</span></button>}
                {(own || admin) && (
                  <button type="button" className={action} onClick={() => setOpen({ kind: 'delete', id: node.id })}>
                    Delete<span className="sr-only">{own ? ' your comment' : ` comment by ${name}`}</span>
                  </button>
                )}
              </div>
            )}
            {is('delete') && <ConfirmDelete onConfirm={() => ctx.remove(node)} onCancel={() => ctx.close(node.id)} />}
            {is('reply') && (
              <CommentForm label={`Reply to ${name}`} initial={target.prefix} submitLabel="Post reply" autoFocus
                onSubmit={(b) => ctx.post(b, target.parentId)} onCancel={() => ctx.close(node.id)} />
            )}
          </>
        )}
      </article>
      {node.replies.length > 0 && (
        <ol className="mt-5 space-y-5 border-l-2 border-copper/50 pl-4 sm:pl-6">
          {node.replies.map((r) => <CommentItem key={r.id} node={r} ctx={ctx} />)}
        </ol>
      )}
    </li>
  );
}

/** In-page confirm (no window.confirm): Cancel takes focus, so Enter by habit does not delete. */
function ConfirmDelete({ onConfirm, onCancel }: { onConfirm: () => Promise<string | null>; onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    const p = await onConfirm();
    setBusy(false);
    if (p) setError(p);
  }
  return (
    <div role="group" aria-label="Confirm delete" className="mt-3 rounded-2xl border border-copper/40 p-4"
      onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
      <p className="text-bone">Delete this comment? This cannot be undone.</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" className={`${button} bg-copper text-ink hover:bg-copper-hi hover:text-ink`} aria-disabled={busy} onClick={confirm}>
          {busy ? 'Deleting…' : 'Delete'}
        </button>
        <button ref={cancel} type="button" className={button} onClick={onCancel}>Cancel</button>
      </div>
      <p role="alert" className="mt-2 text-copper-hi empty:mt-0">{error}</p>
    </div>
  );
}

/** A labelled comment box with a character counter; errors are announced and keep the text. Escape cancels a reply/edit. */
function CommentForm({ label, initial = '', submitLabel, busyLabel = 'Posting…', autoFocus, onSubmit, onCancel }: {
  label: string; initial?: string; submitLabel: string; busyLabel?: string; autoFocus?: boolean;
  onSubmit: (body: string) => Promise<string | null>; onCancel?: () => void;
}) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  useEffect(() => {
    const a = area.current;
    if (autoFocus && a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
  }, [autoFocus]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const body = text.trim();
    if (!body) { setError('Write something first.'); area.current?.focus(); return; }
    setBusy(true);
    setError('');
    const p = await onSubmit(body);
    setBusy(false);
    if (p) { setError(p); area.current?.focus(); } else if (!onCancel) setText(''); // the top box empties; a reply/edit box closes
  }
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && onCancel) { e.stopPropagation(); onCancel(); } };

  return (
    <form onSubmit={submit} onKeyDown={key} noValidate className="mt-4">
      <label htmlFor={`${id}-text`} className="font-mono text-xs uppercase tracking-[0.2em] text-ash">{label}</label>
      <textarea id={`${id}-text`} ref={area} value={text} onChange={(e) => setText(e.target.value)} maxLength={LIMITS.commentChars} rows={4}
        aria-describedby={`${id}-hint ${id}-count`} aria-invalid={error ? true : undefined}
        className="mt-2 block w-full resize-y rounded-2xl border border-bone/20 bg-ink p-4 text-bone placeholder:text-ash focus:border-copper focus:outline-none" />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs text-ash">
          <span id={`${id}-hint`}>Markdown: **bold**, *italic*, `code`, links. </span>
          <span id={`${id}-count`}>{text.length} / {LIMITS.commentChars}<span className="sr-only"> characters</span></span>
        </p>
        <div className="flex gap-3">
          {onCancel && <button type="button" className={button} onClick={onCancel}>Cancel</button>}
          <button type="submit" className={`${button} border-copper bg-copper text-ink hover:bg-copper-hi hover:text-ink`} aria-disabled={busy}>
            {busy ? busyLabel : submitLabel}
          </button>
        </div>
      </div>
      <p role="alert" className="mt-2 text-copper-hi empty:mt-0">{error}</p>
    </form>
  );
}
