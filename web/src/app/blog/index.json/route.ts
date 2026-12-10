import { loadBlog } from '@/lib/blog/data';
import { toCard } from '@/lib/blog/listing';

// /blog/index.json: every card, newest first (the export is already newest first). "Load more" and search read it.
export const dynamic = 'force-static';
export const GET = () => Response.json(loadBlog().articles.map(toCard));
