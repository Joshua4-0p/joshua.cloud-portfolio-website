'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { blogApi } from '@/lib/blog/api';
import { piiHits, slugify, validateForPublish } from '@/lib/blog/rules';
import type { AdminArticle } from '@/lib/blog/types';
import { button, ghost } from './AdminShell';
import type { Draft, Toast } from './Editor';

/** Bare host of the media CDN (NEXT_PUBLIC_MEDIA_CDN). */
export const MEDIA_HOST = process.env.NEXT_PUBLIC_MEDIA_CDN ?? '';
export type Meta = Pick<AdminArticle, 'status' | 'slug' | 'publishedAt' | 'hasUnpublishedChanges'>;
type Kind = 'publish' | 'unpublish' | 'delete';

/** Native modal <dialog>: the page behind is inert, Escape closes, focus returns to the opener. */
function Dialog({ title, confirm, onConfirm, onClose, children }: {
  title: string; confirm: string; onConfirm: () => void; onClose: () => void; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded border rule bg-ink p-6 text-bone backdrop:bg-ink/80">
      <h2 id={id} className="font-display text-4xl">{title}</h2>
      <div className="mt-4 space-y-4">{children}</div>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" className={ghost} onClick={() => ref.current?.close()}>Cancel</button>
        <button type="button" className={button} onClick={() => { onConfirm(); ref.current?.close(); }}>{confirm}</button>
      </div>
    </dialog>
  );
}

export default function PublishBar({ id, draft, meta, uploads, save, setMeta, toast }: {
  id: string; draft: Draft; meta: Meta; uploads: number;
  save: (forPublish?: boolean) => Promise<boolean>; setMeta: (m: Meta) => void; toast: Toast;
}) {
  const router = useRouter();
  const [errors, setErrors] = useState<string[]>([]);
  const [pii, setPii] = useState<string[]>([]);
  const [piiOk, setPiiOk] = useState(false);
  const [dialog, setDialog] = useState<Kind | null>(null);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const f = draft.fields;
  const path = `/admin/articles/${encodeURIComponent(id)}`;
  const everPublished = !!meta.publishedAt;

  /** The editor-side publish check; the Lambda runs validateForPublish again. */
  function check(): boolean {
    const r = validateForPublish(f, MEDIA_HOST);
    const errs = r.ok ? [] : r.errors;
    if (uploads) errs.unshift('Wait for the images to finish uploading.');
    const hits = piiHits([f.title, f.description, f.body].join('\n'));
    setErrors(errs);
    // The override covers one publish of these exact hits: a different set asks again.
    const same = hits.join() === pii.join();
    if (!same) setPiiOk(false);
    setPii(hits);
    return !errs.length && (!hits.length || (piiOk && same));
  }

  async function run(label: string, work: () => Promise<boolean>) {
    setBusy(true);
    try { if (await work()) toast(label); } finally { setBusy(false); }
  }

  const publish = (notifySubscribers: boolean, done: string) => run(done, async () => {
    // Publishing copies the server's draft: never while it is behind, offline or in conflict.
    if (!(await save(true))) return false;
    const r = await blogApi<{ slug: string }>(`${path}/publish`, { method: 'POST', auth: true, body: JSON.stringify({ notify: notifySubscribers }) });
    if (!r.ok) {
      const listed = (r.body as { errors?: unknown } | undefined)?.errors;
      if (Array.isArray(listed)) setErrors(listed.map(String));
      else toast(`Could not publish (${r.error}).`, true);
      return false;
    }
    setPii([]);
    setPiiOk(false); // the next publish or update checks again
    setMeta({ status: 'published', slug: r.data.slug, publishedAt: meta.publishedAt ?? new Date().toISOString(), hasUnpublishedChanges: false });
    return true;
  });

  const unpublish = () => run('Unpublished. The site is rebuilding.', async () => {
    const r = await blogApi(`${path}/unpublish`, { method: 'POST', auth: true });
    if (!r.ok) { toast(`Could not unpublish (${r.error}).`, true); return false; }
    setMeta({ ...meta, status: 'unlisted', hasUnpublishedChanges: false });
    return true;
  });

  const remove = () => run('Deleted.', async () => {
    const r = await blogApi(path, { method: 'DELETE', auth: true });
    if (!r.ok) { toast(`Could not delete (${r.error}).`, true); return false; }
    router.push('/');
    return true;
  });

  const live = meta.status === 'published';
  return (
    <div className="mt-10 border-t rule pt-6">
      {errors.length > 0 && (
        <div role="alert" className="mb-6 rounded border border-copper p-4">
          <p className="font-medium text-copper-hi">Fix these before publishing:</p>
          <ul className="mt-2 list-disc pl-5 text-sm">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}
      {pii.length > 0 && !errors.length && (
        <div role="alert" className="mb-6 rounded border border-copper p-4 text-sm">
          <p>This text may contain personal data ({pii.join(', ')}). Check it before publishing.</p>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={piiOk} onChange={(e) => setPiiOk(e.target.checked)} className="accent-copper" /> I checked it, publish anyway
          </label>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={ghost} disabled={busy} onClick={() => void run('Draft saved.', () => save())}>Save draft</button>
        {!live && (
          <button type="button" className={button} disabled={busy}
            onClick={() => { if (check()) { setNotify(!everPublished && !draft.originallyPublishedAt); setDialog('publish'); } }}>Publish</button>
        )}
        {live && meta.hasUnpublishedChanges && (
          <button type="button" className={button} disabled={busy}
            onClick={() => { if (check()) void publish(false, 'Published article updated. The site is rebuilding.'); }}>Update published article</button>
        )}
        {live && <button type="button" className={ghost} disabled={busy} onClick={() => setDialog('unpublish')}>Unpublish</button>}
        {!everPublished && meta.status === 'draft' && (
          <button type="button" className={`${ghost} ml-auto`} disabled={busy} onClick={() => setDialog('delete')}>Delete</button>
        )}
      </div>

      {dialog === 'publish' && (
        <Dialog title="Publish article" confirm="Publish now" onClose={() => setDialog(null)}
          onConfirm={() => void publish(notify, 'Published. The site is rebuilding; the page is live in a few minutes.')}>
          <p className="text-sm text-bone/80">Address{everPublished ? '' : ' (locked once published)'}:</p>
          <p className="break-all font-mono text-copper-hi">/blog/{meta.slug || slugify(f.title) || 'article'}/</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="accent-copper" /> Notify subscribers
          </label>
        </Dialog>
      )}
      {dialog === 'unpublish' && (
        <Dialog title="Unpublish article" confirm="Unpublish" onClose={() => setDialog(null)} onConfirm={() => void unpublish()}>
          <p className="text-sm text-bone/80">The page leaves the site at the next build. You can publish it again later.</p>
        </Dialog>
      )}
      {dialog === 'delete' && (
        <Dialog title="Delete article" confirm="Delete" onClose={() => setDialog(null)} onConfirm={() => void remove()}>
          <p className="text-sm text-bone/80">This draft and its text are deleted for good.</p>
        </Dialog>
      )}
    </div>
  );
}
