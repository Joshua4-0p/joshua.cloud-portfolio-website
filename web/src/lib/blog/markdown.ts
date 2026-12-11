import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema, type Options as Schema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeAutolink from 'rehype-autolink-headings';
import rehypeHighlight from 'rehype-highlight';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import type { Root as MdRoot, Parent, PhrasingContent } from 'mdast';
import type { Root as HRoot, Element } from 'hast';
import { isMediaUrl } from './rules';

// ==highlight== -> <mark>. Only touches text nodes, so inline code and code blocks are left alone.
const remarkMark: Plugin<[], MdRoot> = () => tree => {
  visit(tree, 'text', (node, index, parent: Parent | undefined) => {
    if (!parent || index === undefined || !node.value.includes('==')) return;
    const out: PhrasingContent[] = [];
    let last = 0;
    for (const m of node.value.matchAll(/==(?=\S)([^=]+?)(?<=\S)==/g)) {
      if (m.index > last) out.push({ type: 'text', value: node.value.slice(last, m.index) });
      out.push({ type: 'emphasis', data: { hName: 'mark' }, children: [{ type: 'text', value: m[1] }] });
      last = m.index + m[0].length;
    }
    if (!out.length) return;
    if (last < node.value.length) out.push({ type: 'text', value: node.value.slice(last) });
    parent.children.splice(index, 1, ...(out as Parent['children']));
    return index + out.length;
  });
};

// Raw HTML is shown as visible (escaped) text, never rendered. Block html becomes a paragraph.
const remarkHtmlAsText: Plugin<[], MdRoot> = () => tree => {
  visit(tree, 'html', (node, index, parent: Parent | undefined) => {
    if (!parent || index === undefined) return;
    const text = { type: 'text' as const, value: node.value };
    const flow = ['root', 'blockquote', 'listItem'].includes(parent.type);
    parent.children.splice(index, 1, (flow ? { type: 'paragraph', children: [text] } : text) as Parent['children'][number]);
  });
};

const isExternal = (h: unknown) => typeof h === 'string' && /^https?:\/\//i.test(h);
const rehypeLinkRel = (rel: string, blank: boolean): Plugin<[], HRoot> => () => tree => {
  visit(tree, 'element', (el: Element) => {
    if (el.tagName !== 'a') return;
    el.properties = { ...el.properties, rel: rel.split(' ') };
    if (blank && isExternal(el.properties.href)) el.properties.target = '_blank';
  });
};

// Code blocks and tables scroll sideways on narrow screens instead of widening the page (WCAG 1.4.10). A scroll box
// must be reachable by keyboard (2.1.1), and Lenis must leave its wheel/touch scrolling alone.
const scrollBox = { tabIndex: 0, dataLenisPrevent: true };
const kids = (el: Element, tag: string) => el.children.filter((c): c is Element => c.type === 'element' && c.tagName === tag);
// A blank top-left header cell means the first column labels the rows (a comparison table): those cells become row
// headers, so every data cell has a header (WCAG 1.3.1, axe td-has-header).
function rowHeaders(table: Element) {
  const corner = kids(table, 'thead').flatMap((h) => kids(h, 'tr'))[0]?.children.find((c): c is Element => c.type === 'element');
  if (!corner || corner.children.some((c) => c.type !== 'text' || c.value.trim())) return;
  for (const tr of kids(table, 'tbody').flatMap((b) => kids(b, 'tr'))) {
    const first = kids(tr, 'td')[0];
    if (first) Object.assign(first, { tagName: 'th', properties: { ...first.properties, scope: 'row' } });
  }
}
const rehypeScrollBoxes: Plugin<[], HRoot> = () => tree => {
  visit(tree, 'element', (el: Element, index, parent: HRoot | Element | undefined) => {
    if (el.tagName === 'pre') el.properties = { ...el.properties, ...scrollBox };
    if (el.tagName === 'table' && parent && index !== undefined) {
      rowHeaders(el);
      parent.children[index] = {
        type: 'element', tagName: 'div',
        properties: { className: ['table-scroll'], role: 'region', ariaLabel: 'Table', ...scrollBox },
        children: [el],
      };
      return 'skip';
    }
  });
};

// Body images are never above the fold (title, byline and cover come first): load and decode them off the critical path.
// Runs after sanitize, which would drop these attributes.
const rehypeLazyImages: Plugin<[], HRoot> = () => tree => {
  visit(tree, 'element', (el: Element) => {
    if (el.tagName === 'img') el.properties = { ...el.properties, loading: 'lazy', decoding: 'async' };
  });
};

// Editor preview only: images not on the media CDN become a text placeholder (CSP would block them anyway). Works on the
// sanitized tree, so the alt text stays a text node and can never turn into markup.
const rehypeOffCdnImages: Plugin<[string], HRoot> = (host) => tree => {
  visit(tree, 'element', (el: Element, index, parent: HRoot | Element | undefined) => {
    if (el.tagName !== 'img' || !parent || index === undefined) return;
    const src = typeof el.properties.src === 'string' ? el.properties.src : '';
    if (src && isMediaUrl(src, host)) return;
    const alt = typeof el.properties.alt === 'string' ? el.properties.alt : '';
    parent.children[index] = {
      type: 'element', tagName: 'span',
      properties: { className: ['inline-block', 'border', 'border-dashed', 'border-copper', 'px-3', 'py-2', 'font-mono', 'text-sm', 'text-copper-hi'] },
      // The editor's "Copy to my storage" banner imports them.
      children: [{ type: 'text', value: src ? `${alt ? `${alt} · ` : ''}Copy to my storage` : alt || 'Image' }],
    };
  });
};

const attrs = defaultSchema.attributes ?? {};
const articleSchema: Schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'mark'],
  attributes: {
    ...attrs,
    code: [...(attrs.code ?? []), ['className', /^(hljs|language-[\w-]+)$/]],
    span: [...(attrs.span ?? []), ['className', /^hljs(-[\w-]+)*$/]],
  },
  protocols: { ...defaultSchema.protocols, src: ['https'] },
};

const commentSchema: Schema = {
  tagNames: ['p', 'strong', 'em', 'code', 'pre', 'a', 'br', 'ul', 'ol', 'li', 'blockquote'],
  attributes: { a: ['href'] },
  protocols: { href: ['http', 'https', 'mailto'] },
};

const articlePipeline = (mediaHost?: string) => unified()
  .use(remarkParse).use(remarkGfm).use(remarkMark).use(remarkHtmlAsText)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSanitize, articleSchema)
  .use(mediaHost ? [[rehypeOffCdnImages, mediaHost]] : [])
  .use(rehypeSlug)
  .use(rehypeAutolink, { behavior: 'wrap' })
  .use(rehypeHighlight, { detect: false })
  .use(rehypeLinkRel('noopener noreferrer', true))
  .use(rehypeScrollBoxes)
  .use(rehypeLazyImages)
  .use(rehypeStringify);
const article = articlePipeline();
const previews = new Map<string, ReturnType<typeof articlePipeline>>();

const comment = unified()
  .use(remarkParse).use(remarkGfm).use(remarkHtmlAsText)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSanitize, commentSchema)
  .use(rehypeLinkRel('nofollow ugc noopener', false))
  .use(rehypeStringify);

/** `mediaHost` (editor preview): images not on that host render as a "Copy to my storage" placeholder. */
export function renderArticle(md: string, { mediaHost }: { mediaHost?: string } = {}): string {
  if (!mediaHost) return String(article.processSync(md));
  if (!previews.has(mediaHost)) previews.set(mediaHost, articlePipeline(mediaHost));
  return String(previews.get(mediaHost)!.processSync(md));
}
export const renderComment = (md: string): string => String(comment.processSync(md));
