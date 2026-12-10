import type { CardData } from '@/lib/blog/types';
import { formatDate } from '@/lib/blog/listing';
import { COVER_BACKGROUND } from '@/components/ProjectCover';
import Emblem from '@/components/Emblem';
import LiveCounts from './LiveCounts';

// One article card: cover (image or the ProjectCover-style typographic cover), date · first category, title,
// description, tags and live counts. The stretched title link makes the whole card clickable.
export default function ArticleCard({ card: a, categoryNames, eager, heading: H = 'h2' }: { card: CardData; categoryNames: Map<string, string>; eager?: boolean; heading?: 'h2' | 'h3' }) {
  const category = a.categories[0] && (categoryNames.get(a.categories[0]) ?? a.categories[0]);
  return (
    <article className="group relative flex min-w-0 flex-col">
      <div className="overflow-hidden rounded-2xl border rule">
        {a.coverImage ? (
          <img src={a.coverImage} alt="" width={1280} height={800} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async"
            className="aspect-[16/10] w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]" />
        ) : (
          <span data-cover aria-hidden="true" className="flex aspect-[16/10] w-full flex-col justify-between p-5 text-bone" style={{ background: COVER_BACKGROUND }}>
            <span className="flex items-start justify-between font-mono text-[11px] uppercase tracking-widest text-copper-hi">
              <span>{category}</span>
              <Emblem className="h-8 w-8 text-copper" />
            </span>
            <span className="font-display line-clamp-3 text-[clamp(26px,3vw,40px)] leading-[1.05]">{a.title}</span>
          </span>
        )}
      </div>
      <p className="mt-5 font-mono text-xs tracking-wider text-ash">
        <time dateTime={a.date}>{formatDate(a.date)}</time>
        {category && <> · <span className="text-copper-hi">{category}</span></>}
      </p>
      <H className="mt-3 text-2xl font-bold leading-tight">
        <a href={`/blog/${a.slug}/`} className="after:absolute after:inset-0 after:rounded-2xl group-hover:text-copper-hi">{a.title}</a>
      </H>
      <p className="mt-3 line-clamp-3 text-bone/80">{a.description}</p>
      {a.tags.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs text-ash" aria-label="Tags">
          {a.tags.map((t) => <li key={t}>#{t}</li>)}
        </ul>
      )}
      <div className="mt-auto pt-4"><LiveCounts articleId={a.id} mode="card" /></div>
    </article>
  );
}
