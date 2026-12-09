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

// Code blocks scroll sideways on narrow screens; a scrollable region must be reachable by keyboard (WCAG 2.1.1).
const rehypeFocusablePre: Plugin<[], HRoot> = () => tree => {
  visit(tree, 'element', (el: Element) => { if (el.tagName === 'pre') el.properties = { ...el.properties, tabIndex: 0 }; });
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

const article = unified()
  .use(remarkParse).use(remarkGfm).use(remarkMark).use(remarkHtmlAsText)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSanitize, articleSchema)
  .use(rehypeSlug)
  .use(rehypeAutolink, { behavior: 'wrap' })
  .use(rehypeHighlight, { detect: false })
  .use(rehypeLinkRel('noopener noreferrer', true))
  .use(rehypeFocusablePre)
  .use(rehypeStringify);

const comment = unified()
  .use(remarkParse).use(remarkGfm).use(remarkHtmlAsText)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSanitize, commentSchema)
  .use(rehypeLinkRel('nofollow ugc noopener', false))
  .use(rehypeStringify);

export const renderArticle = (md: string): string => String(article.processSync(md));
export const renderComment = (md: string): string => String(comment.processSync(md));
