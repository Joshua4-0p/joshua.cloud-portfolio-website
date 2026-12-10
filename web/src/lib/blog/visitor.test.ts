import { describe, it, expect, vi, beforeEach } from 'vitest';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fresh = async () => { vi.resetModules(); return (await import('./visitor')).visitorId; };

describe('visitorId', () => {
  beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

  it('creates a UUID, stores it under blog.visitor and returns the same one next time', async () => {
    const visitorId = await fresh();
    const id = visitorId();
    expect(id).toMatch(UUID);
    expect(localStorage.getItem('blog.visitor')).toBe(id);
    expect((await fresh())()).toBe(id); // a new page load
  });

  it('replaces a stored value that is not a UUID', async () => {
    localStorage.setItem('blog.visitor', 'junk');
    expect((await fresh())()).toMatch(UUID);
  });

  it('falls back to one in-memory id when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const visitorId = await fresh();
    const id = visitorId();
    expect(id).toMatch(UUID);
    expect(visitorId()).toBe(id);
  });
});
