import { useEffect, useId, useRef, useState } from 'react';
import type { AdminArticle } from '@/lib/blog/types';
import { button, ghost } from './AdminShell';
import type { Draft } from './Editor';

const text = (f: { title: string; description: string; body: string }) => `${f.title}\n\n${f.description}\n\n${f.body}`;

/** A 409 from autosave: never resolved silently. Escape leaves the comparison first, then closes (the editor offers Resolve). */
export default function ConflictDialog({ mine, theirs, onChoose, onClose }: {
  mine: Draft; theirs: AdminArticle; onChoose: (c: 'mine' | 'theirs') => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [compare, setCompare] = useState(false);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  const pane = (label: string, body: string) => (
    <div className="min-w-0 flex-1">
      <h3 className="font-mono text-xs tracking-[0.1em] text-ash">{label}</h3>
      <pre tabIndex={0} aria-label={label} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded border rule p-3 font-mono text-xs">{body}</pre>
    </div>
  );
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onCancel={(e) => { if (compare) { e.preventDefault(); setCompare(false); } }}
      className={`m-auto ${compare ? 'w-[min(64rem,calc(100vw-2rem))]' : 'w-[min(32rem,calc(100vw-2rem))]'} rounded border rule bg-ink p-6 text-bone backdrop:bg-ink/80`}>
      <h2 id={id} className="font-display text-4xl">Changed elsewhere</h2>
      <p className="mt-4 text-sm text-bone/80">Another tab or device saved a newer version of this draft. Your changes here are kept on this device until you choose.</p>
      {compare && (
        <div className="mt-4 flex flex-col gap-4 md:flex-row">
          {pane('This tab (mine)', text(mine.fields))}
          {pane('Newer version', text(theirs.draft))}
        </div>
      )}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" className={ghost} aria-pressed={compare} onClick={() => setCompare(!compare)}>Compare side by side</button>
        <button type="button" className={ghost} onClick={() => { ref.current?.close(); onChoose('theirs'); }}>Load the newer version</button>
        <button type="button" className={button} onClick={() => { ref.current?.close(); onChoose('mine'); }}>Keep mine (overwrite)</button>
      </div>
    </dialog>
  );
}
