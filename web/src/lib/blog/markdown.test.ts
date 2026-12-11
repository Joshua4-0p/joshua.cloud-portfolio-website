import { describe, it, expect } from 'vitest';
import { renderArticle, renderComment } from './markdown';

describe('renderArticle', () => {
  it('bold', () => expect(renderArticle('**Amazon Web Services**')).toContain('<strong>Amazon Web Services</strong>'));
  it('table', () => expect(renderArticle('|a|b|\n|-|-|\n|1|2|')).toContain('<table>'));
  it('del', () => expect(renderArticle('~~x~~')).toContain('<del>x</del>'));
  it('mark', () => expect(renderArticle('==x==')).toContain('<mark>x</mark>'));
  it('mark leaves inline code alone', () => {
    const h = renderArticle('`a==b==c`');
    expect(h).toContain('<code>a==b==c</code>');
    expect(h).not.toContain('<mark>');
  });
  it('highlights code', () => {
    const h = renderArticle('```ts\nconst a = 1;\n```');
    expect(h).toContain('class="hljs language-ts"');
    expect(h).toContain('hljs-keyword');
  });
  it('heading ids', () => expect(renderArticle('## Hi')).toContain('id="hi"'));
  it('external links', () => {
    const h = renderArticle('[x](https://example.com)');
    expect(h).toContain('rel="noopener noreferrer"');
    expect(h).toContain('target="_blank"');
  });
  it('XSS corpus renders inert', () => {
    const h = renderArticle(
      [
        '<script>alert(1)</script>',
        '<img src=x onerror=alert(1)>',
        '[x](javascript:alert(1))',
        '![x](javascript:alert(1))',
        '<iframe src=//evil>',
        '[x](data:text/html,<script>alert(1)</script>)',
      ].join('\n\n'),
    );
    for (const bad of ['<script', 'javascript:', '<iframe', 'data:text/html']) expect(h).not.toContain(bad);
    const d = new DOMParser().parseFromString(h, 'text/html');
    expect(d.querySelectorAll('script,iframe,[onerror],img[src]').length).toBe(0);
    expect(h).toContain('&#x3C;script>alert(1)&#x3C;/script>');
  });
  it('raw HTML shows as text, block and inline', () => {
    expect(renderArticle('<div>hi</div>')).toContain('&#x3C;div>hi&#x3C;/div>');
    const h = renderArticle('a <b onclick=x>bold</b> c');
    expect(h).toContain('&#x3C;b onclick=x>');
    expect(new DOMParser().parseFromString(h, 'text/html').querySelector('b')).toBeNull();
  });
  it('raw anchor id/name are dropped', () => {
    const h = renderArticle('<a id="x" name="y">t</a>');
    expect(new DOMParser().parseFromString(h, 'text/html').querySelector('[id],[name]')).toBeNull();
  });
  it('only https images', () => expect(renderArticle('![x](http://a/b.png)')).not.toContain('src='));
  it('body images load lazily and decode async', () =>
    expect(renderArticle('![x](https://a/b.png)')).toBe('<p><img src="https://a/b.png" alt="x" loading="lazy" decoding="async"></p>'));
});

describe('renderComment', () => {
  it('comment renderer drops images, headings and raw HTML', () => {
    const h = renderComment('# Title\n\n![x](https://a/b.png)\n\n<b onclick=x>hi</b> <script>alert(1)</script>');
    expect(h).not.toMatch(/<h1|<img|<b |<script/);
    expect(h).toContain('&#x3C;script>alert(1)&#x3C;/script>');
    expect(h).toContain('&#x3C;b onclick=x>');
  });
  it('link rel', () => expect(renderComment('[x](https://example.com)')).toContain('rel="nofollow ugc noopener"'));
  it('keeps basic formatting', () => expect(renderComment('**a** `b`')).toContain('<strong>a</strong> <code>b</code>'));
  it('keeps italics, code blocks and paragraphs; drops tables, javascript: links and handlers', () => {
    const h = renderComment('*a*\n\n```js\nx < 1\n```\n\n|a|b|\n|-|-|\n|1|2|\n\n[x](javascript:alert(1)) [y](https://ok.example)');
    expect(h).toContain('<em>a</em>');
    expect(h).toContain('<pre><code>x &#x3C; 1\n</code></pre>');
    expect(h).not.toMatch(/<table|<td|<th|javascript:|class=|on\w+=/);
    expect(h).toContain('<a href="https://ok.example" rel="nofollow ugc noopener">y</a>');
  });
  it('lives in its own small module (the comments chunk must not carry the article pipeline)', async () => {
    const m = await import('./comment-markdown');
    expect(m.renderComment('**b**')).toBe('<p><strong>b</strong></p>');
  });
});

describe('scroll boxes', () => {
  it('pre is keyboard-focusable and Lenis-safe so a sideways-scrolling block is reachable', () => {
    expect(renderArticle('```ts\nconst a = 1;\n```')).toMatch(/<pre tabindex="0" data-lenis-prevent>/);
  });
  it('a table is wrapped in a focusable, named, Lenis-safe scroll region', () => {
    expect(renderArticle('| a | b |\n| - | - |\n| 1 | 2 |')).toMatch(
      /^<div class="table-scroll" role="region" aria-label="Table" tabindex="0" data-lenis-prevent><table>[\s\S]*<\/table><\/div>$/);
  });
  it('a blank top-left header cell makes the first column row headers; otherwise cells stay data cells', () => {
    const rows = (md: string) => [...new DOMParser().parseFromString(renderArticle(md), 'text/html').querySelectorAll('tbody tr')]
      .map((tr) => [...tr.children].map((c) => c.tagName + (c.getAttribute('scope') ?? '')).join());
    expect(rows('|  | A |\n| - | - |\n| x | 1 |')).toEqual(['THrow,TD']);
    expect(rows('| k | A |\n| - | - |\n| x | 1 |')).toEqual(['TD,TD']);
  });
});

describe('renderArticle with mediaHost (editor preview)', () => {
  const host = 'media.example.com';
  const parse = (html: string) => new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html').body;
  it('keeps media images', () =>
    expect(parse(renderArticle('![a](https://media.example.com/x.webp)', { mediaHost: host })).querySelector('img')?.getAttribute('src'))
      .toBe('https://media.example.com/x.webp'));
  it('swaps other images for an inert placeholder, even with a hostile alt', () => {
    const html = renderArticle('![x><details open ontoggle=alert(1)>y](https://evil.example/a.png)', { mediaHost: host });
    const b = parse(html);
    expect(b.querySelector('img, details, [ontoggle]')).toBeNull();
    expect(html).not.toMatch(/<details/); // only as escaped text
    expect(b.textContent).toContain('x><details open ontoggle=alert(1)>y · Copy to my storage');
  });
  it('an uploading placeholder shows its alt text only', () =>
    expect(parse(renderArticle('![Uploading a.png…]()', { mediaHost: host })).textContent).toBe('Uploading a.png…'));
  it('without mediaHost nothing is swapped', () => expect(renderArticle('![a](https://evil.example/a.png)')).toContain('<img'));
});
