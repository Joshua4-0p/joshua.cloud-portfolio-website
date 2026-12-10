import { useId } from 'react';
import { button, ghost } from './AdminShell';
import type { Draft } from './Editor';

/** Offered, never automatic: the device copy differs from the server's draft. */
export default function RestorePrompt({ local, older, onRestore, onDiscard }: { local: Draft; older: boolean; onRestore: () => void; onDiscard: () => void }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mt-6 rounded border border-copper p-4">
      <h2 id={id} className="font-medium text-copper-hi">Restore unsaved changes from this device?</h2>
      <p className="mt-2 text-sm">The editor is paused until you choose.</p>
      {older && <p className="mt-2 text-sm">These changes were made on an older version; a newer one was saved since.</p>}
      <p className="mt-2 text-sm">{local.fields.title || 'Untitled'}</p>
      <pre tabIndex={0} aria-label="Unsaved text on this device"
        className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-bone/80">{local.fields.body.slice(0, 1000)}</pre>
      <div className="mt-4 flex gap-3">
        <button type="button" className={button} onClick={onRestore}>Restore</button>
        <button type="button" className={ghost} onClick={onDiscard}>Discard</button>
      </div>
    </section>
  );
}
