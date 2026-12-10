import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { CardData } from '@/lib/blog/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const card = (i: number): CardData => ({
  id: `id-${i}`, slug: `post-${i}`, title: `Post ${i}`, description: `About ${i}`,
  date: new Date(Date.UTC(2026, 0, 31 - i)).toISOString(), categories: ['devops'], tags: [],
});
const cards = (n: number) => Array.from({ length: n }, (_, i) => card(i + 1));

let fetchMock: ReturnType<typeof vi.fn>;
let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function mount(total: number) {
  vi.resetModules(); // BlogIndex memoises index.json per module
  const { default: BlogIndex } = await import('./BlogIndex');
  const list = cards(total);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  fetchMock.mockImplementation(async () => { await gate; return new Response(JSON.stringify(list), { status: 200 }); });
  await act(async () => {
    root.render(createElement(BlogIndex, { initial: list.slice(0, 12), total, categories: [{ slug: 'devops', name: 'DevOps', order: 1 }] }));
  });
  return release;
}
const titles = () => [...host.querySelectorAll('article h2 a')].map((a) => a.textContent);
const loadMore = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'LOAD MORE');

describe('Load more', () => {
  it('keeps the button (busy) while index.json loads, then shows the next card and focuses it', async () => {
    const release = await mount(13);
    expect(titles()).toHaveLength(12);
    const button = loadMore()!;
    button.focus();
    await act(async () => { button.click(); });
    expect(fetchMock).toHaveBeenCalledWith('/blog/index.json');
    expect(loadMore()).toBe(button); // still mounted: focus is not dropped to <body>
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(button);
    await act(async () => { release(); });
    await vi.waitFor(() => expect(titles()).toHaveLength(13));
    expect(document.activeElement?.textContent).toBe('Post 13');
    expect(loadMore()).toBeUndefined(); // nothing left
  });

  it('fetches index.json once across two clicks', async () => {
    const release = await mount(30);
    release();
    await act(async () => { loadMore()!.click(); });
    await vi.waitFor(() => expect(titles()).toHaveLength(24));
    expect(document.activeElement?.textContent).toBe('Post 13');
    await act(async () => { loadMore()!.click(); });
    await vi.waitFor(() => expect(titles()).toHaveLength(30));
    expect(document.activeElement?.textContent).toBe('Post 25');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
