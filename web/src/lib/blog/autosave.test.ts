import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createAutosave, type SaveResult, type SaveStatus } from './autosave';
import type { AdminArticle } from './types';

const KEY = 'blog.draft.a1';
const ok = (version: number): SaveResult => ({ ok: true, version, savedAt: '2026-12-09T10:00:00Z' });
const mem = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const live: { dispose(): void }[] = [];
function setup(save = vi.fn(async (_f: string, v: number) => ok(v + 1)), extra: { storage?: ReturnType<typeof mem> | Storage; now?: () => number } = {}) {
  const storage = mem();
  const a = createAutosave<string>({ key: KEY, version: 1, save, storage, ...extra });
  const seen: SaveStatus[] = [];
  a.onStatus((s) => seen.push(s));
  live.push(a);
  return { a, save, storage, seen };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { live.splice(0).forEach((a) => a.dispose()); vi.useRealTimers(); });

describe('createAutosave', () => {
  it('saves 1500 ms after the last change, once', async () => {
    const { a, save } = setup();
    a.change('a');
    await tick(1000);
    a.change('ab');
    await tick(1499);
    expect(save).not.toHaveBeenCalled();
    await tick(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('ab', 1);
    await tick(20_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.status()).toBe('saved');
  });

  it('continuous typing still saves every 10 s', async () => {
    const { a, save } = setup();
    let t = 0;
    const type = async (until: number) => { for (; t < until; t += 500) { a.change(`x${t}`); await tick(500); } };
    await type(9500);
    expect(save).not.toHaveBeenCalled();
    await type(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    await type(20_000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('every change is written to storage immediately', () => {
    const { a, storage } = setup(undefined, { now: () => 42 });
    a.change('a');
    expect(JSON.parse(storage.m.get(KEY)!)).toEqual({ fields: 'a', at: 42, version: 1 }); // the base version, not a clock, decides restore
    a.change('ab');
    expect(a.pendingLocal()).toEqual({ fields: 'ab', at: 42, version: 1 });
  });

  it('edits typed during a save that succeeds are stored against the new version', async () => {
    let release!: (r: SaveResult) => void;
    const save = vi.fn((): Promise<SaveResult> => new Promise((r) => { release = r; }));
    const { a, storage } = setup(save, { now: () => 42 });
    a.change('a');
    await tick(1500);
    a.change('ab'); // stored with version 1 while the save of 'a' is in flight
    release(ok(2));
    await tick(0);
    expect(JSON.parse(storage.m.get(KEY)!)).toEqual({ fields: 'ab', at: 42, version: 2 }); // a crash now restores 'ab' as newer, not "older"
  });

  it('edits made during an in-flight save are sent next and not marked saved early', async () => {
    let release!: (r: SaveResult) => void;
    const save = vi.fn((_f: string, v: number): Promise<SaveResult> => Promise.resolve(ok(v + 1)));
    save.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const { a, seen, storage } = setup(save);
    a.change('a');
    await tick(1500);
    expect(save).toHaveBeenLastCalledWith('a', 1);
    expect(a.status()).toBe('saving');
    a.change('ab');
    void a.flush(); // a manual save meanwhile waits: two PUTs never carry the same If-Match
    await tick(0);
    expect(save).toHaveBeenCalledTimes(1);
    release(ok(2));
    await tick(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('ab', 2);
    expect(seen.slice(0, seen.lastIndexOf('saved'))).not.toContain('saved'); // 'saved' only once, after 'ab'
    expect(seen.filter((s) => s === 'saved')).toHaveLength(1);
    expect(a.status()).toBe('saved');
    expect(storage.m.has(KEY)).toBe(false);
  });

  it('network failure → offline, retries with backoff, online event flushes immediately', async () => {
    const save = vi.fn(async (_f: string, v: number): Promise<SaveResult> => ok(v + 1));
    save.mockResolvedValueOnce({ ok: false, status: 0 }).mockResolvedValueOnce({ ok: false, status: 0 }).mockResolvedValueOnce({ ok: false, status: 0 });
    const { a, storage } = setup(save);
    a.change('a');
    await tick(1500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(a.status()).toBe('offline');
    await tick(1999);
    expect(save).toHaveBeenCalledTimes(1);
    await tick(1); // 2 s
    expect(save).toHaveBeenCalledTimes(2);
    await tick(4000); // 4 s
    expect(save).toHaveBeenCalledTimes(3);
    await tick(7999); // the next one would wait 8 s
    expect(save).toHaveBeenCalledTimes(3);
    expect(storage.m.has(KEY)).toBe(true);
    window.dispatchEvent(new Event('online'));
    await tick(0);
    expect(save).toHaveBeenCalledTimes(4);
    expect(a.status()).toBe('saved');
  });

  it('server error → error, keeps the local copy and retries, capped at 30 s', async () => {
    const save = vi.fn(async (): Promise<SaveResult> => ({ ok: false, status: 500 }));
    const { a, storage } = setup(save);
    a.change('a');
    await tick(1500);
    expect(a.status()).toBe('error');
    await tick(2000 + 4000 + 8000 + 16_000); // 4 more tries
    expect(save).toHaveBeenCalledTimes(5);
    await tick(29_999);
    expect(save).toHaveBeenCalledTimes(5);
    await tick(1);
    expect(save).toHaveBeenCalledTimes(6);
    expect(storage.m.has(KEY)).toBe(true);
  });

  it("409 → conflict with current; 'mine' re-saves with current.version; 'theirs' drops local and clears storage", async () => {
    const current = { version: 7, draft: { savedAt: '2026-12-09T11:00:00Z' } } as AdminArticle;
    const conflictOnce = () => {
      const s = vi.fn(async (_f: string, v: number): Promise<SaveResult> => ok(v + 1));
      s.mockResolvedValueOnce({ ok: false, status: 409, current });
      return s;
    };
    const mine = setup(conflictOnce());
    const info = vi.fn();
    mine.a.onStatus(info);
    mine.a.change('mine');
    await tick(1500);
    expect(mine.a.status()).toBe('conflict');
    expect(info).toHaveBeenLastCalledWith('conflict', { current });
    mine.a.change('mine2'); // kept locally, not sent while the conflict is open
    await tick(20_000);
    expect(mine.save).toHaveBeenCalledTimes(1);
    await mine.a.resolveConflict('mine');
    expect(mine.save).toHaveBeenLastCalledWith('mine2', 7);
    expect(mine.a.status()).toBe('saved');

    const theirs = setup(conflictOnce());
    theirs.a.change('mine');
    await tick(1500);
    await theirs.a.resolveConflict('theirs');
    expect(theirs.save).toHaveBeenCalledTimes(1);
    expect(theirs.a.status()).toBe('saved');
    expect(theirs.storage.m.has(KEY)).toBe(false);
    expect(theirs.a.pendingLocal()).toBeNull();
    theirs.a.change('next');
    await tick(1500);
    expect(theirs.save).toHaveBeenLastCalledWith('next', 7);
  });

  it('storage that throws does not stop server saves', async () => {
    const boom = () => { throw new Error('blocked'); };
    const { a, save } = setup(undefined, { storage: { getItem: boom, setItem: boom, removeItem: boom } as unknown as Storage });
    expect(() => a.change('a')).not.toThrow();
    expect(a.pendingLocal()).toBeNull();
    await tick(1500);
    expect(save).toHaveBeenCalledWith('a', 1);
    expect(a.status()).toBe('saved');
  });

  it('successful save clears the stored copy only if nothing changed since', async () => {
    let release!: (r: SaveResult) => void;
    const save = vi.fn((_f: string, v: number): Promise<SaveResult> => Promise.resolve(ok(v + 1)));
    save.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const { a, storage } = setup(save);
    a.change('a');
    await tick(1500);
    a.change('ab');
    release(ok(2));
    await tick(0);
    expect(JSON.parse(storage.m.get(KEY)!).fields).toBe('ab');
    expect(a.status()).toBe('dirty');
    await tick(1500);
    expect(storage.m.has(KEY)).toBe(false);
  });

  it('a failure resets the typing timers, so the backoff really is 2 s', async () => {
    const save = vi.fn(async (_f: string, v: number): Promise<SaveResult> => ok(v + 1));
    save.mockResolvedValueOnce({ ok: false, status: 0 });
    let release!: (r: SaveResult) => void;
    save.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const { a } = setup(save);
    a.change('a');
    await tick(1500);
    expect(a.status()).toBe('offline');
    await tick(2000);
    expect(save).toHaveBeenCalledTimes(2); // the retry is in flight; typing now sets a debounce
    a.change('ab');
    release({ ok: false, status: 0 });
    await tick(1999); // the debounce from 'ab' was cleared by the failure
    expect(save).toHaveBeenCalledTimes(2);
    await tick(2001); // 4 s backoff
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('400/404/413 are permanent: failed (not error) with the code, no retry; the next change tries again', async () => {
    const save = vi.fn(async (_f: string, v: number): Promise<SaveResult> => ok(v + 1));
    save.mockResolvedValueOnce({ ok: false, status: 413, error: 'invalid' });
    const { a, storage } = setup(save);
    const info = vi.fn();
    a.onStatus(info);
    a.change('huge');
    await tick(1500);
    expect(a.status()).toBe('failed');
    expect(info).toHaveBeenLastCalledWith('failed', { error: 'invalid' });
    await tick(60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(storage.m.has(KEY)).toBe(true);
    a.change('small');
    await tick(1500);
    expect(save).toHaveBeenLastCalledWith('small', 1);
    expect(a.status()).toBe('saved');
  });

  it('dispose clears timers and the online listener, and queues one last save of unsaved changes', async () => {
    const { a, save, storage } = setup();
    a.change('a');
    a.dispose();
    await tick(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenLastCalledWith('a', 1);
    await tick(20_000);
    window.dispatchEvent(new Event('online'));
    await tick(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(storage.m.has(KEY)).toBe(false);
  });

  it('dispose during an in-flight save sends the newer edits once with the new version; no final save when saved or in conflict', async () => {
    let release!: (r: SaveResult) => void;
    const save = vi.fn((_f: string, v: number): Promise<SaveResult> => Promise.resolve(ok(v + 1)));
    save.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    const { a } = setup(save);
    a.change('a');
    await tick(1500);
    a.change('ab');
    a.dispose();
    release(ok(2));
    await tick(30_000);
    expect(save.mock.calls).toEqual([['a', 1], ['ab', 2]]);

    const clean = setup();
    clean.a.change('x');
    await tick(1500);
    clean.a.dispose();
    await tick(0);
    expect(clean.save).toHaveBeenCalledTimes(1);

    const c = setup(vi.fn(async (): Promise<SaveResult> => ({ ok: false, status: 409, current: { version: 3 } as AdminArticle })));
    c.a.change('x');
    await tick(1500);
    c.a.dispose();
    await tick(30_000);
    expect(c.save).toHaveBeenCalledTimes(1);
  });

  it('forget() removes the stored copy', () => {
    const { a, storage } = setup();
    a.change('a');
    a.forget();
    expect(storage.m.has(KEY)).toBe(false);
  });
});
