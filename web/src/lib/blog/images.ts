// Browser-only image prep and upload (canvas / createImageBitmap).
import { LIMITS } from './rules';
import { adminPost } from './api';

export const MAX_WIDTH = 1600;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export interface Prepared { blob: Blob; contentType: string; width: number; height: number }
/** Calls an admin endpoint; defaults to the `blogApi`-backed `adminPost`, injectable for tests. */
export type AdminRequest = (path: string, body: unknown) => Promise<unknown>;
interface SignedPost { url: string; fields: Record<string, string>; publicUrl: string; key: string }
type Post = (url: string, form: FormData) => Promise<Response>;

const bitmapSize = async (blob: Blob): Promise<[number, number]> => {
  if (typeof createImageBitmap !== 'function') return [0, 0];
  const b = await createImageBitmap(blob);
  const size: [number, number] = [b.width, b.height];
  b.close();
  return size;
};

export async function prepareImage(file: File): Promise<Prepared> {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) throw new Error('SVG images are not allowed.');
  if (!ALLOWED.includes(file.type)) throw new Error('Unsupported image type (use JPEG, PNG, WebP or GIF).');
  if (file.type === 'image/gif') { // re-encoding would drop the animation
    if (file.size > LIMITS.imageBytes) throw new Error('Image is over 5 MB.');
    const [width, height] = await bitmapSize(file);
    return { blob: file, contentType: file.type, width, height };
  }
  const src = await createImageBitmap(file);
  const scale = Math.min(1, MAX_WIDTH / src.width);
  const width = Math.round(src.width * scale), height = Math.round(src.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')!.drawImage(src, 0, 0, width, height);
  src.close();
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  if (blob.type !== 'image/webp') throw new Error('This browser cannot encode WebP.');
  if (blob.size > LIMITS.imageBytes) throw new Error('Image is over 5 MB.');
  return { blob, contentType: 'image/webp', width, height };
}

const post: Post = (url, form) => fetch(url, { method: 'POST', body: form });

export async function uploadImage(
  articleId: string, file: File, request: AdminRequest = adminPost, send: Post = post,
): Promise<{ publicUrl: string; alt: string }> {
  const { blob, contentType } = await prepareImage(file);
  const { url, fields, publicUrl } = await request('/admin/images/upload-url', { articleId, contentType, bytes: blob.size }) as SignedPost;
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', blob); // S3 requires the file to be the last field
  const res = await send(url, form);
  if (!res.ok) throw new Error(`Image upload failed (${res.status}).`);
  return { publicUrl, alt: file.name.replace(/\.[^.]+$/, '') };
}
