// The restricted comment pipeline (design §8.5), on its own so the lazily loaded comments chunk carries only this, never
// the article pipeline (highlighting, slugs, autolinks). markdown.ts reuses the two plugins below.
import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { type Options as Schema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import type { Root as MdRoot, Parent } from 'mdast';
import type { Root as HRoot, Element } from 'hast';

// Raw HTML is shown as visible (escaped) text, never rendered. Block html becomes a paragraph.
export const remarkHtmlAsText: Plugin<[], MdRoot> = () => tree => {
  visit(tree, 'html', (node, index, parent: Parent | undefined) => {
    if (!parent || index === undefined) return;
    const text = { type: 'text' as const, value: node.value };
    const flow = ['root', 'blockquote', 'listItem'].includes(parent.type);
    parent.children.splice(index, 1, (flow ? { type: 'paragraph', children: [text] } : text) as Parent['children'][number]);
  });
};

const isExternal = (h: unknown) => typeof h === 'string' && /^https?:\/\//i.test(h);
export const rehypeLinkRel = (rel: string, blank: boolean): Plugin<[], HRoot> => () => tree => {
  visit(tree, 'element', (el: Element) => {
    if (el.tagName !== 'a') return;
    el.properties = { ...el.properties, rel: rel.split(' ') };
    if (blank && isExternal(el.properties.href)) el.properties.target = '_blank';
  });
};

// Paragraphs, bold, italic, inline code, code blocks, links (plus lists and quotes); no images, headings or tables.
const commentSchema: Schema = {
  tagNames: ['p', 'strong', 'em', 'code', 'pre', 'a', 'br', 'ul', 'ol', 'li', 'blockquote'],
  attributes: { a: ['href'] },
  protocols: { href: ['http', 'https', 'mailto'] },
};

const comment = unified()
  .use(remarkParse).use(remarkGfm).use(remarkHtmlAsText)
  .use(remarkRehype, { allowDangerousHtml: false })
  .use(rehypeSanitize, commentSchema)
  .use(rehypeLinkRel('nofollow ugc noopener', false))
  .use(rehypeStringify);

export const renderComment = (md: string): string => String(comment.processSync(md));
