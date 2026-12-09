// Pure Markdown edits behind the editor toolbar. The component applies the result to the textarea so undo works.
export type Format = 'h1' | 'h2' | 'h3' | 'bold' | 'italic' | 'strike' | 'highlight' | 'ol' | 'ul' | 'quote' | 'link' | 'code' | 'codeblock' | 'table' | 'divider';
export interface Edit { text: string; selStart: number; selEnd: number }

const WRAP: Partial<Record<Format, string>> = { bold: '**', italic: '_', strike: '~~', highlight: '==', code: '`' };
const LINE: Partial<Record<Format, (i: number) => string>> = {
  h1: () => '# ', h2: () => '## ', h3: () => '### ', ul: () => '- ', ol: (i) => `${i + 1}. `, quote: () => '> ',
};
const TABLE = ['| Column 1 | Column 2 | Column 3 |', '| --- | --- | --- |', '| Cell | Cell | Cell |', '| Cell | Cell | Cell |'].join('\n');

/** Replaces [s, e) with before + (selection or placeholder) + after, selecting the inner text. */
function wrap(text: string, s: number, e: number, before: string, after: string, placeholder = 'text'): Edit {
  const inner = text.slice(s, e) || placeholder;
  const start = s + before.length;
  return { text: text.slice(0, s) + before + inner + after + text.slice(e), selStart: start, selEnd: start + inner.length };
}

/** Replaces [s, e) with a block separated from its neighbours by a blank line; the cursor lands after it. */
function block(text: string, s: number, e: number, snippet: string): Edit {
  const before = text.slice(0, s), after = text.slice(e);
  const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trail = after.startsWith('\n\n') ? '' : after.startsWith('\n') || !after ? '\n' : '\n\n';
  const end = s + lead.length + snippet.length + trail.length;
  return { text: before + lead + snippet + trail + after, selStart: end, selEnd: end };
}

export function insertAt(text: string, pos: number, snippet: string): Edit {
  const end = pos + snippet.length;
  return { text: text.slice(0, pos) + snippet + text.slice(pos), selStart: end, selEnd: end };
}

export function applyFormat(text: string, selStart: number, selEnd: number, f: Format, opts: { url?: string; lang?: string } = {}): Edit {
  const s = Math.min(selStart, selEnd), e = Math.max(selStart, selEnd);
  const w = WRAP[f];
  if (w) return wrap(text, s, e, w, w);

  const prefix = LINE[f];
  if (prefix) {
    const ls = text.lastIndexOf('\n', s - 1) + 1;
    const lastChar = e > s && text[e - 1] === '\n' ? e - 1 : e; // a selection ending at a line break stops on that line
    const found = text.indexOf('\n', lastChar);
    const le = found < 0 ? text.length : found;
    const heading = f.startsWith('h');
    const lines = text.slice(ls, le).split('\n').map((l, i) => prefix(i) + (heading ? l.replace(/^#{1,6}\s+/, '') : l));
    const out = lines.join('\n');
    const end = ls + out.length;
    return { text: text.slice(0, ls) + out + text.slice(le), selStart: s === e ? end : ls, selEnd: end };
  }

  switch (f) {
    case 'link': {
      const label = text.slice(s, e);
      if (!label) return wrap(text, s, e, '[', `](${opts.url ?? 'url'})`, 'link text');
      const link = `[${label}](${opts.url ?? 'url'})`;
      const at = s + label.length + 3; // no URL given: select the "url" placeholder to type over
      return { text: text.slice(0, s) + link + text.slice(e), selStart: opts.url ? s + link.length : at, selEnd: opts.url ? s + link.length : at + 3 };
    }
    case 'codeblock': {
      const lead = s > 0 && text[s - 1] !== '\n' ? '\n' : '';
      const trail = e < text.length && text[e] !== '\n' ? '\n' : '';
      return wrap(text, s, e, `${lead}\`\`\`${opts.lang ?? ''}\n`, `\n\`\`\`${trail}`, 'code');
    }
    case 'table': return block(text, s, e, TABLE);
    case 'divider': return block(text, s, e, '---');
  }
  return { text, selStart: s, selEnd: e };
}
