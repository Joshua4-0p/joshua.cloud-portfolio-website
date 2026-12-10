import type { SaveStatus } from '@/lib/blog/autosave';

const TEXT: Record<Exclude<SaveStatus, 'saved'>, string> = {
  dirty: 'Saving…', saving: 'Saving…', offline: 'Offline — saved on this device', error: 'Save failed — retrying',
  failed: 'Save failed — kept on this device', conflict: 'Changed elsewhere',
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** Never says "Saved" for text the server doesn't have: 'dirty' (edits waiting for the pause) reads as Saving…. */
export default function SaveIndicator({ status, savedAt }: { status: SaveStatus; savedAt?: string }) {
  const text = status === 'saved' ? (savedAt ? `Saved ${hhmm(savedAt)} ✓` : '') : TEXT[status];
  const warn = status === 'offline' || status === 'error' || status === 'failed' || status === 'conflict';
  return <p aria-live="polite" data-testid="save-indicator" className={`font-mono text-xs ${warn ? 'text-copper-hi' : 'text-ash'}`}>{text}</p>;
}
