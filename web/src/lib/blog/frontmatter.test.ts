import { parseMarkdownFile } from './frontmatter';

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
  });

  it('web and local images are listed', () => {
    const r = parseMarkdownFile('# T\n![a](https://example.org/a.png) ![b](./img/b.png "t") ![c](<images/c.jpg>) ![a](https://example.org/a.png)');
    expect(r.webImages).toEqual(['https://example.org/a.png']);
    expect(r.localImages).toEqual(['./img/b.png', 'images/c.jpg']);
  });

  it('liquid tags produce warnings and become links', () => {
    const r = parseMarkdownFile('# T\n{% embed https://github.com/a/b %}\n{% youtube dQw4w9WgXcQ %}');
    expect(r.fields.body).toBe('[https://github.com/a/b](https://github.com/a/b)\n{% youtube dQw4w9WgXcQ %}');
    expect(r.warnings.join(' ')).toMatch(/\{% embed https:\/\/github\.com\/a\/b %\}.*\{% youtube dQw4w9WgXcQ %\}/);
  });
});
