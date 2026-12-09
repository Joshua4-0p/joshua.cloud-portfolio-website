import type { PublicArticle } from '@/lib/blog/types';
import { formatDate } from '@/lib/blog/data';

export default function ArticleCard({ article: a, categoryNames }: { article: PublicArticle; categoryNames: Map<string, string> }) {
  return (
    <article className="group relative flex flex-col gap-3 border-t rule py-8">
      <p className="font-mono text-xs tracking-wider text-ash">
        <time dateTime={a.date}>{formatDate(a.date)}</time> · {a.readingMinutes} min read
        {a.series && <> · <span className="text-copper-hi">{a.series.name}, part {a.series.position}</span></>}
      </p>
      <h2 className="text-2xl font-bold leading-tight md:text-3xl">
        {/* The stretched link makes the whole card clickable. */}
        <a href={`/blog/${a.slug}/`} className="after:absolute after:inset-0 group-hover:text-copper-hi">{a.title}</a>
      </h2>
      <p className="max-w-3xl text-bone/80">{a.description}</p>
      <ul className="flex flex-wrap gap-2 font-mono text-xs" aria-label="Categories and tags">
        {a.categories.map((c) => (
          <li key={c} className="rounded-full border border-copper/60 px-3 py-1 text-copper-hi">{categoryNames.get(c) ?? c}</li>
        ))}
        {a.tags.map((t) => <li key={t} className="px-1 py-1 text-ash">#{t}</li>)}
      </ul>
    </article>
  );
}
