// Automatic draft saving (design §8.4): every change goes to localStorage at once and to the server after a pause.
// Saves run one at a time through `queue`, so two PUTs never carry the same If-Match; `version` is owned here.
import type { AdminArticle } from './types';

/** 'error' is retried on a timer; 'failed' (400/404/413) is not: the next change tries again. */
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'offline' | 'error' | 'failed' | 'conflict';
export type SaveResult = { ok: true; version: number; savedAt: string } | { ok: false; status: number; error?: string; current?: AdminArticle };
export type SaveInfo = { savedAt?: string; current?: AdminArticle; error?: string };
export type Autosave<T> = ReturnType<typeof createAutosave<T>>;
/** The device copy. `version` is the server version the edits were made on (absent before the article exists). */
export type LocalCopy<T> = { fields: T; at: number; version?: number };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// Reading `localStorage` itself can throw (blocked site data): every access is inside a try.
export function writeLocal<T>(key: string, copy: LocalCopy<T>, storage?: Store) {
  try { (storage ?? localStorage).setItem(key, JSON.stringify(copy)); } catch { /* the server save still runs */ }
}
export function readLocal<T>(key: string, storage?: Store): LocalCopy<T> | null {
  try {
    const v = JSON.parse((storage ?? localStorage).getItem(key) ?? 'null');
    return v && typeof v.at === 'number' && 'fields' in v ? v : null;
  } catch { return null; }
}
export function removeLocal(key: string, storage?: Store) {
  try { (storage ?? localStorage).removeItem(key); } catch { /* nothing stored */ }
}
const PERMANENT = [400, 404, 413]; // retrying the same text cannot help; the next change tries again

export function createAutosave<T>(o: {
  key: string;
  version: number;
  save: (f: T, version: number) => Promise<SaveResult>;
  storage?: Store;
  isOnline?: () => boolean;
  debounceMs?: number;
  maxWaitMs?: number;
  now?: () => number;
}) {
  const { key, save, storage, debounceMs = 1500, maxWaitMs = 10_000, now = Date.now, isOnline = () => navigator.onLine } = o;
  let version = o.version, status: SaveStatus = 'saved', latest: T | undefined, current: AdminArticle | undefined;
  let seq = 0, savedSeq = 0, attempts = 0, dead = false;
  let debounce: ReturnType<typeof setTimeout> | undefined, maxWait: typeof debounce, retry: typeof debounce;
  let queue = Promise.resolve();
  const listeners = new Set<(s: SaveStatus, info?: SaveInfo) => void>();

  const set = (s: SaveStatus, info?: SaveInfo) => { status = s; listeners.forEach((cb) => cb(s, info)); };
  const clearTimers = () => { clearTimeout(debounce); clearTimeout(maxWait); clearTimeout(retry); debounce = maxWait = retry = undefined; };
  const forget = () => removeLocal(key, storage);

  function fail(code: number, error?: string) {
    clearTimers(); // typing timers too, so the backoff really is 2/4/8 s
    if (PERMANENT.includes(code)) return set('failed', { error });
    set(code === 0 || !isOnline() ? 'offline' : 'error');
    retry = setTimeout(flush, Math.min(2000 * 2 ** attempts++, 30_000));
  }

  async function run() {
    if (dead || status === 'conflict' || seq === savedSeq) return;
    if (!isOnline()) return fail(0);
    const sent = seq;
    set('saving');
    const r = await save(latest as T, version).catch((): SaveResult => ({ ok: false, status: 0 }));
    if (r.ok) { version = r.version; savedSeq = sent; } // also after dispose: its final save needs the new version
    if (dead) return;
    if (r.ok) {
      attempts = 0;
      // Newer edits arrived while this save was in flight: they are still only on this device, and build on the new
      // version (else a crash-restore would label them "older").
      if (seq === sent) { forget(); set('saved', { savedAt: r.savedAt }); }
      else { writeLocal(key, { fields: latest as T, at: now(), version }, storage); set('dirty'); }
    } else if (r.status === 409) {
      current = r.current;
      clearTimers();
      set('conflict', { current });
    } else fail(r.status, r.error);
  }

  function flush(): Promise<void> {
    clearTimers();
    return (queue = queue.then(run));
  }

  function change(f: T) {
    latest = f;
    seq++;
    writeLocal(key, { fields: f, at: now(), version }, storage);
    if (status === 'conflict' || retry) return; // the dialog or the retry timer decides
    if (status === 'saved') set('dirty');
    clearTimeout(debounce);
    debounce = setTimeout(flush, debounceMs);
    maxWait ??= setTimeout(flush, maxWaitMs);
  }

  async function resolveConflict(choice: 'mine' | 'theirs') {
    if (status !== 'conflict') return;
    if (current) version = current.version;
    if (choice === 'mine') { set('dirty'); return flush(); }
    savedSeq = seq;
    forget();
    set('saved', { savedAt: current?.draft.savedAt });
  }


  const onOnline = () => void flush();
  if (typeof window !== 'undefined') window.addEventListener('online', onOnline);

  return {
    change,
    flush,
    status: () => status,
    onStatus(cb: (s: SaveStatus, info?: SaveInfo) => void) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    resolveConflict,
    pendingLocal: () => readLocal<T>(key, storage),
    forget,
    /** Leaving the editor: one last save of unsaved changes, with no retries; the device copy stays if it fails. */
    dispose() {
      dead = true;
      clearTimers();
      listeners.clear();
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
      if (status === 'conflict') return;
      queue = queue.then(async () => {
        if (status === 'conflict' || seq === savedSeq) return;
        const sent = seq, r = await save(latest as T, version).catch(() => null);
        if (r?.ok) { version = r.version; savedSeq = sent; forget(); }
      });
    },
  };
}
