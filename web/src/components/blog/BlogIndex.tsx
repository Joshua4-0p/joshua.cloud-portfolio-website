'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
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

/**
 * The blog listing on /blog/ and /blog/category/<slug>/. `initial` (the first page) is server-rendered; `total` is the
 * full count for this page. The state lives in the URL (?q=&category=). On a category page the category is fixed and
 * another chip goes to /blog/ with that filter.
 */
export default function BlogIndex({ initial, total, categories, activeCategory }: {
  initial: CardData[]; total: number; categories: Category[]; activeCategory?: string;
}) {
  const router = useRouter();
  const names = useMemo(() => new Map(categories.map((c) => [c.slug, c.name])), [categories]);
  const [{ q, category }, setState] = useState<IndexState>({ q: '', category: activeCategory });
  const [shown, setShown] = useState(PAGE);
  const [all, setAll] = useState<CardData[] | null>(null);
  const [hits, setHits] = useState<{ key: string; slugs: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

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
  const pick = (slug?: string) => {
    if (slug === category) return;
    if (activeCategory) router.push(`/blog/${stateQuery({ q, category: slug })}`);
    else update({ q, category: slug });
  };

  const term = q.trim();
  const key = `${term}|${category ?? ''}`;
  const needAll = !!term || shown > PAGE || (category !== activeCategory && total > initial.length);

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

  const inCategory = (all ?? initial).filter((c) => !category || c.categories.includes(category));
  const bySlug = new Map(inCategory.map((c) => [c.slug, c]));
  const list = term ? (all && hits?.key === key ? hits.slugs.flatMap((s) => bySlug.get(s) ?? []) : []) : inCategory;
  const loading = !failed && ((needAll && !all) || (!!term && hits?.key !== key));
  const filtered = !!term || category !== activeCategory;
  const count = filtered || all ? list.length : total;

  const status = failed ? "Couldn't load articles."
    : loading ? 'Loading articles…'
    : count ? `${count} article${count === 1 ? '' : 's'}`
    : filtered ? NO_MATCH
    : activeCategory ? 'No articles in this category yet'
    : 'No articles yet. The first one is on its way.';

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
        <div role="group" aria-label="Categories" className="flex flex-wrap gap-2 font-mono text-xs">
          {[{ slug: undefined, name: 'All' }, ...categories].map((c) => (
            <button
              key={c.slug ?? ''} type="button" aria-pressed={c.slug === category} onClick={() => pick(c.slug)}
              className="rounded-full border border-copper/60 px-4 py-2 text-copper-hi transition-colors hover:border-copper-hi aria-pressed:bg-copper aria-pressed:text-ink"
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      <p role="status" className={count || loading || failed ? 'mt-6 font-mono text-xs tracking-wider text-ash' : 'mt-10 text-lg text-bone/80'}>
        {status}
        {failed && (
          <button type="button" className="ml-3 underline decoration-copper underline-offset-4 hover:text-copper-hi"
            onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>
            Retry
          </button>
        )}
      </p>

      <div className="mt-8 grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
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

      {!loading && count > shown && (
        <div className="mt-14 text-center">
          <button type="button" onClick={() => setShown((n) => n + PAGE)}
            className="rounded-full border border-copper px-6 py-3 font-mono text-xs tracking-[0.2em] text-copper-hi hover:bg-copper hover:text-ink">
            LOAD MORE
          </button>
        </div>
      )}
    </section>
  );
}
