'use client';
import type { Format } from '@/lib/blog/toolbar';

const BUTTONS: [Format | 'image', string, string][] = [
  ['h1', 'H1', 'H1 Heading 1'], ['h2', 'H2', 'H2 Heading 2'], ['h3', 'H3', 'H3 Heading 3'],
  ['bold', 'B', 'Bold (Ctrl+B)'], ['italic', 'I', 'Italic (Ctrl+I)'], ['strike', 'S', 'Strikethrough'], ['highlight', '==', 'Highlight'],
  ['ol', '1.', '1. Numbered list'], ['ul', '•', 'Bulleted list'], ['quote', '❝', 'Quote'],
  ['link', 'Link', 'Link (Ctrl+K)'], ['code', '`', 'Inline code'], ['codeblock', '{ }', 'Code block (Ctrl+Shift+K)'],
  ['table', '▦', 'Table'], ['image', '▣', 'Insert image'], ['divider', '—', 'Divider'],
];

/** Buttons keep the body's focus and selection (mousedown is cancelled); the editor applies the edit. */
export default function Toolbar({ onFormat, onImage }: { onFormat: (f: Format) => void; onImage: () => void }) {
  return (
    <div role="group" aria-label="Formatting" className="flex flex-wrap gap-1 rounded-t border border-b-0 rule p-1">
      {BUTTONS.map(([f, glyph, name]) => (
        <button key={f} type="button" aria-label={name} title={name} onMouseDown={(e) => e.preventDefault()}
          onClick={() => (f === 'image' ? onImage() : onFormat(f))}
          className={`min-w-9 rounded px-2 py-1.5 font-mono text-sm hover:bg-bone/10 hover:text-copper-hi ${f === 'bold' ? 'font-bold' : f === 'italic' ? 'italic' : f === 'strike' ? 'line-through' : ''}`}>
          <span aria-hidden>{glyph}</span>
        </button>
      ))}
    </div>
  );
}
