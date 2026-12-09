'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import Editor from '@/components/admin/Editor';

// /edit/?id=<id> or /edit/?new=1 on the admin site. useSearchParams needs a Suspense boundary in a static export.
function EditFromQuery() {
  const q = useSearchParams();
  const id = q.get('id');
  // A new article swaps ?new=1 for ?id=<its id> after its first edit; it must keep the same Editor (no remount).
  const [born, setBorn] = useState<string | null>(null);
  if (q.get('new') === '1' || (id && id === born)) return <Editor key="new" id={null} onCreate={setBorn} />;
  return id
    ? <Editor key={id} id={id} />
    : <p className="text-bone/70">No article selected. <Link href="/" className="underline hover:text-copper-hi">Back to articles</Link></p>;
}

export default function EditPage() {
  return <AdminShell>{() => <Suspense fallback={null}><EditFromQuery /></Suspense>}</AdminShell>;
}
