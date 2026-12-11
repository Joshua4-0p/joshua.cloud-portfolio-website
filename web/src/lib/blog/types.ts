export interface ArticleFields {
  title: string;
  description: string;
  body: string;
  coverImage?: string;
  categories: string[];
  tags: string[];
  seriesId?: string;
  seriesPosition?: number;
}
export interface Stats { views: number; readers: number; likes: number; comments: number }
export interface AdminArticle {
  id: string;
  slug: string;
  status: 'draft' | 'published' | 'unlisted';
  version: number;
  draft: ArticleFields & { savedAt: string };
  published?: ArticleFields & { readingMinutes: number };
  publishedAt?: string;
  originallyPublishedAt?: string;
  updatedAt: string;
  stats?: Stats;
  hasUnpublishedChanges: boolean;
}
export interface PublicArticle {
  id: string;
  slug: string;
  title: string;
  description: string;
  body: string;
  coverImage?: string;
  categories: string[];
  tags: string[];
  series?: { id: string; slug: string; name: string; position: number };
  /** originallyPublishedAt ?? publishedAt */
  date: string;
  updatedAt?: string;
  readingMinutes: number;
}
export interface Series { id: string; slug: string; name: string; description?: string }
export interface Category { slug: string; name: string; order: number }
export interface Tag { slug: string; name: string; count: number }
export interface BlogExport { articles: PublicArticle[]; series: Series[]; categories: Category[]; tags: Tag[] }
export interface Profile {
  sub: string;
  name: string;
  picture?: string;
  headline?: string;
  profession?: string;
  role?: string;
  country?: string;
  city?: string;
  /** only if public */
  email?: string;
}
/** The profile card (R7-7): exactly what other visitors may see. */
export type PublicProfile = Pick<Profile, 'sub' | 'name' | 'picture' | 'headline' | 'profession' | 'role' | 'country' | 'email'>;
/** GET /me: the caller's own profile. `created` only on the call that created it (first sign-in). */
export type MyProfile = Profile & { email: string; emailPublic: boolean; created?: true };
/** A comment or reply. `author` null = the profile is gone ("Deleted user") or the comment is deleted. */
export interface CommentDTO {
  id: string;
  articleId: string;
  parentId?: string;
  rootId: string;
  depth: 1 | 2 | 3;
  /** empty when deleted */
  body: string;
  author: PublicProfile | null;
  createdAt: string;
  updatedAt?: string;
  deleted?: boolean;
}
/** One card on /blog/ (and one row of /blog/index.json). */
export type CardData = Pick<PublicArticle, 'id' | 'slug' | 'title' | 'description' | 'date' | 'categories' | 'tags' | 'coverImage'>;
