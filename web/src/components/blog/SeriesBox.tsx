import Link from 'next/link';
import type { SeriesNav } from '@/lib/blog/related';

/** "This article is part of the <series> series", Part N of M, the parts (native disclosure) and Previous / Next. */
export default function SeriesBox({ nav, className = '' }: { nav: SeriesNav; className?: string }) {
  const { series, parts, index, prev, next } = nav;
  return (
    <div data-series-box data-pagefind-ignore className={`rounded-2xl border rule p-6 ${className}`}>
      <p className="text-bone/80">
        This article is part of the <strong className="font-bold text-bone"><Link href={`/blog/series/${series.slug}/`} className="underline decoration-copper underline-offset-4 hover:text-copper-hi">{series.name}</Link></strong> series
      </p>
      <details className="group mt-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 font-mono text-xs tracking-[0.2em] text-copper-hi hover:text-bone [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="transition-transform group-open:rotate-90">▸</span>
          <span className="uppercase">Part {index + 1} of {parts.length}</span>
          <span className="sr-only">: show all parts</span>
        </summary>
        <ol className="mt-3 border-t rule">
          {parts.map((p, i) => (
            <li key={p.slug} className="border-b rule">
              <Link href={`/blog/${p.slug}/`} aria-current={i === index ? 'page' : undefined}
                className={`flex gap-4 py-3 hover:text-copper-hi ${i === index ? 'text-copper-hi' : ''}`}>
                <span aria-hidden="true" className="font-mono text-xs leading-6 text-ash">{String(i + 1).padStart(2, '0')}</span>
                <span>{p.title}</span>
              </Link>
            </li>
          ))}
        </ol>
      </details>
      {(prev || next) && (
        <div className="mt-4 flex flex-wrap justify-between gap-4 text-sm">
          {prev ? <Link href={`/blog/${prev.slug}/`} rel="prev" className="hover:text-copper-hi"><span className="font-mono text-xs uppercase tracking-wider text-ash"><span aria-hidden="true">← </span>Previous</span> <span className="block">{prev.title}</span></Link> : <span />}
          {next && <Link href={`/blog/${next.slug}/`} rel="next" className="text-right hover:text-copper-hi"><span className="font-mono text-xs uppercase tracking-wider text-ash">Next<span aria-hidden="true"> →</span></span> <span className="block">{next.title}</span></Link>}
        </div>
      )}
    </div>
  );
}
