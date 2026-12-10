'use client';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import type { CardData, Category } from '@/lib/blog/types';
import { PAGE, readState, slugFromUrl, stateQuery, type IndexState } from '@/lib/blog/listing';
import ArticleCard from './ArticleCard';

export const NO_MATCH = 'No articles match — try another word or category';

type Pagefind = {
  init: () => Promise<void>;
  /** Resolves null when a newer call supersedes this one. */
  debouncedSearch: (q: string, o: { filters: Record<string, string> }, ms: number) => Promise<{ results: { data: () => Promise<{ url: string }> }[] } | null>;
};
// Both load on first use only (search focus/input, a category switch or "Load more"); a failure is dropped so a retry can refetch.
let pagefind: Promise<Pagefind> | undefined;
const loadPagefind = () => (pagefind ??= (async () => {
  const url = '/pagefind/pagefind.js'; // written by scripts/postbuild.mjs; not part of the Next bundle
  const pf: Pagefind = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url);
  await pf.init();
  return pf;
})().catch((e) => { pagefind = undefined; throw e; }));
let index: Promise<CardData[]> | undefined;
const loadIndex = () => (index ??= fetch('/blog/index.json').then((r) => {
  if (!r.ok) throw new Error(`index.json ${r.status}`);
  return r.json() as Promise<CardData[]>;
}).catch((e) => { index = undefined; throw e; }));

const chipHref = (slug?: string) => (slug ? `/blog/category/${slug}/` : '/blog/');

/**
 * The blog listing on /blog/ and /blog/category/<slug>/. `initial` (the first page) is server-rendered; `total` is the
 * full count for this page. The state lives in the URL (?q=&category=). Category chips are links to the category
 * pages (crawlable, and they work without JS); on /blog/ a plain click filters in place instead. On a category page
 * the category is fixed and a chip goes to that page, keeping the query.
 */
export default function BlogIndex({ initial, total, categories, activeCategory }: {
  initial: CardData[]; total: number; categories: Category[]; activeCategory?: string;
}) {
  const names = useMemo(() => new Map(categories.map((c) => [c.slug, c.name])), [categories]);
  const [{ q, category }, setState] = useState<IndexState>({ q: '', category: activeCategory });
  const [shown, setShown] = useState(PAGE);
  const [all, setAll] = useState<CardData[] | null>(null);
  const [hits, setHits] = useState<{ key: string; slugs: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false); // "Load more" waiting for index.json
  const [attempt, setAttempt] = useState(0);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const s = readState(location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL only exists after hydration; the static HTML is the default list
    setState({ q: s.q, category: activeCategory ?? s.category });
  }, [activeCategory]);

  const update = (next: IndexState) => {
    setState(next);
    setShown(PAGE);
    setFailed(false);
    history.replaceState(history.state, '', location.pathname + stateQuery(activeCategory ? { q: next.q } : next) + location.hash);
  };
  const pick = (e: MouseEvent, slug?: string) => {
    if (activeCategory || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a real navigation
    e.preventDefault();
    if (slug !== category) update({ q, category: slug });
  };

  const term = q.trim();
  const key = `${term}|${category ?? ''}`;
  const needAll = !!term || (category !== activeCategory && total > initial.length);

  useEffect(() => {
    if (!needAll || all) return;
    let live = true;
    loadIndex().then((list) => live && setAll(list), () => live && setFailed(true));
    return () => { live = false; };
  }, [needAll, all, attempt]);

  useEffect(() => {
    if (!term) return;
    let live = true;
    loadPagefind()
      .then((pf) => pf.debouncedSearch(term, { filters: category ? { category } : {} }, 200))
      .then((r) => r && Promise.all(r.results.map((x) => x.data())))
      .then((data) => {
        if (live && data) setHits({ key, slugs: data.map((d) => slugFromUrl(d.url)).filter((s): s is string => !!s) });
      }, () => live && setFailed(true));
    return () => { live = false; };
  }, [term, category, key, attempt]);

  // The button stays mounted (aria-disabled while index.json loads) so focus never falls to <body>; once the next page
  // renders, focus moves to its first card.
  const loadMore = async () => {
    if (busy) return;
    const from = shown;
    let list = all;
    if (!list) {
      setBusy(true);
      list = await loadIndex().catch(() => null);
      setBusy(false);
      if (!list) return setFailed(true);
    }
    const next = list;
    flushSync(() => { setAll(next); setShown(from + PAGE); });
    grid.current?.querySelectorAll<HTMLAnchorElement>('article h2 a')[from]?.focus();
  };

  const inCategory = (all ?? initial).filter((c) => !category || c.categories.includes(category));
  const bySlug = new Map(inCategory.map((c) => [c.slug, c]));
  const list = term ? (all && hits?.key === key ? hits.slugs.flatMap((s) => bySlug.get(s) ?? []) : []) : inCategory;
  const loading = !failed && (busy || (needAll && !all) || (!!term && hits?.key !== key));
  const filtered = !!term || category !== activeCategory;
  const count = filtered || all ? list.length : total;

  const status = failed ? "Couldn't load articles."
    : loading ? '' // quiet while loading (the list is aria-busy): no announcement per debounced keystroke
    : count ? `${count} article${count === 1 ? '' : 's'}`
    : filtered ? NO_MATCH
    : activeCategory ? 'No articles in this category yet'
    : 'No articles yet. The first one is on its way.';
  const withQuery = (href: string) => href + stateQuery({ q });

  return (
    <section aria-label="Articles" className="mt-14">
      <div className="flex flex-col gap-6 border-y rule py-6 lg:flex-row lg:items-end lg:justify-between">
        <form role="search" className="w-full lg:max-w-md" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="blog-q" className="font-mono text-xs uppercase tracking-[0.2em] text-ash">Search articles</label>
          <input
            id="blog-q" type="search" value={q} autoComplete="off"
            placeholder="Title, topic, tag…"
            onFocus={() => { loadPagefind().catch(() => {}); }}
            onChange={(e) => update({ q: e.target.value, category })}
            className="mt-2 w-full rounded-full border border-bone/30 bg-transparent px-5 py-3 text-bone placeholder:text-ash focus:border-copper"
          />
        </form>
        <nav aria-label="Categories">
          <ul className="flex flex-wrap gap-2 font-mono text-xs">
            {[{ slug: undefined, name: 'All' }, ...categories].map((c) => (
              <li key={c.slug ?? ''}>
                <a
                  href={withQuery(chipHref(c.slug))} aria-current={c.slug === category ? 'page' : undefined} onClick={(e) => pick(e, c.slug)}
                  className="inline-block rounded-full border border-copper/60 px-4 py-2 text-copper-hi transition-colors hover:border-copper-hi aria-[current=page]:bg-copper aria-[current=page]:text-ink"
                >
                  {c.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="mt-6 flex flex-wrap items-baseline gap-x-3">
        <p role="status" className={count || loading || failed ? 'font-mono text-xs tracking-wider text-ash' : 'mt-4 text-lg text-bone/80'}>{status}</p>
        {failed && (
          <button type="button" className="font-mono text-xs text-ash underline decoration-copper underline-offset-4 hover:text-copper-hi"
            onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
            Retry
          </button>
        )}
      </div>

      <div ref={grid} aria-busy={loading || undefined} className="mt-8 grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
        {list.slice(0, shown).map((c, i) => <ArticleCard key={c.id} card={c} categoryNames={names} eager={i === 0} />)}
        {loading && [0, 1, 2].map((i) => (
          <div key={i} data-skeleton aria-hidden="true" className="flex flex-col gap-4 motion-safe:animate-pulse">
            <div className="aspect-[16/10] rounded-2xl bg-bone/10" />
            <div className="h-3 w-1/3 rounded bg-bone/10" />
            <div className="h-6 w-4/5 rounded bg-bone/10" />
            <div className="h-4 w-full rounded bg-bone/10" />
          </div>
        ))}
      </div>

      {(busy || (!loading && count > shown)) && (
        <div className="mt-14 text-center">
          <button type="button" onClick={loadMore} aria-disabled={busy || undefined} aria-busy={busy || undefined}
            className="rounded-full border border-copper px-6 py-3 font-mono text-xs tracking-[0.2em] text-copper-hi hover:bg-copper hover:text-ink aria-disabled:opacity-60">
            LOAD MORE
          </button>
        </div>
      )}
    </section>
  );
}
