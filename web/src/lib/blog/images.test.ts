import { describe, it, expect, vi } from 'vitest';
import { prepareImage, uploadImage } from './images';

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });

describe('prepareImage', () => {
  it('rejects svg', async () => {
    await expect(prepareImage(file('a.svg', 'image/svg+xml'))).rejects.toThrow(/svg/i);
    await expect(prepareImage(file('b.svg', ''))).rejects.toThrow(/svg/i);
  });
  it('rejects unknown types', async () => {
    await expect(prepareImage(file('a.pdf', 'application/pdf'))).rejects.toThrow(/type/i);
  });
  it('gif is passed through unchanged', async () => {
    const f = file('a.gif', 'image/gif');
    const r = await prepareImage(f);
    expect(r.blob).toBe(f);
    expect(r.contentType).toBe('image/gif');
  });
});

describe('uploadImage', () => {
  it('asks for a signed post, uploads the file last, returns the public URL and alt', async () => {
    const f = file('My Photo.gif', 'image/gif', 42);
    const request = vi.fn(async () => ({ url: 'https://b.s3.us-east-1.amazonaws.com/', fields: { key: 'k', 'Content-Type': 'image/gif' }, publicUrl: 'https://cdn/k', key: 'k' }));
    const post = vi.fn(async (...[,]: [string, FormData]) => new Response(null, { status: 204 }));
    const r = await uploadImage('a1', f, request, post);
    expect(request).toHaveBeenCalledWith('/admin/images/upload-url', { articleId: 'a1', contentType: 'image/gif', bytes: 42 });
    const form = post.mock.calls[0][1];
    expect([...form.keys()]).toEqual(['key', 'Content-Type', 'file']);
    expect(r).toEqual({ publicUrl: 'https://cdn/k', alt: 'My Photo' });
  });
  it('throws when S3 refuses', async () => {
    const request = async () => ({ url: 'u', fields: {}, publicUrl: 'p', key: 'k' });
    await expect(uploadImage('a1', file('a.gif', 'image/gif'), request, async () => new Response(null, { status: 403 }))).rejects.toThrow(/upload/i);
  });
});
