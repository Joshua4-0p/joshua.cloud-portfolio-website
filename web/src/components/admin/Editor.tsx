'use client';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { adminPost, blogApi } from '@/lib/blog/api';
import { createAutosave, readLocal, removeLocal, writeLocal, type Autosave, type SaveResult, type SaveStatus } from '@/lib/blog/autosave';
import { uploadImage } from '@/lib/blog/images';
import { renderArticle } from '@/lib/blog/markdown';
import { countWords, imageKinds, imageMatches, isMediaUrl, LIMITS } from '@/lib/blog/rules';
import { applyFormat, insertAt, type Edit, type Format } from '@/lib/blog/toolbar';
import type { AdminArticle, ArticleFields } from '@/lib/blog/types';
import ArticleBody from '@/components/blog/ArticleBody';
import { ghost } from './AdminShell';
import { badge } from './ArticleList';
import Toolbar from './Toolbar';
import TagInput from './TagInput';
import CategoryPicker from './CategoryPicker';
import SeriesPicker from './SeriesPicker';
import PublishBar, { MEDIA_HOST, type Meta } from './PublishBar';
import SaveIndicator from './SaveIndicator';
import ConflictDialog from './ConflictDialog';
import RestorePrompt from './RestorePrompt';

/** Everything the owner edits: the unit autosave stores and PUTs. */
export interface Draft { fields: ArticleFields; originallyPublishedAt: string }
export type Toast = (text: string, error?: boolean) => void;

/** The device copy of a new article until its POST returns an id. */
const NEW_KEY = 'blog.draft.new';
const EMPTY: Draft = { fields: { title: '', description: '', body: '', categories: [], tags: [] }, originallyPublishedAt: '' };
const articlePath = (id: string) => `/admin/articles/${encodeURIComponent(id)}`;
/** Key-order-independent JSON, to tell whether the device copy differs from the server's draft. */
const canon = (v: unknown) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const toDraft = (a: AdminArticle): Draft => {
  const fields: ArticleFields & { savedAt?: string } = { ...a.draft };
  delete fields.savedAt;
  return { fields, originallyPublishedAt: a.originallyPublishedAt?.slice(0, 10) ?? '' };
};
const putDraft = async (id: string, d: Draft, version: number): Promise<SaveResult> => {
  const r = await blogApi<{ version: number; savedAt: string }>(articlePath(id), {
    method: 'PUT', auth: true, ifMatch: version,
    body: JSON.stringify({ fields: d.fields, originallyPublishedAt: d.originallyPublishedAt || null }),
  });
  return r.ok ? { ok: true, ...r.data } : { ok: false, status: r.status, error: r.error, current: (r.body as { current?: AdminArticle } | undefined)?.current };
};

/** Images (body and cover) not on the media CDN: what "Copy to my storage" imports. */
const offsiteImages = (cover: string | undefined, webImages: string[]) =>
  [...new Set([cover, ...webImages])].filter((u): u is string => !!u && !isMediaUrl(u, MEDIA_HOST));

const field = 'mt-2 w-full rounded border rule bg-transparent px-3 py-2';
const label = 'font-mono text-xs tracking-[0.1em] text-ash';
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';
/** `id` null = a new article: the first edit creates it (POST) and only then replaces the URL with ?id=. */
export default function Editor({ id: openId, onCreate }: { id: string | null; onCreate?: (id: string) => void }) {
  const [id, setId] = useState(openId);
  const [draft, setDraft] = useState<Draft | null>(openId ? null : EMPTY);
  const [meta, setMeta] = useState<Meta | null>(openId ? null : { status: 'draft', slug: '', hasUnpublishedChanges: false });
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState<{ status: SaveStatus; savedAt?: string }>({ status: 'saved' });
  const [conflict, setConflict] = useState<{ theirs: AdminArticle; open: boolean } | null>(null);
  // A new article's device copy (kept before its POST returned) is offered again on the next ?new=1.
  const [restore, setRestore] = useState<{ local: Draft; older: boolean } | null>(() => {
    const local = openId ? null : readLocal<Draft>(NEW_KEY);
    return local && { local: local.fields, older: false };
  });
  const [uploads, setUploads] = useState(0);
  const [copying, setCopying] = useState(false);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [toastMsg, setToastMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const ref = useRef<Draft | null>(openId ? null : EMPTY);
  const auto = useRef<Autosave<Draft> | null>(null);
  const created = useRef<Promise<string | null> | null>(openId ? Promise.resolve(openId) : null);
  const gone = useRef(false);
  const createRetry = useRef<{ timer?: ReturnType<typeof setTimeout>; tries: number }>({ tries: 0 });
  const pending = useRef(new Set<string>()); // upload placeholders in flight
  const ta = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const localInput = useRef<HTMLInputElement>(null);
  const localPath = useRef(''); // the local image path the "Upload this image" picker replaces
  const uid = useId();

  const toast: Toast = (text, error) => setToastMsg({ text, error });

  function load(a: AdminArticle): Draft {
    ref.current = toDraft(a);
    setDraft(ref.current);
    setMeta({ status: a.status, slug: a.slug, publishedAt: a.publishedAt, hasUnpublishedChanges: a.hasUnpublishedChanges });
    return ref.current;
  }

  /** The autosave instance owns the version and is the only thing that PUTs the draft. */
  function start(articleId: string, version: number) {
    const a = createAutosave<Draft>({ key: `blog.draft.${articleId}`, version, save: (d, v) => putDraft(articleId, d, v) });
    a.onStatus((status, info) => {
      setSaving((s) => ({ status, savedAt: info?.savedAt ?? s.savedAt }));
      if (info?.current) setConflict({ theirs: info.current, open: true });
      if (info?.error) toast(`Could not save the draft (${info.error}). It is kept on this device.`, true);
    });
    auto.current = a;
    return a;
  }

  useEffect(() => {
    gone.current = false; // StrictMode remounts after a simulated unmount
    const retry = createRetry.current;
    return () => { gone.current = true; clearTimeout(retry.timer); retry.timer = undefined; auto.current?.dispose(); };
  }, []);

  useEffect(() => {
    if (!openId) return;
    let live = true;
    void blogApi<AdminArticle>(articlePath(openId), { auth: true }).then((r) => {
      if (!live) return;
      if (!r.ok) return setLoadError(true);
      const server = load(r.data);
      const a = start(openId, r.data.version);
      setSaving({ status: 'saved', savedAt: r.data.draft.savedAt });
      // Offered whenever the device copy differs: the base version, not the device clock, says whether it is stale.
      const local = a.pendingLocal();
      if (local && canon(local.fields) !== canon(server)) setRestore({ local: local.fields, older: (local.version ?? 0) < r.data.version });
      else if (local) a.forget();
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per opened article; load/start only set state
  }, [openId]);

  /** The article's id; a new article is created by its first edit. Edits made meanwhile stay in `ref` and are saved after. */
  function ensureId(): Promise<string | null> {
    return (created.current ??= blogApi<AdminArticle>('/admin/articles', { method: 'POST', auth: true, body: '{}' }).then((r) => {
      if (gone.current) return null;
      if (!r.ok) {
        // One retry chain with backoff (2/4/8 s, capped at 30 s), whatever the typing does meanwhile.
        created.current = null;
        setSaving({ status: r.status === 0 ? 'offline' : 'error' });
        const retry = createRetry.current;
        clearTimeout(retry.timer);
        retry.timer = setTimeout(() => { retry.timer = undefined; void ensureId(); }, Math.min(2000 * 2 ** retry.tries++, 30_000));
        return null;
      }
      const a = start(r.data.id, r.data.version);
      setId(r.data.id);
      onCreate?.(r.data.id);
      // Not router.replace: the page keys the Editor on its id, and a remount would drop what is being typed.
      history.replaceState(null, '', `?id=${encodeURIComponent(r.data.id)}`);
      a.change(ref.current!);
      removeLocal(NEW_KEY); // now under blog.draft.<id>
      return r.data.id;
    }));
  }

  /** The one change path: every edit to any field goes through here. */
  function edit(patch: Partial<ArticleFields>, originallyPublishedAt?: string) {
    const cur = ref.current!;
    commit({ fields: { ...cur.fields, ...patch }, originallyPublishedAt: originallyPublishedAt ?? cur.originallyPublishedAt });
  }
  function commit(next: Draft) {
    ref.current = next;
    setDraft(next);
    setMeta((m) => (m?.status === 'published' ? { ...m, hasUnpublishedChanges: true } : m));
    if (auto.current) return auto.current.change(next);
    writeLocal(NEW_KEY, { fields: next, at: Date.now() }); // safe on the device before the article exists
    if (created.current || createRetry.current.timer) return; // a POST is in flight or a retry is pending
    setSaving({ status: 'dirty' });
    void ensureId();
  }

  /**
   * "Save draft" and the save before publishing: the same queue as autosave, so two PUTs never race.
   * Typing during the flush leaves 'dirty': fine for Save draft (which then says so itself and returns false, so the
   * caller adds no "Draft saved."); publishing flushes again (bounded) and needs 'saved'.
   */
  async function save(forPublish = false): Promise<boolean> {
    const a = auto.current;
    if (!a) return false;
    await a.flush();
    for (let i = 0; forPublish && i < 3 && (a.status() === 'dirty' || a.status() === 'saving'); i++) await a.flush();
    const s = a.status();
    if (s === 'saved') return true;
    if (!forPublish && s === 'dirty') toast('Draft saved; saving your latest changes…');
    else if (s === 'conflict') setConflict((c) => c && { ...c, open: true });
    else toast(forPublish && s === 'dirty' ? 'Still saving your latest changes. Try again in a moment.'
      : s === 'failed' ? 'Could not save the draft. It is kept on this device.'
        : 'Could not save the draft. It is kept on this device and saving retries automatically.', true);
    return false;
  }

  /** Discard hides the prompt; it deletes the device copy only when nothing newer is waiting to be saved. */
  function discard() {
    setRestore(null);
    if (saving.status !== 'saved') return;
    if (auto.current) auto.current.forget();
    else removeLocal(NEW_KEY);
  }

  async function resolve(choice: 'mine' | 'theirs') {
    const theirs = conflict!.theirs;
    setConflict(null);
    if (choice === 'theirs') load(theirs);
    await auto.current!.resolveConflict(choice);
  }

  // Leaving with anything the server doesn't have asks first.
  useEffect(() => {
    if (saving.status === 'saved') return;
    const stay = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    addEventListener('beforeunload', stay);
    return () => removeEventListener('beforeunload', stay);
  }, [saving.status]);

  /** Applies a toolbar edit to the textarea as one undoable insertText; setRangeText if execCommand is unavailable. */
  function apply(r: Edit) {
    const t = ta.current!, old = t.value;
    let p = 0, s = 0;
    while (p < old.length && p < r.text.length && old[p] === r.text[p]) p++;
    while (s < old.length - p && s < r.text.length - p && old[old.length - 1 - s] === r.text[r.text.length - 1 - s]) s++;
    const ins = r.text.slice(p, r.text.length - s);
    t.focus();
    if (p !== old.length - s || ins) {
      t.setSelectionRange(p, old.length - s);
      // insertText fires `input`, so onChange → edit() records it.
      if (!document.execCommand(ins ? 'insertText' : 'delete', false, ins)) {
        t.setRangeText(ins, p, old.length - s, 'end');
        edit({ body: t.value });
      }
    }
    t.setSelectionRange(r.selStart, r.selEnd);
  }

  /** Replaces body[i, end) with `to`, keeping the owner's cursor where it was. */
  function spliceBody(i: number, end: number, to: string) {
    const t = ta.current!, d = to.length - (end - i);
    const fix = (x: number) => (x >= end ? x + d : x > i ? i + to.length : x);
    const [a, b] = [fix(t.selectionStart), fix(t.selectionEnd)];
    t.setRangeText(to, i, end);
    t.setSelectionRange(a, b);
    edit({ body: t.value });
  }

  /** Swaps an upload placeholder wherever it now is. */
  function replaceInBody(from: string, to: string) {
    const i = ta.current!.value.indexOf(from);
    if (i >= 0) spliceBody(i, i + from.length, to);
  }

  /** After the focused banner button disappears: back to the body, unless the owner has already moved on. */
  function refocus() {
    if (!document.activeElement || document.activeElement === document.body) ta.current?.focus();
  }

  /** Points every Markdown image (outside code) with exactly this URL at `to`; last first, so earlier offsets stay valid. */
  function swapImage(from: string, to: string) {
    for (const m of imageMatches(ta.current!.value).reverse()) if (m.url === from) spliceBody(m.start, m.end, to);
  }

  /** "Copy to my storage": each off-CDN image (body and cover) through /admin/images/import; one failure stops none. */
  async function copyToStorage() {
    const { coverImage, body } = ref.current!.fields;
    const urls = offsiteImages(coverImage, imageKinds(body).webImages);
    setCopying(true);
    setUploads((n) => n + 1);
    const aid = await ensureId();
    const failed: string[] = [];
    await Promise.all(urls.map(async (u) => {
      try {
        if (!aid) throw new Error('no article');
        // The import fetches https only: an http:// image is tried at its https address.
        const { publicUrl } = await adminPost('/admin/images/import', { articleId: aid, url: u.replace(/^http:/i, 'https:') }) as { publicUrl: string };
        if (ref.current!.fields.coverImage === u) edit({ coverImage: publicUrl });
        swapImage(u, publicUrl);
      } catch { failed.push(u); }
    }));
    setCopying(false);
    setUploads((n) => n - 1);
    if (!failed.length) refocus(); // the button is gone with the banner line
    toast(failed.length
      ? `Could not copy ${failed.length} of ${urls.length} images: ${failed.join(', ')}. Upload them yourself or remove them.`
      : `Copied ${urls.length} image${urls.length === 1 ? '' : 's'} to your storage.`, failed.length > 0);
  }

  function format(f: Format) {
    const t = ta.current!;
    const opts: { url?: string; lang?: string } = {};
    if (f === 'link') { const url = prompt('Link URL', 'https://'); if (url === null) return; opts.url = url.trim(); }
    if (f === 'codeblock') { const lang = prompt('Code language (optional, e.g. ts, bash, python)', ''); if (lang === null) return; opts.lang = lang.trim(); }
    apply(applyFormat(t.value, t.selectionStart, t.selectionEnd, f, opts));
  }

  function insertImages(files: File[]) {
    if (restore) return; // the editor is paused: a drop must not overwrite the offered device copy
    for (const file of files) {
      // Unique per upload: same-name files (two pasted image.png) must each come back to their own spot.
      let ph = `![Uploading ${file.name}…]()`;
      for (let n = 2; pending.current.has(ph) || ta.current!.value.includes(ph); n++) ph = `![Uploading ${file.name} (${n})…]()`;
      pending.current.add(ph);
      apply(insertAt(ta.current!.value, ta.current!.selectionEnd, ph));
      setUploads((n) => n + 1);
      ensureId().then((aid) => (aid ? uploadImage(aid, file, adminPost) : Promise.reject(new Error('Could not create the article. Try again.'))))
        .then(({ publicUrl, alt }) => replaceInBody(ph, `![${alt.replace(/[[\]]/g, '')}](${publicUrl})`),
          (e: Error) => { replaceInBody(ph, ''); toast(e.message, true); })
        .finally(() => { pending.current.delete(ph); setUploads((n) => n - 1); });
    }
  }

  /** Uploads one image, then hands its public URL to `place` (the cover, or a local path in the body). */
  async function uploadOne(file: File, place: (publicUrl: string) => void) {
    setUploads((n) => n + 1);
    try {
      const aid = await ensureId();
      if (!aid) throw new Error('Could not create the article. Try again.');
      place((await uploadImage(aid, file, adminPost)).publicUrl);
    }
    catch (e) { toast((e as Error).message, true); }
    finally { setUploads((n) => n - 1); }
  }

  function onBodyKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    const f: Format | null = k === 'b' ? 'bold' : k === 'i' ? 'italic' : k === 'k' ? (e.shiftKey ? 'codeblock' : 'link') : null;
    if (f) { e.preventDefault(); format(f); }
  }

  function onTabKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = tab === 'write' ? 'preview' : 'write';
    setTab(next);
    document.getElementById(`${uid}-${next}-tab`)?.focus();
  }

  const body = draft?.fields.body ?? '';
  const html = useMemo(() => (tab === 'preview' ? renderArticle(body, { mediaHost: MEDIA_HOST }) : ''), [tab, body]);

  // Plain <a> links out of the editor: a full page load, so leaving with unsaved changes asks first (beforeunload).
  // eslint-disable-next-line @next/next/no-html-link-for-pages
  if (loadError) return <p role="alert" className="text-copper-hi">Could not load this article. <a href="/#articles" className="underline">Back to articles</a></p>;
  if (!draft || !meta) return <p className="text-bone/70" aria-live="polite">Loading the article…</p>;
  const f = draft.fields;
  const words = countWords(f.description);
  const bytes = new TextEncoder().encode(f.body).length;
  const cover = f.coverImage;
  const { webImages, localImages } = imageKinds(f.body);
  const offsite = offsiteImages(cover, webImages);

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="sr-only">Edit article</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- see above */}
        <a href="/#articles" className="font-mono text-sm hover:text-copper-hi">← Articles</a>
        <span data-testid="status-badge" className="rounded-full border border-copper/50 px-3 py-1 font-mono text-xs text-copper-hi">{badge(meta)}</span>
      </div>
      {restore && (
        <RestorePrompt local={restore.local} older={restore.older} onDiscard={discard}
          onRestore={() => { setRestore(null); commit(restore.local); }} />
      )}
      {/* Nothing is editable until the owner chooses: an edit would overwrite the offered device copy, which a reload then loses. */}
      <fieldset disabled={!!restore} className="m-0 min-w-0 border-0 p-0">
      {(offsite.length > 0 || localImages.length > 0) && (
        <div className="mt-6 space-y-3 rounded border border-dashed border-copper px-4 py-3 text-sm">
          {offsite.length > 0 && (
            <p className="flex flex-wrap items-center gap-3">
              {offsite.length} {offsite.length === 1 ? 'image is' : 'images are'} hosted elsewhere —
              <button type="button" className={ghost} disabled={copying} onClick={() => void copyToStorage()}>
                {copying ? 'Copying…' : 'Copy to my storage'}
              </button>
            </p>
          )}
          {localImages.length > 0 && (
            <ul aria-label="Images with a local path" className="space-y-2">
              {localImages.map((p) => (
                <li key={p} className="flex flex-wrap items-center gap-3">
                  <code className="break-all font-mono">{p}</code>
                  <button type="button" className={ghost} aria-label={`Upload this image: ${p}`}
                    onClick={() => { localPath.current = p; localInput.current?.click(); }}>Upload this image</button>
                </li>
              ))}
            </ul>
          )}
          <input ref={localInput} type="file" accept={IMAGE_TYPES} hidden onChange={(e) => {
            const file = e.target.files?.[0], path = localPath.current;
            e.target.value = '';
            if (file) void uploadOne(file, (url) => { swapImage(path, url); refocus(); }); // its picker is gone
          }} />
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Editor mode" className="flex gap-2 font-mono text-sm">
          {(['write', 'preview'] as const).map((t) => (
            <button key={t} type="button" role="tab" id={`${uid}-${t}-tab`} aria-controls={`${uid}-${t}`} aria-selected={tab === t}
              tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)} onKeyDown={onTabKey}
              className={`rounded-full border px-4 py-2 capitalize ${tab === t ? 'border-copper bg-copper/15 text-copper-hi' : 'rule hover:border-copper'}`}>{t}</button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <SaveIndicator status={saving.status} savedAt={saving.savedAt} />
          {conflict && !conflict.open && <button type="button" className="underline hover:text-copper-hi" onClick={() => setConflict({ ...conflict, open: true })}>Resolve</button>}
        </div>
      </div>

      <div role="tabpanel" id={`${uid}-write`} aria-labelledby={`${uid}-write-tab`} hidden={tab !== 'write'} className="mt-6 space-y-6">
        <div>
          <p className={label}>Cover image (optional)</p>
          {cover && (isMediaUrl(cover, MEDIA_HOST)
            ? <img src={cover} alt="Cover" className="mt-2 max-h-48 rounded border rule" />
            : <p className="mt-2 inline-block border border-dashed border-copper px-3 py-2 font-mono text-sm text-copper-hi">Cover hosted elsewhere (copy it to your storage above)</p>)}
          <div className="mt-2 flex gap-2">
            <button type="button" className={ghost} onClick={() => coverInput.current?.click()}>{cover ? 'Replace cover' : 'Upload cover'}</button>
            {cover && <button type="button" className={ghost} onClick={() => edit({ coverImage: undefined })}>Remove cover</button>}
          </div>
          <input ref={coverInput} type="file" accept={IMAGE_TYPES} hidden
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void uploadOne(file, (coverImage) => edit({ coverImage })); }} />
        </div>

        <label className="block">
          <span className={label}>Title</span>
          <input value={f.title} maxLength={LIMITS.titleChars} onChange={(e) => edit({ title: e.target.value })}
            className={`${field} font-display text-3xl`} aria-describedby={`${uid}-tc`} />
          <span id={`${uid}-tc`} className="mt-1 block text-right font-mono text-xs text-ash">{f.title.length} / {LIMITS.titleChars}</span>
        </label>

        <label className="block">
          <span className={label}>Description</span>
          <textarea value={f.description} rows={3} maxLength={LIMITS.descriptionChars} onChange={(e) => edit({ description: e.target.value })} className={field}
            aria-describedby={`${uid}-dc`} aria-invalid={words > LIMITS.descriptionWords || undefined} />
          <span id={`${uid}-dc`} className={`mt-1 block text-right font-mono text-xs ${words > LIMITS.descriptionWords ? 'text-copper-hi' : 'text-ash'}`}>
            {words} / {LIMITS.descriptionWords} words
          </span>
        </label>

        <div>
          <Toolbar onFormat={format} onImage={() => imageInput.current?.click()} />
          <input ref={imageInput} type="file" accept={IMAGE_TYPES} multiple hidden
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; insertImages(files); }} />
          <textarea ref={ta} aria-label="Article body" value={f.body} rows={24} spellCheck
            onChange={(e) => edit({ body: e.target.value })} onKeyDown={onBodyKey}
            onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); insertImages(files); } }}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
            onDrop={(e) => { const files = [...e.dataTransfer.files]; if (files.length) { e.preventDefault(); insertImages(files); } }}
            className={`${field} mt-0 rounded-t-none font-mono text-sm leading-relaxed`} />
          <span className={`mt-1 block text-right font-mono text-xs ${bytes > LIMITS.bodyBytes ? 'text-copper-hi' : 'text-ash'}`}>{Math.ceil(bytes / 1000)} / {LIMITS.bodyBytes / 1000} KB</span>
        </div>
      </div>

      <div role="tabpanel" id={`${uid}-preview`} aria-labelledby={`${uid}-preview-tab`} hidden={tab !== 'preview'} className="mt-6">
        {tab === 'preview' && (
          <>
            {cover && isMediaUrl(cover, MEDIA_HOST) && <img src={cover} alt="" className="mb-8 w-full rounded" />}
            <p className="font-display text-[clamp(40px,6vw,72px)]">{f.title || 'Untitled'}</p>
            {f.description && <p className="mt-4 text-lg text-bone/80">{f.description}</p>}
            <div className="mt-10"><ArticleBody html={html} /></div>
          </>
        )}
      </div>

      <div className="mt-10 space-y-8 border-t rule pt-8">
        <TagInput tags={f.tags} onChange={(tags) => edit({ tags })} />
        <CategoryPicker value={f.categories} onChange={(categories) => edit({ categories })} />
        <SeriesPicker value={f.seriesId} onChange={(seriesId) => edit({ seriesId, seriesPosition: undefined })} toast={toast} />
        <label className="block max-w-xs">
          <span className={label}>Originally published (optional)</span>
          <input type="date" value={draft.originallyPublishedAt} onChange={(e) => edit({}, e.target.value)} className={`${field} [color-scheme:dark]`} />
        </label>
      </div>

      {id && <PublishBar id={id} draft={draft} meta={meta} uploads={uploads} save={save} setMeta={setMeta} toast={toast} />}
      </fieldset>
      {conflict?.open && (
        <ConflictDialog mine={draft} theirs={conflict.theirs} onChoose={(c) => void resolve(c)} onClose={() => setConflict((c) => c && { ...c, open: false })} />
      )}
      <p role="status" className={`fixed bottom-4 right-4 max-w-sm rounded border px-4 py-3 text-sm empty:border-0 empty:p-0 ${toastMsg?.error ? 'border-copper bg-ink text-copper-hi' : 'rule bg-ink'}`}>
        {toastMsg?.text}
      </p>
    </div>
  );
}
