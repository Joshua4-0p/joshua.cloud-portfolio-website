// Anonymous reader id, sent to POST /blog/articles/{id}/view; the server stores only a salted hash of it.
const KEY = 'blog.visitor';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let memory: string | undefined;

export function visitorId(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && UUID.test(v)) return v;
    const id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return (memory ??= crypto.randomUUID()); // storage blocked: one id per page load
  }
}
