'use client';
import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { adminPost, blogApi } from '@/lib/blog/api';
import { uploadImage } from '@/lib/blog/images';
import { renderArticle } from '@/lib/blog/markdown';
import { countWords, isMediaUrl, LIMITS } from '@/lib/blog/rules';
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

/** Everything the owner edits. Task 19's autosave receives this from `edit`, the single change path. */
export interface Draft { fields: ArticleFields; originallyPublishedAt: string }
export type Toast = (text: string, error?: boolean) => void;

const field = 'mt-2 w-full rounded border rule bg-transparent px-3 py-2';
const label = 'font-mono text-xs tracking-[0.1em] text-ash';
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';
const esc = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Preview: images not on the media CDN are blocked by CSP anyway, so they show as a placeholder instead. */
const previewHtml = (md: string) => renderArticle(md).replace(/<img\b[^>]*>/g, (tag) => {
  const src = /\ssrc="([^"]*)"/.exec(tag)?.[1] ?? '';
  if (src && isMediaUrl(src.replace(/&#x26;|&amp;/g, '&'), MEDIA_HOST)) return tag;
  const alt = esc(/\salt="([^"]*)"/.exec(tag)?.[1] ?? '');
  // Task 20 turns "Copy to my storage" into the import action.
  return `<span class="inline-block border border-dashed border-copper px-3 py-2 font-mono text-sm text-copper-hi">${src ? `${alt ? `${alt} · ` : ''}Copy to my storage` : alt || 'Image'}</span>`;
});

export default function Editor({ id }: { id: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [toastMsg, setToastMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const ref = useRef<Draft | null>(null);
  const version = useRef(0);
  const edits = useRef(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const uid = useId();

  const toast: Toast = (text, error) => setToastMsg({ text, error });

  useEffect(() => {
    let live = true;
    void blogApi<AdminArticle>(`/admin/articles/${encodeURIComponent(id)}`, { auth: true }).then((r) => {
      if (!live) return;
      if (!r.ok) return setLoadError(true);
      const a = r.data;
      const fields: ArticleFields & { savedAt?: string } = { ...a.draft };
      delete fields.savedAt;
      ref.current = { fields, originallyPublishedAt: a.originallyPublishedAt?.slice(0, 10) ?? '' };
      version.current = a.version;
      setDraft(ref.current);
      setMeta({ status: a.status, slug: a.slug, publishedAt: a.publishedAt, hasUnpublishedChanges: a.hasUnpublishedChanges });
    });
    return () => { live = false; };
  }, [id]);

  /** The one change path: every edit to any field goes through here. */
  function edit(patch: Partial<ArticleFields>, originallyPublishedAt?: string) {
    const cur = ref.current!;
    const next = { fields: { ...cur.fields, ...patch }, originallyPublishedAt: originallyPublishedAt ?? cur.originallyPublishedAt };
    ref.current = next;
    edits.current++;
    setDraft(next);
    setDirty(true);
    setMeta((m) => (m?.status === 'published' ? { ...m, hasUnpublishedChanges: true } : m));
    // Task 19: autosave.change(next)
  }

  /** Manual save of the draft copy (PUT with If-Match). */
  async function save(): Promise<boolean> {
    const d = ref.current!, sent = edits.current;
    const r = await blogApi<{ version: number; savedAt: string }>(`/admin/articles/${encodeURIComponent(id)}`, {
      method: 'PUT', auth: true, ifMatch: version.current,
      body: JSON.stringify({ fields: d.fields, originallyPublishedAt: d.originallyPublishedAt || null }),
    });
    if (r.ok) {
      version.current = r.data.version;
      if (edits.current === sent) setDirty(false);
      return true;
    }
    toast(r.status === 409
      ? 'This article was changed somewhere else (another tab or device). Reload the page to get the newer version.'
      : `Could not save the draft (${r.error}).`, true);
    return false;
  }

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

  /** Swaps an upload placeholder wherever it now is, keeping the owner's cursor where it was. */
  function replaceInBody(from: string, to: string) {
    const t = ta.current!;
    const i = t.value.indexOf(from);
    if (i < 0) return;
    const end = i + from.length, d = to.length - from.length;
    const fix = (x: number) => (x >= end ? x + d : x > i ? i + to.length : x);
    const [a, b] = [fix(t.selectionStart), fix(t.selectionEnd)];
    t.setRangeText(to, i, end);
    t.setSelectionRange(a, b);
    edit({ body: t.value });
  }

  function format(f: Format) {
    const t = ta.current!;
    const opts: { url?: string; lang?: string } = {};
    if (f === 'link') { const url = prompt('Link URL', 'https://'); if (url === null) return; opts.url = url.trim(); }
    if (f === 'codeblock') { const lang = prompt('Code language (optional, e.g. ts, bash, python)', ''); if (lang === null) return; opts.lang = lang.trim(); }
    apply(applyFormat(t.value, t.selectionStart, t.selectionEnd, f, opts));
  }

  function insertImages(files: File[]) {
    for (const file of files) {
      const ph = `![Uploading ${file.name}…]()`;
      apply(insertAt(ta.current!.value, ta.current!.selectionEnd, ph));
      setUploads((n) => n + 1);
      uploadImage(id, file, adminPost)
        .then(({ publicUrl, alt }) => replaceInBody(ph, `![${alt.replace(/[[\]]/g, '')}](${publicUrl})`),
          (e: Error) => { replaceInBody(ph, ''); toast(e.message, true); })
        .finally(() => setUploads((n) => n - 1));
    }
  }

  async function uploadCover(file: File) {
    setUploads((n) => n + 1);
    try { edit({ coverImage: (await uploadImage(id, file, adminPost)).publicUrl }); }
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
  const html = useMemo(() => (tab === 'preview' ? previewHtml(body) : ''), [tab, body]);

  if (loadError) return <p role="alert" className="text-copper-hi">Could not load this article. <Link href="/" className="underline">Back to articles</Link></p>;
  if (!draft || !meta) return <p className="text-bone/70" aria-live="polite">Loading the article…</p>;
  const f = draft.fields;
  const words = countWords(f.description);
  const cover = f.coverImage;

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="sr-only">Edit article</h1>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/" className="font-mono text-sm hover:text-copper-hi">← Articles</Link>
        <span data-testid="status-badge" className="rounded-full border border-copper/50 px-3 py-1 font-mono text-xs text-copper-hi">{badge(meta)}</span>
      </div>

      <div role="tablist" aria-label="Editor mode" className="mt-6 flex gap-2 font-mono text-sm">
        {(['write', 'preview'] as const).map((t) => (
          <button key={t} type="button" role="tab" id={`${uid}-${t}-tab`} aria-controls={`${uid}-${t}`} aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)} onKeyDown={onTabKey}
            className={`rounded-full border px-4 py-2 capitalize ${tab === t ? 'border-copper bg-copper/15 text-copper-hi' : 'rule hover:border-copper'}`}>{t}</button>
        ))}
      </div>

      <div role="tabpanel" id={`${uid}-write`} aria-labelledby={`${uid}-write-tab`} hidden={tab !== 'write'} className="mt-6 space-y-6">
        <div>
          <p className={label}>Cover image (optional)</p>
          {cover && (isMediaUrl(cover, MEDIA_HOST)
            ? <img src={cover} alt="Cover" className="mt-2 max-h-48 rounded border rule" />
            : <p className="mt-2 inline-block border border-dashed border-copper px-3 py-2 font-mono text-sm text-copper-hi">Cover hosted elsewhere · Copy to my storage</p>)}
          <div className="mt-2 flex gap-2">
            <button type="button" className={ghost} onClick={() => coverInput.current?.click()}>{cover ? 'Replace cover' : 'Upload cover'}</button>
            {cover && <button type="button" className={ghost} onClick={() => edit({ coverImage: undefined })}>Remove cover</button>}
          </div>
          <input ref={coverInput} type="file" accept={IMAGE_TYPES} hidden
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void uploadCover(file); }} />
        </div>

        <label className="block">
          <span className={label}>Title</span>
          <input value={f.title} maxLength={LIMITS.titleChars} onChange={(e) => edit({ title: e.target.value })}
            className={`${field} font-display text-3xl`} aria-describedby={`${uid}-tc`} />
          <span id={`${uid}-tc`} className="mt-1 block text-right font-mono text-xs text-ash">{f.title.length} / {LIMITS.titleChars}</span>
        </label>

        <label className="block">
          <span className={label}>Description</span>
          <textarea value={f.description} rows={3} onChange={(e) => edit({ description: e.target.value })} className={field}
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

      <PublishBar id={id} draft={draft} meta={meta} dirty={dirty} uploads={uploads} save={save} setMeta={setMeta} toast={toast} />
      <p role="status" className={`fixed bottom-4 right-4 max-w-sm rounded border px-4 py-3 text-sm empty:border-0 empty:p-0 ${toastMsg?.error ? 'border-copper bg-ink text-copper-hi' : 'rule bg-ink'}`}>
        {toastMsg?.text}
      </p>
    </div>
  );
}
