import { describe, it, expect } from 'vitest';
import { applyFormat, insertAt } from './toolbar';

const sel = (r: { text: string; selStart: number; selEnd: number }) => r.text.slice(r.selStart, r.selEnd);

describe('toolbar', () => {
  it('bold wraps selection', () => {
    const r = applyFormat('a b c', 2, 3, 'bold');
    expect(r.text).toBe('a **b** c');
    expect(sel(r)).toBe('b');
  });

  it('bold with empty selection inserts **text** and selects "text"', () => {
    const r = applyFormat('ab', 1, 1, 'bold');
    expect(r.text).toBe('a**text**b');
    expect(sel(r)).toBe('text');
  });

  it('h2 prefixes the current line and replaces an existing heading level', () => {
    expect(applyFormat('one\ntwo\nthree', 5, 5, 'h2').text).toBe('one\n## two\nthree');
    expect(applyFormat('### two', 2, 2, 'h2').text).toBe('## two');
    expect(applyFormat('## two', 0, 0, 'h1').text).toBe('# two');
  });

  it('ul prefixes every selected line', () => {
    const r = applyFormat('x\na\nb\ny', 2, 5, 'ul');
    expect(r.text).toBe('x\n- a\n- b\ny');
    expect(sel(r)).toBe('- a\n- b');
    expect(applyFormat('a\nb', 0, 3, 'ol').text).toBe('1. a\n2. b');
    expect(applyFormat('a', 0, 1, 'quote').text).toBe('> a');
  });

  it('codeblock wraps with fences and the language', () => {
    const r = applyFormat('see\nx = 1\nend', 4, 9, 'codeblock', { lang: 'python' });
    expect(r.text).toBe('see\n```python\nx = 1\n```\nend');
    expect(sel(r)).toBe('x = 1');
    expect(applyFormat('ab', 1, 1, 'codeblock').text).toBe('a\n```\ncode\n```\nb');
  });

  it('table inserts a 3x3 GFM table', () => {
    const r = applyFormat('Intro', 5, 5, 'table');
    expect(r.text).toBe('Intro\n\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Cell | Cell | Cell |\n| Cell | Cell | Cell |\n');
    expect(r.selStart).toBe(r.selEnd);
  });

  it('link wraps selection as [sel](url)', () => {
    expect(applyFormat('go here now', 3, 7, 'link', { url: 'https://x.dev' }).text).toBe('go [here](https://x.dev) now');
    const r = applyFormat('go', 2, 2, 'link', { url: 'https://x.dev' });
    expect(r.text).toBe('go[link text](https://x.dev)');
    expect(sel(r)).toBe('link text');
  });

  it('highlight wraps with ==', () => {
    expect(applyFormat('a b', 2, 3, 'highlight').text).toBe('a ==b==');
    expect(applyFormat('a b', 2, 3, 'strike').text).toBe('a ~~b~~');
    expect(applyFormat('a b', 2, 3, 'code').text).toBe('a `b`');
  });

  it('divider and insertAt put blocks on their own lines', () => {
    expect(applyFormat('para', 4, 4, 'divider').text).toBe('para\n\n---\n');
    const r = insertAt('ab', 1, '![x]()');
    expect(r.text).toBe('a![x]()b');
    expect(r.selStart).toBe(7);
    expect(r.selEnd).toBe(7);
  });
});
