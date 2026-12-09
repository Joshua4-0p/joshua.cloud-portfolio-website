// Automatic draft saving (design §8.4): every change goes to localStorage at once and to the server after a pause.
// Saves run one at a time through `queue`, so two PUTs never carry the same If-Match; `version` is owned here.
import type { AdminArticle } from './types';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'offline' | 'error' | 'conflict';
export type SaveResult = { ok: true; version: number; savedAt: string } | { ok: false; status: number; current?: AdminArticle };
export type SaveInfo = { savedAt?: string; current?: AdminArticle };
export type Autosave<T> = ReturnType<typeof createAutosave<T>>;

export function createAutosave<T>(o: {
  key: string;
  version: number;
  save: (f: T, version: number) => Promise<SaveResult>;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  isOnline?: () => boolean;
  debounceMs?: number;
  maxWaitMs?: number;
  now?: () => number;
}) {
  const { key, save, debounceMs = 1500, maxWaitMs = 10_000, now = Date.now, isOnline = () => navigator.onLine } = o;
  // Reading `localStorage` itself can throw (blocked site data): every access is inside a try.
  const store = () => o.storage ?? localStorage;
  let version = o.version, status: SaveStatus = 'saved', latest: T | undefined, current: AdminArticle | undefined;
  let seq = 0, savedSeq = 0, attempts = 0, dead = false;
  let debounce: ReturnType<typeof setTimeout> | undefined, maxWait: typeof debounce, retry: typeof debounce;
  let queue = Promise.resolve();
  const listeners = new Set<(s: SaveStatus, info?: SaveInfo) => void>();

  const set = (s: SaveStatus, info?: SaveInfo) => { status = s; listeners.forEach((cb) => cb(s, info)); };
  const clearTimers = () => { clearTimeout(debounce); clearTimeout(maxWait); clearTimeout(retry); debounce = maxWait = retry = undefined; };
  const forget = () => { try { store().removeItem(key); } catch { /* nothing stored */ } };

  function fail(code: number) {
    set(code === 0 || !isOnline() ? 'offline' : 'error');
    clearTimeout(retry);
    retry = setTimeout(flush, Math.min(2000 * 2 ** attempts++, 30_000));
  }

  async function run() {
    if (dead || status === 'conflict' || seq === savedSeq) return;
    if (!isOnline()) return fail(0);
    const sent = seq;
    set('saving');
    const r = await save(latest as T, version).catch((): SaveResult => ({ ok: false, status: 0 }));
    if (dead) return;
    if (r.ok) {
      version = r.version;
      savedSeq = sent;
      attempts = 0;
      // Newer edits arrived while this save was in flight: they are still only on this device.
      if (seq === sent) { forget(); set('saved', { savedAt: r.savedAt }); } else set('dirty');
    } else if (r.status === 409) {
      current = r.current;
      clearTimers();
      set('conflict', { current });
    } else fail(r.status);
  }

  function flush(): Promise<void> {
    clearTimers();
    return (queue = queue.then(run));
  }

  function change(f: T) {
    latest = f;
    seq++;
    try { store().setItem(key, JSON.stringify({ fields: f, at: now() })); } catch { /* the server save still runs */ }
    if (status === 'conflict' || status === 'offline' || status === 'error') return; // the dialog or the retry timer decides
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

  function pendingLocal(): { fields: T; at: number } | null {
    try {
      const v = JSON.parse(store().getItem(key) ?? 'null');
      return v && typeof v.at === 'number' && 'fields' in v ? v : null;
    } catch { return null; }
  }

  const onOnline = () => void flush();
  if (typeof window !== 'undefined') window.addEventListener('online', onOnline);

  return {
    change,
    flush,
    status: () => status,
    onStatus(cb: (s: SaveStatus, info?: SaveInfo) => void) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    resolveConflict,
    pendingLocal,
    dispose() {
      dead = true;
      clearTimers();
      listeners.clear();
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    },
  };
}
