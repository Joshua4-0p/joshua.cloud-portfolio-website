import { MAX_FRONT_MATTER, parseMarkdownFile } from './frontmatter';
import { toMarkdownFile } from '../../../scripts/devto-export.mjs';

describe('parseMarkdownFile', () => {
  it('front matter fills title, description, tags, series, cover, date', () => {
    const r = parseMarkdownFile([
      '---',
      'title: "Deploying with CDK: part 1"',
      'description: A short summary.',
      'tags: [AWS, "#Serverless", cdk, Node.js, extra]',
      'categories: AWS, Cloud',
      'cover_image: https://example.org/cover.png',
      'series: Serverless',
      'date: 2024-03-05T10:00:00Z',
      '---',
      '',
      '# Not the title',
      'Body text.',
    ].join('\n'));
    expect(r.fields).toMatchObject({
      title: 'Deploying with CDK: part 1', description: 'A short summary.', tags: ['aws', 'serverless', 'cdk', 'nodejs'],
      categories: ['AWS', 'Cloud'], coverImage: 'https://example.org/cover.png', seriesName: 'Serverless',
    });
    expect(r.fields.body).toBe('# Not the title\nBody text.'); // leading blank lines dropped
    expect(r.originallyPublishedAt).toBe('2024-03-05');
    expect(r.warnings.join(' ')).toMatch(/extra/); // the fifth tag is dropped with a warning
    expect(r.warnings.join(' ')).toMatch(/#Serverless → serverless.*Node\.js → nodejs/); // altered, not just lowercased
  });

  it('no front matter → first H1 is the title and removed', () => {
    const r = parseMarkdownFile('```bash\n# not a heading\n```\n\n# Real title\n\nText.');
    expect(r.fields.title).toBe('Real title');
    expect(r.fields.body).toBe('```bash\n# not a heading\n```\n\n\nText.');
  });

  it('no description → empty description', () => {
    const r = parseMarkdownFile('# T\n\nBody');
    expect(r.fields.description).toBe('');
    expect(r.warnings.join(' ')).toMatch(/description/i);
  });

  it('published: true is ignored', () => {
    const r = parseMarkdownFile('---\ntitle: T\npublished: true\n---\nBody');
    expect(r.fields).not.toHaveProperty('published');
    expect(Object.keys(r.fields).sort()).toEqual(['body', 'categories', 'description', 'tags', 'title']);
  });

  it('hostile front matter is ignored safely', () => {
    const bomb = ['---', 'a: &a ["x","x","x","x","x","x","x","x","x"]', 'b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]', 'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]',
      'title: [*c,*c]', '---', '# Fallback', 'Body'].join('\n');
    const inputs = [bomb, '---\ntitle: [1, 2]\ndescription: {a: 1}\ntags: 7\n---\n# Fallback\nBody',
      '---\n__proto__: {polluted: yes}\nconstructor: {prototype: {polluted: yes}}\n---\n# Fallback\nBody', '---\n: : [\n---\n# Fallback\nBody'];
    for (const text of inputs) {
      const r = parseMarkdownFile(text);
      expect(r.fields.title).toBe('Fallback');
      expect(r.fields.body).toBe('Body');
      expect(r.fields.description).toBe('');
      expect(r.fields.tags).toEqual([]);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
  });

  it('long title and description are clamped with a warning', () => {
    const r = parseMarkdownFile(`---\ntitle: ${'t'.repeat(200)}\ndescription: ${'word '.repeat(160)}\ndate: not-a-date\n---\nBody`);
    expect(r.fields.title).toHaveLength(150);
    expect(r.fields.description!.split(' ')).toHaveLength(150);
    expect(r.originallyPublishedAt).toBeUndefined();
    expect(r.warnings.length).toBeGreaterThanOrEqual(3);
    const long = parseMarkdownFile(`---\ndescription: ${'x'.repeat(30).concat(' ').repeat(80)}\n---\n# T`);
    expect(long.fields.description).toHaveLength(2000); // under 150 words, over 2,000 chars: the API would 400
  });

  it('web and local images are listed', () => {
    const r = parseMarkdownFile('# T\n![a](https://example.org/a.png) ![b](./img/b.png "t") ![c](<images/c.jpg>) ![a](https://example.org/a.png) ![d](C:\\pics\\d.png) ![e](data:image/png;base64,AA)');
    expect(r.webImages).toEqual(['https://example.org/a.png']);
    expect(r.localImages).toEqual(['./img/b.png', 'images/c.jpg', 'C:\\pics\\d.png']);
  });

  it('liquid tags produce warnings and become links', () => {
    const r = parseMarkdownFile('# T\n{% embed https://github.com/a/b %}\n{% youtube dQw4w9WgXcQ %}\nUse `{% raw %}` in Jekyll.');
    expect(r.fields.body).toBe('<https://github.com/a/b>\n{% youtube dQw4w9WgXcQ %}\nUse `{% raw %}` in Jekyll.');
    expect(r.warnings.join(' ')).toMatch(/\{% embed https:\/\/github\.com\/a\/b %\}.*\{% youtube dQw4w9WgXcQ %\}/);
  });

  it('oversized front matter is skipped quickly, with the H1 fallback', () => {
    const keys = Array.from({ length: 4000 }, (_, i) => `k${i}: v`).join('\n');
    expect(keys.length).toBeGreaterThan(MAX_FRONT_MATTER);
    const t0 = performance.now();
    const r = parseMarkdownFile(`---\n${keys}\ntitle: Big\n---\n# Fallback\nBody`);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(r.fields.title).toBe('Fallback');
    expect(r.fields.body).toBe('Body');
    expect(r.warnings.join(' ')).toMatch(/too large/);
  });

  it('a dev.to export round-trips, even with --- inside a multi-line description', () => {
    const description = 'First line\n---\nafter a rule';
    const r = parseMarkdownFile(toMarkdownFile({
      title: 'Round trip', description, tag_list: 'aws, cdk', published_at: '2024-03-05T10:00:00Z', body_markdown: 'Body\n\n---\n\nMore',
    }));
    expect(r.fields).toMatchObject({ title: 'Round trip', description, tags: ['aws', 'cdk'], body: 'Body\n\n---\n\nMore' });
    expect(r.originallyPublishedAt).toBe('2024-03-05');
  });

  it('a block that is not a mapping stays in the body; dates must be ISO', () => {
    const r = parseMarkdownFile('---\nJust a paragraph between rules.\n---\n# T\nBody');
    expect(r.fields.body).toBe('---\nJust a paragraph between rules.\n---\nBody');
    expect(r.fields.title).toBe('T');
    expect(parseMarkdownFile('---\ndate: 2024-03-05x\n---\n# T').originallyPublishedAt).toBeUndefined();
    expect(parseMarkdownFile('---\ndate: 2024-03-05\n---\n# T').originallyPublishedAt).toBe('2024-03-05');
    expect(parseMarkdownFile('---\ndate: 2024-03-05 10:00:00 +0000\n---\n# T').originallyPublishedAt).toBe('2024-03-05');
    // Only headings between the rules: YAML reads them as comments (null), but they are body.
    const h = parseMarkdownFile('---\n# Intro heading\n---\nbody');
    expect(h.fields.title).toBe('Intro heading');
    expect(h.fields.body).toBe('---\n---\nbody');
    expect(parseMarkdownFile('---\n---\n# T\nBody').fields.body).toBe('Body'); // a truly empty block is dropped
    const bad = parseMarkdownFile('---\nNote: this: breaks yaml\n---\n# T');
    expect(bad.warnings.join(' ')).toContain('was removed from the body');
  });

  it('non-text list items and quadratic-prone lines are handled', () => {
    const r = parseMarkdownFile(`---\ntags: [aws, 7, {a: 1}]\n---\n# Title ##\n${'#'.repeat(50_000)}x\n{%${' '.repeat(50_000)}`);
    expect(r.fields.tags).toEqual(['aws']);
    expect(r.fields.title).toBe('Title');
    expect(r.warnings.join(' ')).toMatch(/"tags" had items that are not text/);
  });
});
